"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Choice,
  Field,
  formatDay,
  inputClass,
  today,
  useRefresh,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import {
  Button,
  Dialog,
  errorText,
  formatMoney,
  Notice,
} from "@/components/stock/stock-ui";
import { SUPPLIER_PAYMENT_LABEL } from "@/lib/enum-labels";
import { readAmount } from "@/lib/purchase-math";
import {
  supplierService,
  type Supplier,
  type SupplierForm,
} from "@/services/purchasing.service";

/** A form in a dialog; a refusal stays readable next to the fields. */
export function FormDialog({
  title,
  submitLabel,
  danger,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  submitLabel: string;
  danger?: boolean;
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}) {
  const refresh = useRefresh();
  const run = useMutation({
    mutationFn: onSubmit,
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  return (
    <Dialog
      title={title}
      onClose={() => {
        if (!run.isPending) onClose();
      }}
    >
      <form
        className="space-y-3 text-sm"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!run.isPending) run.mutate();
        }}
      >
        {children}
        {run.error ? (
          <Notice tone="error">{errorText(run.error)}</Notice>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button disabled={run.isPending} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            tone={danger ? "danger" : "primary"}
            disabled={run.isPending}
          >
            {run.isPending ? "Kaydediliyor…" : submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ReasonDialog({
  title,
  submitLabel,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  submitLabel: string;
  onSubmit: (reason: string) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      danger
      onSubmit={() => onSubmit(reason.trim())}
      onClose={onClose}
    >
      {children}
      <Field label="Neden">
        <input
          className={inputClass}
          required
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

const FIELDS: [keyof SupplierForm, string, string?][] = [
  ["name", "Firma adı"],
  ["contactName", "Yetkili kişi"],
  ["taxOffice", "Vergi dairesi"],
  ["taxNumber", "Vergi no / TC kimlik no"],
  ["phone", "Telefon", "tel"],
  ["email", "E-posta", "email"],
  ["address", "Adres"],
];
export function SupplierDialog({
  supplier,
  onClose,
}: {
  supplier: Supplier | null;
  onClose: () => void;
}) {
  const [form, setForm] = useState<SupplierForm>(() => ({
    name: supplier?.name ?? "",
    contactName: supplier?.contactName ?? "",
    taxOffice: supplier?.taxOffice ?? "",
    taxNumber: supplier?.taxNumber ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    address: supplier?.address ?? "",
    notes: supplier?.notes ?? "",
  }));
  return (
    <FormDialog
      title={supplier ? `${supplier.code} düzenle` : "Yeni tedarikçi"}
      submitLabel="Kaydet"
      onSubmit={() => supplierService.save(supplier?.id ?? null, form)}
      onClose={onClose}
    >
      {supplier ? null : (
        <p className="text-slate-600">Tedarikçi kodu otomatik verilir.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([key, label, type = "text"]) => (
          <Field
            key={key}
            label={label}
            className={key === "name" || key === "address" ? "sm:col-span-2" : ""}
          >
            <input
              className={inputClass}
              type={type}
              required={key === "name"}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </Field>
        ))}
        <Field label="Açıklama ve notlar" className="sm:col-span-2">
          <textarea
            className={inputClass}
            rows={3}
            maxLength={2000}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

const AMOUNT_ERROR = "Tutarı 1250,50 biçiminde yazın (binlik ayırıcı olmadan)";
export const amountOf = (text: string) => {
  const amount = readAmount(text);
  if (amount === null || Number(amount) <= 0) throw new Error(AMOUNT_ERROR);
  return amount;
};

export function PaymentDialog({
  supplier: given = null,
  invoice,
  onClose,
}: {
  supplier?: Chosen;
  invoice?: { id: string; remaining: string };
  onClose: () => void;
}) {
  const [supplier, setSupplier] = useState<Chosen>(given);
  const [invoiceId, setInvoiceId] = useState(invoice?.id ?? "");
  const [amount, setAmount] = useState(invoice?.remaining.replace(".", ",") ?? "");
  const [paymentDate, setDate] = useState(today);
  const [method, setMethod] = useState("EFT");
  const [description, setDescription] = useState("");
  // Kept while the dialog is open, so a retry after a lost answer pays once.
  const requestId = useRef(crypto.randomUUID());
  const open = useQuery({
    queryKey: ["purchasing", "open", supplier?.id],
    queryFn: () => supplierService.openInvoices(supplier!.id),
    enabled: !!supplier,
  });
  return (
    <FormDialog
      title="Tedarikçiye ödeme"
      submitLabel="Ödemeyi kaydet"
      onSubmit={async () => {
        if (!supplier) throw new Error("Tedarikçi seçin");
        await supplierService.pay({
          requestId: requestId.current,
          supplierId: supplier.id,
          invoiceId: invoiceId || undefined,
          paymentDate,
          amount: amountOf(amount),
          method,
          description: description.trim() || undefined,
        });
      }}
      onClose={onClose}
    >
      <p className="text-slate-600">
        Yapılmış bir ödemeyi kaydeder; bankaya talimat göndermez.
      </p>
      {given ? (
        <p className="font-medium">{given.name}</p>
      ) : (
        <div className="text-slate-700">
          <ChooseSupplier
            value={supplier}
            onChange={(next) => {
              setSupplier(next);
              setInvoiceId("");
            }}
          />
        </div>
      )}
      <Choice
        label="İlgili fatura"
        value={invoiceId}
        all="Fatura seçmeden cari hesaba"
        options={(open.data ?? []).map((row) => [
          row.id,
          `${row.invoiceNumber} · kalan ${formatMoney(row.remaining)}${row.dueDate ? ` · vade ${formatDay(row.dueDate)}` : ""}`,
        ])}
        onChange={(id) => {
          setInvoiceId(id);
          const row = open.data?.find((entry) => entry.id === id);
          if (row) setAmount(row.remaining.replace(".", ","));
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tutar (₺)">
          <input
            className={inputClass}
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Tarih">
          <input
            type="date"
            className={inputClass}
            required
            value={paymentDate}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Choice
          label="Ödeme yöntemi"
          value={method}
          options={SUPPLIER_PAYMENT_LABEL}
          onChange={setMethod}
        />
        <Field label="Açıklama">
          <input
            className={inputClass}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

/** A plain list: a search form cannot stand inside the dialog's own form. */
function ChooseSupplier({
  value,
  onChange,
}: {
  value: Chosen;
  onChange: (supplier: Chosen) => void;
}) {
  const [q, setQ] = useState("");
  const list = useQuery({
    queryKey: ["purchasing", "choose", q],
    queryFn: () => supplierService.list({ q, limit: 50 }),
  });
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{value.name}</span>
        <Button onClick={() => onChange(null)}>Değiştir</Button>
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Tedarikçi ara">
        <input
          className={inputClass}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </Field>
      <Choice
        label="Tedarikçi"
        value=""
        all={list.isLoading ? "Yükleniyor…" : "Seçin…"}
        options={(list.data?.items ?? []).map((row) => [
          row.id,
          `${row.name} (${row.code})`,
        ])}
        onChange={(id) => {
          const row = list.data?.items.find((entry) => entry.id === id);
          if (row) onChange({ id: row.id, name: row.name });
        }}
      />
    </div>
  );
}

export function AdjustDialog({
  supplier,
  onClose,
}: {
  supplier: { id: string; name: string };
  onClose: () => void;
}) {
  const [side, setSide] = useState("CREDIT");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const requestId = useRef(crypto.randomUUID());
  return (
    <FormDialog
      title={`${supplier.name} – cari düzeltme`}
      submitLabel="Düzeltmeyi kaydet"
      onSubmit={async () =>
        supplierService.adjust(supplier.id, {
          requestId: requestId.current,
          side,
          amount: amountOf(amount),
          date,
          description: description.trim(),
        })
      }
      onClose={onClose}
    >
      <Choice
        label="Düzeltme"
        value={side}
        options={{
          CREDIT: "Alacak düzeltme – borcumuz artar",
          DEBIT: "Borç düzeltme – borcumuz azalır",
        }}
        onChange={setSide}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tutar (₺)">
          <input
            className={inputClass}
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Tarih">
          <input
            type="date"
            className={inputClass}
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Açıklama">
        <input
          className={inputClass}
          required
          maxLength={500}
          placeholder="Örn. açılış bakiyesi"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
