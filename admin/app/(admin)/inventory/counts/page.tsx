"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  ConfirmDialog,
  fieldClass,
  formatDate,
  Pager,
  QueryState,
  signed,
  StockPage,
  Table,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { COUNT_STATUS_LABEL } from "@/lib/enum-labels";
import { stockService } from "@/services/stock.service";

const TONES = {
  IN_PROGRESS: "warn",
  COMPLETED: "good",
  CANCELLED: "bad",
} as const;

export default function CountsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState({ page: 1, warehouseId: "" });
  const [starting, setStarting] = useState(false);
  const [warehouseId, setWarehouseId] = useState("");
  const [description, setDescription] = useState("");
  const list = useQuery({
    queryKey: ["stock", "counts", filter],
    queryFn: () => stockService.counts(filter),
  });
  return (
    <StockPage
      title="Stok Sayımı"
      permission="stock.count"
      actions={
        <Button tone="primary" onClick={() => setStarting(true)}>
          Sayım başlat
        </Button>
      }
    >
      <div className="max-w-xs">
        <WarehouseSelect
          all
          value={filter.warehouseId}
          onChange={(id) => setFilter({ page: 1, warehouseId: id })}
        />
      </div>
      <QueryState
        query={list}
        empty={!list.data?.items.length}
        emptyText="Henüz sayım yapılmadı."
      >
        <Table
          head={["Sayım no", "Depo", "Başlangıç", "İlerleme", "Eksik", "Fazla", "Fark", "Durum"]}
        >
          {(list.data?.items ?? []).map((row) => (
            <tr key={row.id}>
              <td>
                <Link
                  href={`/inventory/counts/${row.id}`}
                  className="font-medium text-[#1b6b8f] underline"
                >
                  {row.countNumber}
                </Link>
              </td>
              <td>{row.warehouse.name}</td>
              <td className="whitespace-nowrap">{formatDate(row.createdAt)}</td>
              <td className="whitespace-nowrap">
                %{row.summary.percent} ({row.summary.counted}/{row.summary.total})
              </td>
              <td>{row.summary.missingQuantity}</td>
              <td>{row.summary.surplusQuantity}</td>
              <td>{signed(row.summary.difference)}</td>
              <td>
                <Badge tone={TONES[row.status]}>
                  {COUNT_STATUS_LABEL[row.status]}
                </Badge>
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      <Pager
        meta={list.data?.meta}
        onPage={(page) => setFilter((old) => ({ ...old, page }))}
      />
      {starting ? (
        <ConfirmDialog
          title="Yeni stok sayımı"
          confirmLabel="Sayımı başlat"
          onClose={() => setStarting(false)}
          onConfirm={async () => {
            if (!warehouseId) throw new Error("Depo seçin");
            const count = await stockService.startCount({
              warehouseId,
              description: description.trim() || undefined,
            });
            void queryClient.invalidateQueries({ queryKey: ["stock"] });
            router.push(`/inventory/counts/${count.id}`);
          }}
        >
          <p>
            Sayım sürerken satış yapılabilir. Bir depoda aynı anda tek sayım
            açık olabilir.
          </p>
          <WarehouseSelect
            onlyActive
            value={warehouseId}
            onChange={setWarehouseId}
          />
          <label className="block">
            Açıklama
            <input
              className={`${fieldClass} mt-1`}
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}
