"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  fieldClass,
  formatDate,
  Pager,
  QueryState,
  StockPage,
  Table,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { TransferBadge } from "@/components/stock/transfer-form";
import { usePermissions } from "@/hooks/use-permissions";
import { TRANSFER_STATUS_LABEL } from "@/lib/enum-labels";
import { stockService } from "@/services/stock.service";

export default function TransfersPage() {
  const { can } = usePermissions();
  const [filter, setFilter] = useState({ page: 1, warehouseId: "", status: "" });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const list = useQuery({
    queryKey: ["stock", "transfers", filter],
    queryFn: () => stockService.transfers(filter),
  });
  return (
    <StockPage
      title="Depo Transferleri"
      permission="stock.read"
      actions={
        can("stock.transfer") ? (
          <Link
            href="/inventory/transfers/new"
            className="inline-flex min-h-11 items-center rounded-md bg-[#16324f] px-4 text-sm font-medium text-white"
          >
            Yeni transfer
          </Link>
        ) : null
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <WarehouseSelect
          all
          value={filter.warehouseId}
          onChange={(warehouseId) => change({ warehouseId })}
        />
        <label className="block text-sm text-slate-700">
          Durum
          <select
            className={`${fieldClass} mt-1`}
            value={filter.status}
            onChange={(e) => change({ status: e.target.value })}
          >
            <option value="">Tümü</option>
            {Object.entries(TRANSFER_STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <QueryState
        query={list}
        empty={!list.data?.items.length}
        emptyText="Transfer bulunamadı."
      >
        <Table head={["Transfer no", "Tarih", "Kaynak", "Hedef", "İçerik", "Durum"]}>
          {(list.data?.items ?? []).map((row) => (
            <tr key={row.id}>
              <td>
                <Link
                  href={`/inventory/transfers/${row.id}`}
                  className="font-medium text-[#1b6b8f] underline"
                >
                  {row.referenceNumber}
                </Link>
              </td>
              <td className="whitespace-nowrap">{formatDate(row.createdAt)}</td>
              <td>{row.sourceWarehouse.name}</td>
              <td>{row.targetWarehouse.name}</td>
              <td>
                {row.productCount} çeşit · {row.totalQuantity} adet
              </td>
              <td>
                <TransferBadge status={row.status} />
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
    </StockPage>
  );
}
