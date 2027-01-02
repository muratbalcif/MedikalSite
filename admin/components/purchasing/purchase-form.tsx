"use client";

import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Field,
  inputClass,
  PurchaseWarehouse,
  SupplierChooser,
  today,
  useRefresh,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import {
  Button,
  errorText,
  fieldClass,
  formatMoney,
  Notice,
  SearchPicker,
  Table,
} from "@/components/stock/stock-ui";
import {
  invoiceTotals,
  lineTotals,
  readAmount,
  readRate,
} from "@/lib/purchase-math";
import {
  purchasingService,
  type PurchaseDetail,
  type PurchaseProduct,
} from "@/services/purchasing.service";

type Line = {
  key: number;
  product: { id: string; name: string; sku: string; barcode: string | null };
  quantity: string;
  price: string;
  discount: string;
  tax: string;
};
const plain = (value: string) => String(Number(value)).replace(".", ",");
const read = (line: Line) => {
  const quantity = /^\d{1,7}$/.test(line.quantity) ? Number(line.quantity) : 0;
  const unitPrice = readAmount(line.price, 4);
  const discountRate = readRate(line.discount);
  const taxRate = line.tax.trim() ? readRate(line.tax) : null;
  return quantity > 0 && unitPrice !== null && discountRate !== null && taxRate !== null
    ? { productId: line.product.id, quantity, unitPrice, discountRate, taxRate }
    : null;
};

