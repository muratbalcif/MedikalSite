"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  fieldClass,
  formatMoney,
  Notice,
  QueryState,
  signed,
  StockPage,
  Table,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { INVENTORY_TX_TYPE_LABEL, labelOrFallback } from "@/lib/enum-labels";
import { stockService } from "@/services/stock.service";

export default function StockReportsPage() {
  const [warehouseId, setWarehouseId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const value = useQuery({
    queryKey: ["stock", "report", "value", warehouseId],
    queryFn: () => stockService.value(warehouseId),
  });
  const movements = useQuery({
    queryKey: ["stock", "report", "movements", warehouseId, from, to],
    queryFn: () => stockService.movementTotals({ warehouseId, from, to }),
  });
  const total = value.data?.total;
  return (
    <StockPage title="Stok Raporları" permission="stock.report">
      <div className="max-w-xs">
        <WarehouseSelect all value={warehouseId} onChange={setWarehouseId} />
      </div>
      <h2 className="text-lg font-semibold">Stok değeri</h2>
      <QueryState query={value} empty={!value.data?.warehouses.length}>
        <Table head={["Depo", "Adet", "Maliyet değeri", "Satış değeri", "Maliyeti bilinmeyen"]}>
          {(value.data?.warehouses ?? []).map((row) => (
            <tr key={row.warehouseId}>
              <td>{row.warehouseName}</td>
              <td className="tabular-nums">{row.quantity}</td>
              <td className="tabular-nums">{formatMoney(row.costValue)}</td>
              <td className="tabular-nums">{formatMoney(row.retailValue)}</td>
              <td className="tabular-nums">{row.withoutCost}</td>
            </tr>
          ))}
          {total && (value.data?.warehouses.length ?? 0) > 1 ? (
            <tr className="font-semibold">
              <td>Toplam</td>
              <td className="tabular-nums">{total.quantity}</td>
              <td className="tabular-nums">{formatMoney(total.costValue)}</td>
              <td className="tabular-nums">{formatMoney(total.retailValue)}</td>
              <td className="tabular-nums">{total.withoutCost}</td>
            </tr>
          ) : null}
        </Table>
        <Notice tone="warning">
          Maliyet, ürünün birim maliyet yazılmış son girişinden alınır. Maliyeti
          bilinmeyen kayıtlar maliyet değerine katılmaz; satış değeri perakende
          fiyattır.
        </Notice>
      </QueryState>
      <h2 className="text-lg font-semibold">Hareket toplamları</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm text-slate-700">
          Başlangıç
          <input
            type="date"
            className={`${fieldClass} mt-1`}
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="block text-sm text-slate-700">
          Bitiş
          <input
            type="date"
            className={`${fieldClass} mt-1`}
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      <QueryState
        query={movements}
        empty={!movements.data?.length}
        emptyText="Bu dönemde hareket yok."
      >
        <Table head={["İşlem", "Hareket sayısı", "Stok değişimi (adet)"]}>
          {(movements.data ?? []).map((row) => (
            <tr key={row.type}>
              <td>{labelOrFallback(INVENTORY_TX_TYPE_LABEL, row.type)}</td>
              <td className="tabular-nums">{row.movements}</td>
              <td className="tabular-nums">{signed(row.change)}</td>
            </tr>
          ))}
        </Table>
      </QueryState>
    </StockPage>
  );
}
