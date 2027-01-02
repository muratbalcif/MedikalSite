"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Badge,
  Button,
  errorText,
  fieldClass,
  Notice,
  ProductPicker,
  Table,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { TRANSFER_STATUS_LABEL } from "@/lib/enum-labels";
import {
  stockService,
  type TransferDetail,
  type TransferStatus,
} from "@/services/stock.service";

const TONES = {
  DRAFT: "muted",
  PENDING: "warn",
  APPROVED: "info",
  COMPLETED: "good",
  CANCELLED: "bad",
} as const;
export const TransferBadge = ({ status }: { status: TransferStatus }) => (
  <Badge tone={TONES[status]}>{TRANSFER_STATUS_LABEL[status]}</Badge>
);

type Line = {
  productId: string;
  name: string;
  sku: string;
  available: number;
  quantity: string;
};

/** A new transfer, or a draft being changed. */
export function TransferForm({
  transfer,
  onSaved,
}: {
  transfer?: TransferDetail;
  onSaved: (saved: TransferDetail) => void;
}) {
  const [source, setSource] = useState(transfer?.sourceWarehouse.id ?? "");
  const [target, setTarget] = useState(transfer?.targetWarehouse.id ?? "");
  const [description, setDescription] = useState(transfer?.description ?? "");
  const [lines, setLines] = useState<Line[]>(
    (transfer?.items ?? []).map((item) => ({
      productId: item.productId,
      name: item.product.name,
      sku: item.product.sku,
      available: item.availableAtSource,
      quantity: String(item.quantity),
    })),
  );
  const save = useMutation({
    mutationFn: (status: "DRAFT" | "PENDING") =>
      stockService.saveTransfer(transfer?.id ?? null, {
        sourceWarehouseId: source,
        targetWarehouseId: target,
        status,
        description: description.trim(),
        items: lines.map((line) => ({
          productId: line.productId,
          quantity: Number(line.quantity),
        })),
      }),
    onSuccess: onSaved,
  });
  const change = (id: string, quantity: string) =>
    setLines((rows) =>
      rows.map((row) => (row.productId === id ? { ...row, quantity } : row)),
    );
  const problem =
    !source || !target
      ? "Kaynak ve hedef depoyu seçin"
      : source === target
        ? "Kaynak ve hedef depo aynı olamaz"
        : lines.length === 0
          ? "En az bir ürün ekleyin"
          : lines.some((line) => !(Number(line.quantity) > 0))
            ? "Miktarlar 1 veya daha büyük olmalı"
            : lines.some((line) => Number(line.quantity) > line.available)
              ? "Bazı ürünlerde kaynak deponun stoğu yetersiz"
              : null;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <WarehouseSelect
          label="Kaynak depo"
          value={source}
          disabled={lines.length > 0}
          onChange={setSource}
        />
        <WarehouseSelect
          label="Hedef depo"
          value={target}
          onlyActive
          onChange={setTarget}
        />
        <label className="block text-sm text-slate-700">
          Açıklama
          <input
            className={`${fieldClass} mt-1`}
            maxLength={400}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>
      <ProductPicker
        warehouseId={source}
        onPick={(product) =>
          setLines((rows) =>
            rows.some((row) => row.productId === product.id)
              ? rows.map((row) =>
                  row.productId === product.id
                    ? {
                        ...row,
                        quantity: String((Number(row.quantity) || 0) + 1),
                      }
                    : row,
                )
              : [
                  ...rows,
                  {
                    productId: product.id,
                    name: product.name,
                    sku: product.sku,
                    available: product.availableQuantity,
                    quantity: "1",
                  },
                ],
          )
        }
      />
      {lines.length > 0 ? (
        <Table head={["Ürün", "Kaynakta", "Miktar", ""]}>
          {lines.map((line) => (
            <tr key={line.productId}>
              <td>
                {line.name}
                <span className="block text-xs text-slate-500">{line.sku}</span>
              </td>
              <td
                className={
                  Number(line.quantity) > line.available
                    ? "font-semibold text-red-700"
                    : undefined
                }
              >
                {line.available}
              </td>
              <td>
                <input
                  className={`${fieldClass} max-w-28`}
                  inputMode="numeric"
                  aria-label={`${line.name} miktarı`}
                  value={line.quantity}
                  onChange={(e) =>
                    change(
                      line.productId,
                      e.target.value.replace(/\D/g, "").slice(0, 7),
                    )
                  }
                />
              </td>
              <td>
                <button
                  type="button"
                  className="min-h-11 px-2 text-red-700 underline"
                  onClick={() =>
                    setLines((rows) =>
                      rows.filter((row) => row.productId !== line.productId),
                    )
                  }
                >
                  Çıkar
                </button>
              </td>
            </tr>
          ))}
        </Table>
      ) : null}
      {save.error ? <Notice tone="error">{errorText(save.error)}</Notice> : null}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem && lines.length > 0 ? (
          <span className="text-sm text-amber-800">{problem}</span>
        ) : null}
        <Button
          disabled={problem !== null || save.isPending}
          onClick={() => save.mutate("DRAFT")}
        >
          Taslak kaydet
        </Button>
        <Button
          tone="primary"
          disabled={problem !== null || save.isPending}
          onClick={() => save.mutate("PENDING")}
        >
          Onaya gönder
        </Button>
      </div>
    </div>
  );
}
