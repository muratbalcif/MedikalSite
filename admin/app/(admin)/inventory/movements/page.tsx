"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { MovementTable } from "@/components/stock/movement-table";
import {
  fieldClass,
  Pager,
  QueryState,
  SearchField,
  StockPage,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { INVENTORY_TX_TYPE_LABEL } from "@/lib/enum-labels";
import { stockService } from "@/services/stock.service";

function Movements() {
  const params = useSearchParams();
  const productId = params.get("productId") ?? undefined;
  const [filter, setFilter] = useState({
    page: 1,
    warehouseId: params.get("warehouseId") ?? "",
    q: "",
    type: "",
    from: "",
    to: "",
  });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const list = useQuery({
    queryKey: ["stock", "movements", productId, filter],
    queryFn: () => stockService.movements({ ...filter, productId }),
  });
  return (
    <StockPage title="Stok Hareketleri" permission="stock.read">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {productId ? (
          <p className="self-end pb-3 text-sm">
            Tek ürünün hareketleri gösteriliyor.
          </p>
        ) : (
          <SearchField onSearch={(q) => q !== filter.q && change({ q })} />
        )}
        <WarehouseSelect
          all
          value={filter.warehouseId}
          onChange={(warehouseId) => change({ warehouseId })}
        />
        <label className="block text-sm text-slate-700">
          İşlem
          <select
            className={`${fieldClass} mt-1`}
            value={filter.type}
            onChange={(e) => change({ type: e.target.value })}
          >
            <option value="">Tümü</option>
            {Object.entries(INVENTORY_TX_TYPE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-slate-700">
          Başlangıç
          <input
            type="date"
            className={`${fieldClass} mt-1`}
            value={filter.from}
            max={filter.to || undefined}
            onChange={(e) => change({ from: e.target.value })}
          />
        </label>
        <label className="block text-sm text-slate-700">
          Bitiş
          <input
            type="date"
            className={`${fieldClass} mt-1`}
            value={filter.to}
            min={filter.from || undefined}
            onChange={(e) => change({ to: e.target.value })}
          />
        </label>
      </div>
      <QueryState query={list} empty={!list.data?.items.length}>
        <MovementTable rows={list.data?.items ?? []} />
      </QueryState>
      <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
    </StockPage>
  );
}

export default function StockMovementsPage() {
  return (
    <Suspense>
      <Movements />
    </Suspense>
  );
}
