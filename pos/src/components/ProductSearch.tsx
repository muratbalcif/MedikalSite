import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "../api/http";
import { categoryPath, searchProducts, useCatalogStore } from "../store/catalog-store";
import type { PosProductLookup } from "../types/api";

export function ProductSearch({
  customerId,
  allowUnpriced = false,
  onPick,
}: {
  customerId?: string;
  allowUnpriced?: boolean;
  onPick: (p: PosProductLookup) => void;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const catalog = useCatalogStore((s) => s.items);
  const categories = useMemo(
    () =>
      [
        ...new Map(
          catalog.flatMap((p) =>
            categoryPath(p).map((c) => [c.id, c.name] as const),
          ),
        ),
      ].sort((a, b) => a[1].localeCompare(b[1], "tr")),
    [catalog],
  );

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const query = useQuery({
    queryKey: ["pos-lookup", debounced, customerId, categoryId],
    queryFn: () =>
      searchProducts(debounced, customerId, categoryId || undefined),
    enabled: debounced.length >= 2 || categoryId !== "",
    networkMode: "always",
  });

  return (
    <div className="mt-4 min-h-0 flex-1 overflow-auto">
      <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        Manuel arama
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ürün adı / SKU"
          className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
        />
      </label>
      {categories.length > 0 ? (
        <label className="mt-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">
          Kategori
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm font-normal normal-case text-slate-900 outline-none focus:border-[var(--primary)]"
          >
            <option value="">Tüm kategoriler</option>
            {categories.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {query.isError ? (
        <p role="alert" className="mt-3 text-sm text-[var(--error)]">
          {friendlyErrorMessage(query.error)}
        </p>
      ) : query.data?.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Ürün bulunamadı</p>
      ) : null}
      <ul className="mt-3 space-y-1">
        {(query.data ?? []).slice(0, categoryId ? 100 : 12).map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-[var(--primary-light)] pointer-coarse:min-h-11"
              onClick={() => onPick(p)}
              disabled={!p.unitPrice && !allowUnpriced}
            >
              <span>
                <span className="font-medium">{p.name}</span>
                <span className="ml-2 text-xs text-slate-500">{p.sku}</span>
              </span>
              <span className="text-sm font-semibold text-[var(--primary)]">
                {p.unitPrice ?? "—"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
