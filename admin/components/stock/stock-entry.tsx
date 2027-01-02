"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  ConfirmDialog,
  fieldClass,
  formatMoney,
  Notice,
  ProductPicker,
  StockPage,
  Table,
  useWarehouses,
  WarehouseSelect,
} from "@/components/stock/stock-ui";
import { stockService, type StockProduct } from "@/services/stock.service";

const REASONS = [
  "Hasarlı ürün",
  "Son kullanma tarihi geçti",
  "Kayıp",
  "İşletme içi kullanım",
  "Tedarikçiye iade",
  "Diğer",
];

type Line = { product: StockProduct; quantity: string; cost: string };
const whole = (text: string) => /^\d+$/.test(text) && Number(text) > 0;
const readCost = (text: string) => Number(text.trim().replace(",", "."));
const validCost = (text: string) =>
  !text.trim() || /^\d+([.,]\d{1,2})?$/.test(text.trim());

/** Stock in and stock out differ only in cost, reason and the stock check. */
export function StockEntry({ kind }: { kind: "in" | "out" }) {
  const isIn = kind === "in";
  const queryClient = useQueryClient();
  const { data: warehouses } = useWarehouses();
  const [warehouseId, setWarehouseId] = useState("");
  const [type, setType] = useState("PURCHASE_IN");
  const [reason, setReason] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // Kept until the entry is saved, so a retry after a lost answer adds nothing.
  const requestId = useRef<string | null>(null);

  function add(product: StockProduct) {
    setDone(null);
    setLines((rows) =>
      rows.some((row) => row.product.id === product.id)
        ? rows.map((row) =>
            row.product.id === product.id
              ? { ...row, quantity: String((Number(row.quantity) || 0) + 1) }
              : row,
          )
        : [...rows, { product, quantity: "1", cost: "" }],
    );
  }
  const change = (id: string, next: Partial<Line>) =>
    setLines((rows) =>
      rows.map((row) => (row.product.id === id ? { ...row, ...next } : row)),
    );

  const problem = !warehouseId
    ? "Depo seçin"
    : lines.length === 0
      ? "En az bir ürün ekleyin"
      : lines.some((line) => !whole(line.quantity))
        ? "Miktarlar 1 veya daha büyük tam sayı olmalı"
        : isIn && lines.some((line) => !validCost(line.cost))
          ? "Birim maliyet geçersiz"
          : !isIn && !reason
            ? "Çıkış nedeni seçin"
            : !isIn &&
                lines.some(
                  (line) =>
                    Number(line.quantity) > line.product.availableQuantity,
                )
              ? "Bazı ürünlerde stok yetersiz"
              : null;

  const pieces = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const totalCost = lines.reduce(
    (sum, l) =>
      sum +
      (Number(l.quantity) || 0) *
        Math.round((validCost(l.cost) ? readCost(l.cost) : 0) * 100),
    0,
  );

  async function save() {
    requestId.current ??= crypto.randomUUID();
    const common = {
      requestId: requestId.current,
      warehouseId,
      documentNumber: documentNumber.trim() || undefined,
      description: description.trim() || undefined,
    };
    if (isIn) {
      await stockService.stockIn({
        ...common,
        type,
        items: lines.map((line) => ({
          productId: line.product.id,
          quantity: Number(line.quantity),
          unitCost: line.cost.trim() ? readCost(line.cost) : undefined,
        })),
      });
    } else {
      await stockService.stockOut({
        ...common,
        reason,
        items: lines.map((line) => ({
          productId: line.product.id,
          quantity: Number(line.quantity),
        })),
      });
    }
    requestId.current = null;
    setDone(
      `${lines.length} çeşit, ${pieces} adet ürün ${isIn ? "stoğa eklendi" : "stoktan düşüldü"}.`,
    );
    setLines([]);
    setDocumentNumber("");
    setDescription("");
    void queryClient.invalidateQueries({ queryKey: ["stock"] });
  }

  return (
    <StockPage
      title={isIn ? "Stok Giriş" : "Stok Çıkış"}
      description={
        isIn
          ? "Depoya gelen ürünleri kaydedin."
          : "Satış dışında depodan çıkan ürünleri kaydedin."
      }
      permission="stock.update"
    >
      {done ? <Notice tone="success">{done}</Notice> : null}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <WarehouseSelect
          value={warehouseId}
          onlyActive={isIn}
          // Stock numbers of the lines belong to the chosen warehouse.
          disabled={lines.length > 0}
          onChange={setWarehouseId}
        />
        {isIn ? (
          <label className="block text-sm text-slate-700">
            Giriş türü
            <select
              className={`${fieldClass} mt-1`}
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="PURCHASE_IN">Satın alma</option>
              <option value="STOCK_IN">Diğer giriş</option>
            </select>
          </label>
        ) : (
          <label className="block text-sm text-slate-700">
            Çıkış nedeni
            <select
              className={`${fieldClass} mt-1`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              <option value="">Seçin…</option>
              {REASONS.map((text) => (
                <option key={text}>{text}</option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-sm text-slate-700">
          Belge no
          <input
            className={`${fieldClass} mt-1`}
            maxLength={80}
            value={documentNumber}
            onChange={(e) => setDocumentNumber(e.target.value)}
          />
        </label>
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

      <ProductPicker warehouseId={warehouseId} onPick={add} />

      {lines.length > 0 ? (
        <Table
          head={[
            "Ürün",
            isIn ? "Mevcut" : "Kullanılabilir",
            "Miktar",
            ...(isIn ? ["Birim maliyet (₺)"] : []),
            "",
          ]}
        >
          {lines.map(({ product, quantity, cost }) => (
            <tr key={product.id}>
              <td>
                {product.name}
                <span className="block text-xs text-slate-500">
                  {product.sku}
                </span>
              </td>
              <td
                className={
                  !isIn && Number(quantity) > product.availableQuantity
                    ? "font-semibold text-red-700"
                    : undefined
                }
              >
                {isIn ? product.quantity : product.availableQuantity}
              </td>
              <td>
                <input
                  className={`${fieldClass} max-w-28`}
                  inputMode="numeric"
                  aria-label={`${product.name} miktarı`}
                  value={quantity}
                  onChange={(e) =>
                    change(product.id, {
                      quantity: e.target.value.replace(/\D/g, "").slice(0, 7),
                    })
                  }
                />
              </td>
              {isIn ? (
                <td>
                  <input
                    className={`${fieldClass} max-w-32`}
                    inputMode="decimal"
                    placeholder="İsteğe bağlı"
                    aria-label={`${product.name} birim maliyeti`}
                    aria-invalid={!validCost(cost)}
                    value={cost}
                    onChange={(e) =>
                      change(product.id, { cost: e.target.value })
                    }
                  />
                </td>
              ) : null}
              <td>
                <button
                  type="button"
                  className="min-h-11 px-2 text-red-700 underline"
                  onClick={() =>
                    setLines((rows) =>
                      rows.filter((row) => row.product.id !== product.id),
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

      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem && lines.length > 0 ? (
          <span className="text-sm text-amber-800">{problem}</span>
        ) : null}
        <Button
          tone="primary"
          disabled={problem !== null}
          onClick={() => setConfirming(true)}
        >
          Kontrol et ve kaydet
        </Button>
      </div>

      {confirming ? (
        <ConfirmDialog
          title={isIn ? "Stok girişi kaydedilsin mi?" : "Stok çıkışı kaydedilsin mi?"}
          confirmLabel="Kaydet"
          onConfirm={save}
          onClose={() => setConfirming(false)}
        >
          <p>
            Depo: <b>{warehouses?.find((w) => w.id === warehouseId)?.name}</b>
            {isIn ? null : (
              <>
                {" "}
                · Neden: <b>{reason}</b>
              </>
            )}
          </p>
          <ul className="max-h-60 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 px-3">
            {lines.map(({ product, quantity }) => (
              <li key={product.id} className="flex justify-between gap-3 py-2">
                <span>{product.name}</span>
                <span className="whitespace-nowrap font-medium">
                  {product.quantity} →{" "}
                  {product.quantity + (isIn ? 1 : -1) * Number(quantity)}
                </span>
              </li>
            ))}
          </ul>
          <p>
            Toplam {lines.length} çeşit, {pieces} adet
            {isIn && totalCost > 0
              ? ` · ${formatMoney((totalCost / 100).toFixed(2))}`
              : ""}
          </p>
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}
