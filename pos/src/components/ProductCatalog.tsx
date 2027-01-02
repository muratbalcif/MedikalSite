import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getProducts, getRecentProducts } from "../api/pos";
import { friendlyErrorMessage } from "../api/http";
import {
  categoryPath,
  matchProducts,
  searchProducts,
  sortByName,
  useCatalogStore,
} from "../store/catalog-store";
import { useFavoritesStore } from "../store/favorites-store";
import type { PosProductLookup } from "../types/api";
import { formatTry } from "../utils/money";
import { ProductImage } from "./CartPanel";

const PAGE = 48;
type Tab = "all" | "favorites" | "recent";
const TABS: [Tab, string][] = [
  ["all", "Tüm ürünler"],
  ["favorites", "★ Favoriler"],
  ["recent", "Son satılan"],
];

/**
 * Searches the saved product list, so typing needs no request. Prices of a
 * chosen customer are read for the cards on screen only.
 */
export const ProductCatalog = memo(function ProductCatalog({
  search,
  registerId,
  customerId,
  onPick,
}: {
  search: string;
  registerId: string | null;
  customerId?: string;
  onPick: (product: PosProductLookup) => void;
}) {
  const catalog = useCatalogStore((s) => s.items);
  const syncedAt = useCatalogStore((s) => s.syncedAt);
  const favorites = useFavoritesStore((s) => s.ids);
  const toggleFavorite = useFavoritesStore((s) => s.toggle);
  const [tab, setTab] = useState<Tab>("all");
  const [categoryId, setCategoryId] = useState<string>();
  const [limit, setLimit] = useState(PAGE);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 150);
    return () => window.clearTimeout(timer);
  }, [search]);
  // A search looks through everything, whatever was open before.
  useEffect(() => {
    if (!query) return;
    setTab("all");
    setCategoryId(undefined);
  }, [query]);
  useEffect(() => setLimit(PAGE), [query, tab, categoryId]);

  const sorted = useMemo(() => sortByName(catalog), [catalog]);
  const byId = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);
  const categories = useMemo(() => categoryTree(catalog), [catalog]);

  // Only until the first sync has stored the list on this device.
  const live = useQuery({
    queryKey: ["pos-lookup", query, customerId],
    queryFn: () => searchProducts(query, customerId),
    enabled: !syncedAt && query.length >= 2,
    networkMode: "always",
  });
  const recent = useQuery({
    queryKey: ["pos-recent", registerId],
    queryFn: () => getRecentProducts(registerId!),
    enabled: tab === "recent" && !!registerId,
  });

  const found = useMemo(() => {
    if (tab === "favorites") {
      return favorites.flatMap((id) => byId.get(id) ?? []);
    }
    if (tab === "recent") {
      return (recent.data ?? []).map((p) => byId.get(p.id) ?? p);
    }
    if (!syncedAt) return live.data ?? [];
    return matchProducts(sorted, query, categoryId);
  }, [tab, favorites, byId, recent.data, syncedAt, live.data, sorted, query, categoryId]);
  const visible = useMemo(() => found.slice(0, limit), [found, limit]);

  const ids = useMemo(() => visible.map((p) => p.id), [visible]);
  const customerPrices = useQuery({
    queryKey: ["pos-lookup", "customer-prices", customerId, ids],
    queryFn: () => getProducts(ids, customerId),
    enabled: !!customerId && ids.length > 0,
    placeholderData: keepPreviousData,
  });
  const priceOf = useMemo(
    () => new Map((customerPrices.data ?? []).map((p) => [p.id, p])),
    [customerPrices.data],
  );

  const favoriteIds = useMemo(() => new Set(favorites), [favorites]);
  const path = categoryId ? (categories.get(categoryId)?.path ?? []) : [];
  const children = [...categories.values()]
    .filter((c) => c.parentId === (categoryId ?? null))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const openTab = useCallback((next: Tab) => {
    setTab(next);
    setCategoryId(undefined);
  }, []);

  const error = tab === "recent" ? recent.error : live.error;
  const empty =
    tab === "favorites"
      ? "Bu kasada favori yok. Karttaki ☆ ile ekleyin."
      : tab === "recent"
        ? recent.isLoading
          ? "Yükleniyor…"
          : "Bu kasada henüz satış yok."
        : !syncedAt && !query
          ? "Ürün listesi eşitleniyor…"
          : "Ürün bulunamadı.";

  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2" role="group" aria-label="Ürün listesi">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => openTab(key)}
            className={`min-h-11 flex-1 rounded-lg px-2 text-sm font-semibold ${
              tab === key
                ? "bg-[var(--primary)] text-white"
                : "bg-slate-100 text-slate-700 hover:bg-[var(--primary-light)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "all" && categories.size > 0 ? (
        <nav aria-label="Kategoriler" className="mt-2 shrink-0">
          {categoryId ? (
            <div className="mb-1 flex flex-wrap items-center gap-1 text-sm">
              <Crumb label="Tümü" onClick={() => setCategoryId(undefined)} />
              {path.map((node) => (
                <span key={node.id} className="flex items-center gap-1">
                  <span aria-hidden="true">›</span>
                  <Crumb
                    label={node.name}
                    current={node.id === categoryId}
                    onClick={() => setCategoryId(node.id)}
                  />
                </span>
              ))}
            </div>
          ) : null}
          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-auto">
            {children.map((node) => (
              <button
                key={node.id}
                type="button"
                onClick={() => setCategoryId(node.id)}
                className="min-h-10 rounded-full border border-[var(--border)] bg-white px-3 text-sm hover:border-[var(--primary)] pointer-coarse:min-h-11"
              >
                {node.name}{" "}
                <span className="text-xs text-slate-500">{node.count}</span>
              </button>
            ))}
          </div>
        </nav>
      ) : null}

      <div className="mt-2 min-h-0 flex-1 overflow-auto">
        {error ? (
          <p role="alert" className="p-4 text-sm text-[var(--error)]">
            {friendlyErrorMessage(error)}
          </p>
        ) : visible.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-600">{empty}</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
            {visible.map((product) => (
              <ProductCard
                key={product.id}
                product={
                  customerId ? (priceOf.get(product.id) ?? product) : product
                }
                // Another customer's or the guest price must not be picked.
                loadingPrice={
                  !!customerId &&
                  !customerPrices.isError &&
                  (customerPrices.isPlaceholderData ||
                    !customerPrices.data)
                }
                favorite={favoriteIds.has(product.id)}
                onPick={onPick}
                onFavorite={toggleFavorite}
              />
            ))}
          </ul>
        )}
        {found.length > visible.length ? (
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE)}
            className="my-3 min-h-11 w-full rounded-lg bg-slate-100 text-sm font-semibold hover:bg-[var(--primary-light)]"
          >
            Daha fazla göster ({found.length - visible.length} ürün)
          </button>
        ) : null}
      </div>
    </div>
  );
});

function Crumb({
  label,
  current,
  onClick,
}: {
  label: string;
  current?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onClick={onClick}
      className={`min-h-9 rounded px-1.5 pointer-coarse:min-h-11 ${
        current ? "font-bold" : "text-[var(--primary)] underline"
      }`}
    >
      {label}
    </button>
  );
}

const ProductCard = memo(function ProductCard({
  product,
  loadingPrice,
  favorite,
  onPick,
  onFavorite,
}: {
  product: PosProductLookup;
  loadingPrice: boolean;
  favorite: boolean;
  onPick: (product: PosProductLookup) => void;
  onFavorite: (productId: string) => void;
}) {
  const stock = product.availableStock;
  return (
    <li className="relative">
      <button
        type="button"
        disabled={!product.unitPrice || loadingPrice}
        onClick={() => onPick(product)}
        className="flex h-full w-full flex-col rounded-xl border border-[var(--border)] bg-white p-2 text-left hover:border-[var(--primary)] active:bg-[var(--primary-light)]"
      >
        <ProductImage url={product.imageUrl} className="h-20 w-full" />
        <span className="mt-1.5 line-clamp-2 text-sm font-semibold leading-tight">
          {product.name}
        </span>
        <span className="mt-0.5 truncate text-xs text-slate-600">
          {[product.sku, product.brand].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-auto flex w-full flex-wrap items-baseline justify-between gap-x-2 pt-1.5">
          <span className="text-base font-bold tabular-nums text-[var(--primary-dark)]">
            {loadingPrice
              ? "…"
              : product.unitPrice
                ? formatTry(product.unitPrice)
                : "Fiyat yok"}
          </span>
          <span
            className={`text-xs font-medium ${
              stock > 0 ? "text-[var(--success)]" : "text-[var(--error)]"
            }`}
          >
            {stock > 0 ? `Stok ${stock}` : "Stok yok"}
          </span>
        </span>
      </button>
      <button
        type="button"
        aria-pressed={favorite}
        aria-label={`${product.name}: favori`}
        onClick={() => onFavorite(product.id)}
        className={`absolute right-1 top-1 h-10 w-10 rounded-full bg-white/90 text-xl pointer-coarse:h-11 pointer-coarse:w-11 ${
          favorite ? "text-amber-600" : "text-slate-500"
        }`}
      >
        {favorite ? "★" : "☆"}
      </button>
    </li>
  );
});

type CategoryNode = {
  id: string;
  name: string;
  parentId: string | null;
  path: { id: string; name: string }[];
  count: number;
};

/** Only categories that hold a sellable product, themselves or below. */
function categoryTree(items: PosProductLookup[]): Map<string, CategoryNode> {
  const nodes = new Map<string, CategoryNode>();
  for (const item of items) {
    const path = categoryPath(item);
    path.forEach((step, depth) => {
      const node = nodes.get(step.id);
      if (node) node.count += 1;
      else {
        nodes.set(step.id, {
          ...step,
          parentId: path[depth - 1]?.id ?? null,
          path: path.slice(0, depth + 1),
          count: 1,
        });
      }
    });
  }
  return nodes;
}
