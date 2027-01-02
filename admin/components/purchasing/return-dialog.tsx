"use client";

import { useRef, useState } from "react";
import { FormDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  Field,
  inputClass,
  PurchaseWarehouse,
  today,
} from "@/components/purchasing/purchasing-ui";
import { fieldClass } from "@/components/stock/stock-ui";
import {
  purchasingService,
  type PurchaseDetail,
} from "@/services/purchasing.service";

export function ReturnDialog({
  invoice,
  onDone,
  onClose,
}: {
  invoice: PurchaseDetail;
  onDone: (id: string) => void;
  onClose: () => void;
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [invoiceNumber, setNumber] = useState("");
  const [invoiceDate, setDate] = useState(today);
  const [warehouseId, setWarehouseId] = useState(invoice.warehouse.id);
  const requestId = useRef(crypto.randomUUID());
  return (
    <FormDialog
      title={`${invoice.code} – tedarikçiye iade`}
      submitLabel="İadeyi kaydet"
      onSubmit={async () => {
        const items = Object.entries(amounts)
          .filter(([, text]) => text.trim() && text.trim() !== "0")
          .map(([itemId, text]) => ({ itemId, quantity: Number(text) }));
        if (!items.length) throw new Error("En az bir ürüne iade miktarı yazın");
        if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) {
          throw new Error("Miktarlar tam sayı olmalı");
        }
        const saved = await purchasingService.giveBack(invoice.id, {
          requestId: requestId.current,
          warehouseId,
          invoiceNumber: invoiceNumber.trim() || undefined,
          invoiceDate,
          reason: reason.trim(),
          items,
        });
        onDone(saved.id);
      }}
      onClose={onClose}
    >
      <p className="text-slate-600">
        Ürünler depodan hemen düşer, iade tutarı borçtan indirilir. Fiyat, iskonto
        ve KDV faturadaki gibidir.
      </p>
      <ul className="max-h-60 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200">
        {invoice.items.map((item) => {
          const left = item.quantity - item.returnedQuantity;
          return (
            <li key={item.id} className="flex items-center justify-between gap-3 p-2">
              <span>
                {item.product.name}
                <span className="block text-xs text-slate-500">
                  En fazla {left} adet
                </span>
              </span>
              <input
                className={`${fieldClass} !w-24 text-right`}
                inputMode="numeric"
                disabled={left === 0}
                aria-label={`${item.product.name} iade miktarı`}
                placeholder="0"
                value={amounts[item.id] ?? ""}
                onChange={(e) =>
                  setAmounts((old) => ({ ...old, [item.id]: e.target.value }))
                }
              />
            </li>
          );
        })}
      </ul>
      <Field label="İade nedeni">
        <input
          className={inputClass}
          required
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="İade fatura no (varsa)">
          <input
            className={inputClass}
            maxLength={40}
            value={invoiceNumber}
            onChange={(e) => setNumber(e.target.value)}
          />
        </Field>
        <Field label="Tarih">
          <input
            type="date"
            className={inputClass}
            required
            value={invoiceDate}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>
      <PurchaseWarehouse value={warehouseId} onChange={setWarehouseId} />
    </FormDialog>
  );
}
