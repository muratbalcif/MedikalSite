import { create } from "zustand";
import { friendlyErrorMessage } from "../api/http";
import { fetchCatalogPage, lookupProducts } from "../api/pos";
import type { PosProductLookup } from "../types/api";
import { idbGet, idbPut } from "./idb";
import { usePosStore } from "./pos-store";

type Snapshot = { items: PosProductLookup[]; syncedAt: number };

interface CatalogState {
  items: PosProductLookup[];
  syncedAt: number | null;
  /** Whose stock `items` shows. */
  warehouseId: string | null;
  syncing: boolean;
  /** The last request did not reach the API. */
  offline: boolean;
  error: string | null;
  load: () => Promise<void>;
  sync: () => Promise<void>;
}

/** The API cannot be reached, as opposed to an answer that says no. */
export function isUnreachable(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    error instanceof TypeError ||
    status === 0 ||
    (typeof status === "number" && status >= 502 && status <= 504)
  );
}

/**
 * The full product list, kept on this computer. Every sync replaces it, so
 * closed or removed products and old prices disappear with the next sync.
 */
export const useCatalogStore = create<CatalogState>((set, get) => ({
  items: [],
  syncedAt: null,
  warehouseId: null,
  syncing: false,
  offline: false,
  error: null,

  load: async () => {
    const warehouseId = warehouse();
    if (get().warehouseId !== warehouseId) {
      set({ items: [], syncedAt: null, warehouseId });
    }
    const saved = await readSnapshot().catch(() => null);
    if (saved && !get().syncedAt && warehouse() === warehouseId) set(saved);
  },

  sync: async () => {
    if (get().syncing) return;
    set({ syncing: true });
    const warehouseId = warehouse();
    try {
      const items: PosProductLookup[] = [];
      let cursor: string | null | undefined;
      do {
        const page = await fetchCatalogPage(cursor ?? undefined);
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      // The warehouse was changed meanwhile: this is the stock of the old one.
      if (warehouse() !== warehouseId) return;
      const snapshot = { items, syncedAt: Date.now() };
      set({ ...snapshot, warehouseId, offline: false, error: null });
      // Without storage the list still works until the app is closed.
      await writeSnapshot(snapshot).catch((error: unknown) =>
        console.error("Ürün listesi kaydedilemedi", error),
      );
    } catch (error) {
      const offline = isUnreachable(error);
      set({ offline, error: offline ? null : friendlyErrorMessage(error) });
    } finally {
      set({ syncing: false });
      if (warehouse() !== warehouseId) void get().sync();
    }
  },
}));

/** Live search; the saved list answers only when the API cannot be reached. */
export async function searchProducts(
  q: string,
  customerId?: string | null,
  categoryId?: string,
): Promise<PosProductLookup[]> {
  try {
    const products = await lookupProducts(q, customerId, categoryId);
    if (useCatalogStore.getState().offline) {
      useCatalogStore.setState({ offline: false });
      void useCatalogStore.getState().sync();
    }
    return products;
  } catch (error) {
    const { items, syncedAt } = useCatalogStore.getState();
    if (!isUnreachable(error) || !syncedAt) throw error;
    useCatalogStore.setState({ offline: true });
    return searchCatalog(items, q, categoryId);
  }
}

const collator = new Intl.Collator("tr");

/** "IŞIK", "ışık" and "isik" are the same word when searching. */
export function foldText(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Folding thousands of names on every key press is slow; items never change.
const haystacks = new WeakMap<PosProductLookup, string>();
function haystack(item: PosProductLookup): string {
  let text = haystacks.get(item);
  if (text === undefined) {
    text = foldText(
      [item.name, item.brand, item.model, item.sku].filter(Boolean).join(" "),
    );
    haystacks.set(item, text);
  }
  return text;
}

/** From the top category down; one level while the API is older. */
export function categoryPath(item: PosProductLookup) {
  return item.category ? (item.category.path ?? [item.category]) : [];
}

/** Same rules as the API: exact barcode or code first, then every word. */
export function matchProducts(
  items: PosProductLookup[],
  q: string,
  categoryId?: string,
): PosProductLookup[] {
  const code = q.trim().toLowerCase();
  const words = foldText(q).split(/\s+/).filter(Boolean);
  const inCategory = categoryId
    ? items.filter((item) =>
        categoryPath(item).some((node) => node.id === categoryId),
      )
    : items;
  if (!code) return inCategory;
  const isExact = (item: PosProductLookup) =>
    item.barcode?.toLowerCase() === code || item.sku.toLowerCase() === code;
  return [
    ...inCategory.filter(isExact),
    ...inCategory.filter(
      (item) =>
        !isExact(item) && words.every((word) => haystack(item).includes(word)),
    ),
  ];
}

export function searchCatalog(
  items: PosProductLookup[],
  q: string,
  categoryId?: string,
): PosProductLookup[] {
  return matchProducts(sortByName(items), q, categoryId).slice(
    0,
    categoryId ? 100 : 25,
  );
}

export function sortByName(items: PosProductLookup[]): PosProductLookup[] {
  return [...items].sort((a, b) => collator.compare(a.name, b.name));
}

const warehouse = () => usePosStore.getState().warehouseId;
const snapshotKey = () => {
  const id = warehouse();
  return id ? `products:${id}` : "products";
};
const readSnapshot = () => idbGet<Snapshot>(snapshotKey());
const writeSnapshot = (snapshot: Snapshot) =>
  idbPut(snapshotKey(), snapshot);
