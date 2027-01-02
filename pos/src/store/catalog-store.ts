import { create } from "zustand";
import { friendlyErrorMessage } from "../api/http";
import { fetchCatalogPage, lookupProducts } from "../api/pos";
import type { PosProductLookup } from "../types/api";

type Snapshot = { items: PosProductLookup[]; syncedAt: number };

interface CatalogState {
  items: PosProductLookup[];
  syncedAt: number | null;
  syncing: boolean;
  /** The last request did not reach the API. */
  offline: boolean;
  error: string | null;
  load: () => Promise<void>;
  sync: () => Promise<void>;
}

/** The API cannot be reached, as opposed to an answer that says no. */
function isUnreachable(error: unknown): boolean {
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
  syncing: false,
  offline: false,
  error: null,

  load: async () => {
    const saved = await readSnapshot().catch(() => null);
    if (saved && !get().syncedAt) set(saved);
  },

  sync: async () => {
    if (get().syncing) return;
    set({ syncing: true });
    try {
      const items: PosProductLookup[] = [];
      let cursor: string | null | undefined;
      do {
        const page = await fetchCatalogPage(cursor ?? undefined);
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      const snapshot = { items, syncedAt: Date.now() };
      set({ ...snapshot, offline: false, error: null });
      // Without storage the list still works until the app is closed.
      await writeSnapshot(snapshot).catch((error: unknown) =>
        console.error("Ürün listesi kaydedilemedi", error),
      );
    } catch (error) {
      const offline = isUnreachable(error);
      set({ offline, error: offline ? null : friendlyErrorMessage(error) });
    } finally {
      set({ syncing: false });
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

/** Same rules as the API: exact barcode or code first, then name. */
export function searchCatalog(
  items: PosProductLookup[],
  q: string,
  categoryId?: string,
): PosProductLookup[] {
  const needle = q.trim().toLocaleLowerCase("tr-TR");
  const code = q.trim().toLowerCase();
  const inCategory = categoryId
    ? items.filter((item) => item.category?.id === categoryId)
    : items;
  const exact = inCategory.filter(
    (item) =>
      code !== "" &&
      (item.barcode?.toLowerCase() === code || item.sku.toLowerCase() === code),
  );
  const named = inCategory
    .filter(
      (item) =>
        !exact.includes(item) &&
        item.name.toLocaleLowerCase("tr-TR").includes(needle),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  return [...exact, ...named].slice(0, categoryId ? 100 : 25);
}

const STORE = "catalog";

function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("medikal-pos", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

// IndexedDB and not localStorage: a large catalog exceeds the 5 MB limit there.
const readSnapshot = () =>
  withStore<Snapshot | undefined>("readonly", (store) => store.get("products"));
const writeSnapshot = (snapshot: Snapshot) =>
  withStore("readwrite", (store) => store.put(snapshot, "products"));