/** A new draft, or one that is still open. */
export function PurchaseForm({
  invoice,
  onSaved,
  onCancel,
}: {
  invoice?: PurchaseDetail;
  onSaved: (id: string) => void;
  onCancel?: () => void;
}) {
  const refresh = useRefresh();
  const [supplier, setSupplier] = useState<Chosen>(invoice?.supplier ?? null);
  const [warehouseId, setWarehouseId] = useState(invoice?.warehouse.id ?? "");
  const [invoiceNumber, setNumber] = useState(invoice?.invoiceNumber ?? "");
  const [invoiceDate, setDate] = useState(() => invoice?.invoiceDate ?? today());
  const [dueDate, setDueDate] = useState(invoice?.dueDate ?? "");
  const [description, setDescription] = useState(invoice?.description ?? "");
  const nextKey = useRef(invoice?.items.length ?? 0);
  const [lines, setLines] = useState<Line[]>(
    () =>
      invoice?.items.map((item, key) => ({
        key,
        product: item.product,
        quantity: String(item.quantity),
        price: plain(item.unitPrice),
        discount: plain(item.discountRate),
        tax: plain(item.taxRate),
      })) ?? [],
  );
  // The same form keeps its id, so a retry after a lost answer adds nothing.
  const request = useRef({ body: "", id: "" });

  function add(product: PurchaseProduct) {
    setLines((rows) => {
      // The same barcode again means one more piece of the same line.
      const last = rows.findLast((row) => row.product.id === product.id);
      if (last) {
        return rows.map((row) =>
          row === last
            ? { ...row, quantity: String((Number(row.quantity) || 0) + 1) }
            : row,
        );
      }
      return [
        ...rows,
        {
          key: nextKey.current++,
          product,
          quantity: "1",
          price: product.lastCost ? plain(product.lastCost) : "",
          discount: "0",
          tax: plain(product.vatRate),
        },
      ];
    });
  }
  const change = (key: number, next: Partial<Line>) =>
    setLines((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...next } : row)),
    );

  const entered = lines.map(read);
  const good = entered.filter((line) => line !== null);
  const totals = invoiceTotals(good.map(lineTotals));
  const bad = lines.find((_, index) => !entered[index]);
  const problem = !supplier
    ? "Tedarikçi seçin"
    : !invoiceNumber.trim()
      ? "Fatura numarasını yazın"
      : !invoiceDate
        ? "Fatura tarihini seçin"
        : dueDate && dueDate < invoiceDate
          ? "Vade, fatura tarihinden önce olamaz"
          : !warehouseId
            ? "Depo seçin"
            : lines.length === 0
              ? "En az bir ürün ekleyin"
              : bad
                ? `${bad.product.name}: miktar, fiyat (örn. 1250,50), iskonto ve KDV oranını kontrol edin`
                : null;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        supplierId: supplier!.id,
        warehouseId,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        dueDate: dueDate || undefined,
        description: description.trim() || undefined,
        items: good,
      };
      if (invoice) return purchasingService.update(invoice.id, body);
      const text = JSON.stringify(body);
      if (request.current.body !== text) {
        request.current = { body: text, id: crypto.randomUUID() };
      }
      return purchasingService.create({ ...body, requestId: request.current.id });
    },
    onSuccess: async (saved) => {
      await refresh();
      onSaved(saved.id);
    },
  });

  const cell = (
    line: Line,
    field: "quantity" | "price" | "discount" | "tax",
    label: string,
    width: string,
  ) => (
    <td>
      <input
        className={`${fieldClass} ${width} text-right tabular-nums`}
        inputMode={field === "quantity" ? "numeric" : "decimal"}
        aria-label={`${line.product.name} ${label}`}
        value={line[field]}
        onChange={(e) => change(line.key, { [field]: e.target.value })}
      />
    </td>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2">
        <SupplierChooser onlyActive value={supplier} onChange={setSupplier} />
        <PurchaseWarehouse value={warehouseId} onChange={setWarehouseId} />
        <Field label="Fatura no">
          <input
            className={inputClass}
            maxLength={40}
            value={invoiceNumber}
            onChange={(e) => setNumber(e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Fatura tarihi">
            <input
              type="date"
              className={inputClass}
              value={invoiceDate}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="Vade (isteğe bağlı)">
            <input
              type="date"
              className={inputClass}
              min={invoiceDate}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Açıklama" className="md:col-span-2">
          <input
            className={inputClass}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
      <SearchPicker
        label="Ürün ekle"
        placeholder="Barkod okutun veya ad / kod yazıp Enter'a basın"
        emptyText="Ürün bulunamadı."
        search={purchasingService.products}
        info={(row) =>
          row.lastCost ? `Son alış ${formatMoney(row.lastCost)}` : "Maliyet yok"
        }
        onPick={add}
      />
      {lines.length ? (
        <Table
          head={["Ürün", "Miktar", "Birim fiyat (KDV hariç)", "İskonto %", "KDV %", "Toplam (KDV dahil)", ""]}
        >
          {lines.map((line, index) => {
            const values = entered[index];
            return (
              <tr key={line.key}>
                <td className="min-w-48">
                  {line.product.name}
                  <span className="block text-xs text-slate-500">
                    {[line.product.sku, line.product.barcode]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </td>
                {cell(line, "quantity", "miktarı", "w-24")}
                {cell(line, "price", "birim fiyatı", "w-32")}
                {cell(line, "discount", "iskonto oranı", "w-20")}
                {cell(line, "tax", "KDV oranı", "w-20")}
                <td className="whitespace-nowrap text-right tabular-nums">
                  {values ? formatMoney(lineTotals(values).total.toFixed(2)) : "—"}
                </td>
                <td>
                  <button
                    type="button"
                    className="min-h-11 text-red-700 underline"
                    aria-label={`${line.product.name} satırını kaldır`}
                    onClick={() =>
                      setLines((rows) => rows.filter((row) => row !== line))
                    }
                  >
                    Kaldır
                  </button>
                </td>
              </tr>
            );
          })}
        </Table>
      ) : null}
      <PurchaseTotals {...totals} />
      {save.error ? <Notice tone="error">{errorText(save.error)}</Notice> : null}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem ? <p className="text-sm text-slate-600">{problem}</p> : null}
        {onCancel ? (
          <Button disabled={save.isPending} onClick={onCancel}>
            Vazgeç
          </Button>
        ) : null}
        <Button
          tone="primary"
          disabled={!!problem || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? "Kaydediliyor…" : "Taslağı kaydet"}
        </Button>
      </div>
    </div>
  );
}

export function PurchaseTotals(totals: {
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
}) {
  return (
    <dl className="ml-auto grid max-w-xs grid-cols-2 gap-y-1 text-sm [&>dd]:text-right [&>dd]:tabular-nums">
      <dt>Ara toplam</dt>
      <dd>{formatMoney(totals.subtotal)}</dd>
      <dt>İskonto</dt>
      <dd>{formatMoney(totals.discount)}</dd>
      <dt>KDV toplamı</dt>
      <dd>{formatMoney(totals.tax)}</dd>
      <dt className="text-base font-semibold">Genel toplam</dt>
      <dd className="text-base font-semibold">{formatMoney(totals.total)}</dd>
    </dl>
  );
}
