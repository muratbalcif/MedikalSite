"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MovementTable } from "@/components/stock/movement-table";
import {
  formatMoney,
  Notice,
  QueryState,
  StockPage,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { StatCard } from "@/components/ui/stat-card";
import { stockService } from "@/services/stock.service";

const linkClass =
  "inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium hover:bg-slate-50";

export default function StockOverviewPage() {
  const [warehouseId, setWarehouseId] = useState("");
  const overview = useQuery({
    queryKey: ["stock", "overview", warehouseId],
    queryFn: () => stockService.overview(warehouseId),
  });
  const recent = useQuery({
    queryKey: ["stock", "movements", "recent", warehouseId],
    queryFn: () => stockService.movements({ page: 1, warehouseId }),
  });
  const data = overview.data;
  return (
    <StockPage
      title="Stok Genel Bakış"
      permission="stock.read"
      actions={
        <>
          <Link href="/inventory/in" className={linkClass}>
            Stok giriş
          </Link>
          <Link href="/inventory/out" className={linkClass}>
            Stok çıkış
          </Link>
          <Link href="/imports/stock" className={linkClass}>
            Toplu stok güncelleme
          </Link>
        </>
      }
    >
      <div className="max-w-xs">
        <WarehouseSelect all value={warehouseId} onChange={setWarehouseId} />
      </div>
      <QueryState query={overview} empty={!data}>
        {data ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <StatCard label="Stokta olan ürün" value={data.stockedProducts} />
              <Link href="/inventory/critical">
                <StatCard label="Kritik stok" value={data.criticalProducts} />
              </Link>
              <Link href="/inventory/critical?state=out">
                <StatCard label="Stoğu biten" value={data.outOfStockProducts} />
              </Link>
              <StatCard
                label="Stok değeri (maliyet)"
                value={formatMoney(data.value.costValue)}
                hint={`Satış fiyatıyla ${formatMoney(data.value.retailValue)}`}
              />
              <StatCard label="Bugün giren (adet)" value={data.todayIn} />
              <StatCard label="Bugün çıkan (adet)" value={data.todayOut} />
            </div>
            {data.value.withoutCost > 0 ? (
              <Notice tone="warning">
                {data.value.withoutCost} stok kaydının maliyeti bilinmiyor ve
                maliyet değerine katılmadı. Stok girişinde birim maliyet
                yazıldıkça tamamlanır.
              </Notice>
            ) : null}
          </>
        ) : null}
      </QueryState>
      <h2 className="text-lg font-semibold">Son hareketler</h2>
      <QueryState query={recent} empty={!recent.data?.items.length}>
        <MovementTable rows={recent.data?.items.slice(0, 10) ?? []} />
      </QueryState>
    </StockPage>
  );
}
