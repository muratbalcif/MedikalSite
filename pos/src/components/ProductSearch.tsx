import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { lookupProducts } from "../api/pos";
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

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const query = useQuery({
    queryKey: ["pos-lookup", debounced, customerId],
    queryFn: () => lookupProducts(debounced, customerId),
    enabled: debounced.length >= 2,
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
      <ul className="mt-3 space-y-1">
        {(query.data ?? []).slice(0, 12).map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-[var(--primary-light)]"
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
