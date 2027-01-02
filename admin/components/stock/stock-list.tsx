"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ConfirmDialog,
  fieldClass,
  Pager,
  QueryState,
  SearchField,
  StockBadge,
  Table,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { stockService, type StockRow } from "@/services/stock.service";

const STATES = [
  ["", "Tüm durumlar"],
  ["critical", "Kritik (asgari veya altında)"],
  ["out", "Stoğu biten"],
  ["below", "Asgari stoğun altında"],
] as const;

export function StockList({
  initialState = "",
  critical,
  warehouseId: fixedWarehouse,
}: {
  initialState?: string;
  /** Shows only the low states. */
  critical?: boolean;
  warehouseId?: string;
}) {
  const { can } = usePermissions();
  const [filter, setFilter] = useState({
    page: 1,
    warehouseId: fixedWarehouse ?? "",
    q: "",
    state: initialState,
  });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const [edit, setEdit] = useState<
    { row: StockRow; what: "limits" | "quantity" } | null
  >(null);
  const list = useQuery({
    queryKey: ["stock", "list", filter],
    queryFn: () => stockService.list(filter),
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SearchField onSearch={(q) => q !== filter.q && change({ q })} />
        {fixedWarehouse ? null : (
          <WarehouseSelect
            all
            value={filter.warehouseId}
            onChange={(warehouseId) => change({ warehouseId })}
          />
        )}
        <label className="block text-sm text-slate-700">
          Durum
          <select
            className={`${fieldClass} mt-1`}
            value={filter.state}
            onChange={(e) => change({ state: e.target.value })}
          >
            {STATES.filter(([value]) => value || !critical).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </select>
        </label>
      </div>
      <QueryState
        query={list}
        empty={!list.data?.items.length}
        emptyText={critical ? "Bu durumda ürün yok." : "Stok kaydı bulunamadı."}
      >
        <Table
          head={[
            "Ürün",
            "Depo",
            "Stok",
            "Ayrılan",
            "Kullanılabilir",
            "Asgari / Azami",
            "Durum",
            "İşlem",
          ]}
        >
          {(list.data?.items ?? []).map((row) => (
            <tr key={`${row.productId}:${row.warehouseId}`}>
              <td className="min-w-48">
                {can("product.read") ? (
                  <Link
                    href={`/products/${row.productId}?tab=inventory`}
                    className="text-[#1b6b8f] underline"
                  >
                    {row.name}
                  </Link>
                ) : (
                  row.name
                )}
                <span className="block text-xs text-slate-500">
                  {[row.sku, row.barcode].filter(Boolean).join(" · ")}
                  {row.active ? "" : " · pasif ürün"}
                </span>
              </td>
              <td>{row.warehouseName}</td>
              <td className="tabular-nums">{row.quantity}</td>
              <td className="tabular-nums">{row.reservedQuantity}</td>
              <td className="font-semibold tabular-nums">
                {row.availableQuantity}
              </td>
              <td className="tabular-nums">
                {row.minimumQuantity} / {row.maximumQuantity ?? "—"}
              </td>
              <td>
                <StockBadge
                  available={row.availableQuantity}
                  minimum={row.minimumQuantity}
                />
              </td>
              <td>
                <div className="flex flex-wrap gap-x-3">
                  <Link
                    href={`/inventory/movements?productId=${row.productId}&warehouseId=${row.warehouseId}`}
                    className="inline-flex min-h-9 items-center text-[#1b6b8f] underline"
                  >
                    Hareketler
                  </Link>
                  {can("stock.update") ? (
                    <button
                      type="button"
                      className="min-h-9 whitespace-nowrap text-[#1b6b8f] underline"
                      onClick={() => setEdit({ row, what: "limits" })}
                    >
                      Asgari stok
                    </button>
                  ) : null}
                  {can("stock.adjust") ? (
                    <button
                      type="button"
                      className="min-h-9 whitespace-nowrap text-[#1b6b8f] underline"
                      onClick={() => setEdit({ row, what: "quantity" })}
                    >
                      Düzelt
                    </button>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
      {edit?.what === "limits" ? (
        <LimitsDialog row={edit.row} onClose={() => setEdit(null)} />
      ) : edit ? (
        <AdjustDialog row={edit.row} onClose={() => setEdit(null)} />
      ) : null}
    </div>
  );
}

const readWhole = (text: string) => {
  if (!/^\d+$/.test(text)) throw new Error("Tam sayı girin");
  return Number(text);
};

function LimitsDialog({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [minimum, setMinimum] = useState(String(row.minimumQuantity));
  const [maximum, setMaximum] = useState(String(row.maximumQuantity ?? ""));
  return (
    <ConfirmDialog
      title="Asgari ve azami stok"
      confirmLabel="Kaydet"
      onClose={onClose}
      onConfirm={async () => {
        await stockService.setLimits(row.productId, {
          warehouseId: row.warehouseId,
          minimumQuantity: readWhole(minimum),
          maximumQuantity: maximum ? readWhole(maximum) : null,
        });
        void queryClient.invalidateQueries({ queryKey: ["stock"] });
      }}
    >
      <p>
        {row.name} · {row.warehouseName}
      </p>
      <label className="block">
        Asgari stok (bu sayıya inince uyarılır)
        <input
          className={`${fieldClass} mt-1`}
          inputMode="numeric"
          value={minimum}
          onChange={(e) => setMinimum(e.target.value.trim())}
        />
      </label>
      <label className="block">
        Azami stok (isteğe bağlı)
        <input
          className={`${fieldClass} mt-1`}
          inputMode="numeric"
          value={maximum}
          onChange={(e) => setMaximum(e.target.value.trim())}
        />
      </label>
    </ConfirmDialog>
  );
}

function AdjustDialog({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [quantity, setQuantity] = useState(String(row.quantity));
  const [description, setDescription] = useState("");
  return (
    <ConfirmDialog
      title="Stok düzeltme"
      confirmLabel="Stoğu düzelt"
      onClose={onClose}
      onConfirm={async () => {
        if (!description.trim()) throw new Error("Düzeltme nedenini yazın");
        await stockService.adjust({
          warehouseId: row.warehouseId,
          productId: row.productId,
          quantity: readWhole(quantity),
          description: description.trim(),
        });
        void queryClient.invalidateQueries({ queryKey: ["stock"] });
      }}
    >
      <p>
        {row.name} · {row.warehouseName} · şu an {row.quantity} adet
      </p>
      <label className="block">
        Doğru stok
        <input
          className={`${fieldClass} mt-1`}
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value.trim())}
        />
      </label>
      <label className="block">
        Neden
        <input
          className={`${fieldClass} mt-1`}
          maxLength={400}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
    </ConfirmDialog>
  );
}
