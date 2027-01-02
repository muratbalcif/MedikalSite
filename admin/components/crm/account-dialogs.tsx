"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { amountText, CustomerChooser } from "@/components/crm/crm-ui";
import { amountOf, FormDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  Choice,
  Field,
  formatDay,
  inputClass,
  today,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import { formatMoney, Notice } from "@/components/stock/stock-ui";
import { COLLECTION_METHOD_LABEL } from "@/lib/enum-labels";
import { crmService, type Account, type Debt } from "@/services/crm.service";

const debtKey = (debt: { debtId: string | null; installmentId: string | null }) =>
  `${debt.debtId}:${debt.installmentId ?? ""}`;
export const debtName = (debt: {
  label: string;
  position: number | null;
  count: number | null;
}) =>
  debt.position ? `${debt.label} · ${debt.position}/${debt.count}. taksit` : debt.label;

/** Takes a payment; by hand or from the oldest debt on. */
export function CollectDialog({
  customer: given = null,
  debt,
  onClose,
}: {
  customer?: Chosen;
  /** Starts with this debt chosen. */
  debt?: Pick<Debt, "debtId" | "installmentId" | "open">;
  onClose: () => void;
}) {
  const [customer, setCustomer] = useState<Chosen>(given);
  const [amount, setAmount] = useState(debt ? amountText(debt.open) : "");
  const [method, setMethod] = useState("CASH");
  const [paymentDate, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const [manual, setManual] = useState(!!debt);
  const [parts, setParts] = useState<Record<string, string>>(
    debt ? { [debtKey(debt)]: amountText(debt.open) } : {},
  );
  // Kept while the dialog is open, so a retry after a lost answer counts once.
  const requestId = useRef(crypto.randomUUID());
  const account = useQuery({
    queryKey: ["crm", "account", customer?.id],
    queryFn: () => crmService.account(customer!.id),
    enabled: !!customer,
  });
  const debts = (account.data?.debts ?? []).filter((row) => row.canCollect);
  const surplus =
    Number(amount.replace(",", ".")) >
    debts.reduce((sum, row) => sum + Number(row.open), 0);
  return (
    <FormDialog
      title="Tahsilat al"
      submitLabel="Tahsilatı kaydet"
      onSubmit={async () => {
        if (!customer) throw new Error("Müşteri seçin");
        const allocations = debts
          .filter((row) => parts[debtKey(row)]?.trim())
          .map((row) => ({
            debtId: row.debtId,
            installmentId: row.installmentId ?? undefined,
            amount: amountOf(parts[debtKey(row)]!),
          }));
        if (manual && !allocations.length) {
          throw new Error("En az bir borca tutar yazın veya otomatik dağıtın");
        }
        await crmService.collect({
          requestId: requestId.current,
          customerId: customer.id,
          amount: amountOf(amount),
          method,
          paymentDate,
          description: description.trim() || undefined,
          allocations: manual ? allocations : undefined,
        });
      }}
      onClose={onClose}
    >
      {given ? (
        <p className="font-medium">{given.name}</p>
      ) : (
        <CustomerChooser
          value={customer}
          onChange={(next) => {
            setCustomer(next);
            setParts({});
          }}
        />
      )}
      {account.data ? (
        <p className="text-slate-600">
          Bakiye {formatMoney(account.data.balance)}
          {Number(account.data.overdue) > 0
            ? ` · gecikmiş ${formatMoney(account.data.overdue)}`
            : ""}
        </p>
      ) : null}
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
            max={today()}
            value={paymentDate}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Choice
          label="Yöntem"
          value={method}
          options={COLLECTION_METHOD_LABEL}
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
      {debts.length ? (
        <>
          <Choice
            label="Borçlara dağıtım"
            value={manual ? "manual" : "auto"}
            options={{
              auto: "Otomatik: en eski borçtan başla",
              manual: "Elle: borç ve taksit seç",
            }}
            onChange={(next) => setManual(next === "manual")}
          />
          {manual ? (
            <ul className="max-h-52 space-y-2 overflow-auto">
              {debts.map((row) => (
                <li
                  key={debtKey(row)}
                  className="grid grid-cols-[1fr_8rem] items-center gap-2"
                >
                  <span>
                    {debtName(row)}
                    <span className="block text-xs text-slate-600">
                      Kalan {formatMoney(row.open)}
                      {row.dueDate ? ` · vade ${formatDay(row.dueDate)}` : ""}
                    </span>
                  </span>
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    aria-label={`${debtName(row)} için tutar`}
                    placeholder="0,00"
                    value={parts[debtKey(row)] ?? ""}
                    onChange={(e) =>
                      setParts({ ...parts, [debtKey(row)]: e.target.value })
                    }
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      {account.data && surplus ? (
        <Notice tone="warning">
          Tutar açık borçtan fazla; kalanı müşterinin hesabında alacak olarak
          durur.
        </Notice>
      ) : null}
    </FormDialog>
  );
}

export function AdjustDialog({
  customer,
  onClose,
}: {
  customer: { id: string; name: string };
  onClose: () => void;
}) {
  const [direction, setDirection] = useState("DEBIT");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const requestId = useRef(crypto.randomUUID());
  return (
    <FormDialog
      title={`${customer.name} – cari düzeltme`}
      submitLabel="Düzeltmeyi kaydet"
      onSubmit={async () =>
        crmService.adjust({
          requestId: requestId.current,
          customerId: customer.id,
          direction,
          amount: amountOf(amount),
          note: note.trim(),
        })
      }
      onClose={onClose}
    >
      <Choice
        label="Düzeltme"
        value={direction}
        options={{
          DEBIT: "Borç düzeltme – müşterinin borcu artar",
          CREDIT: "Alacak düzeltme – müşterinin borcu azalır",
        }}
        onChange={setDirection}
      />
      <Field label="Tutar (₺)">
        <input
          className={inputClass}
          inputMode="decimal"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <Field label="Açıklama">
        <input
          className={inputClass}
          required
          minLength={2}
          maxLength={500}
          placeholder="Örn. açılış bakiyesi"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function CreditDialog({
  customerId,
  account,
  onClose,
}: {
  customerId: string;
  account: Account;
  onClose: () => void;
}) {
  const [allowCredit, setAllow] = useState(account.allowCredit);
  const [limit, setLimit] = useState(amountText(account.creditLimit ?? ""));
  const [days, setDays] = useState(String(account.paymentTermDays));
  return (
    <FormDialog
      title="Veresiye ayarları"
      submitLabel="Kaydet"
      onSubmit={async () =>
        crmService.setCredit(customerId, {
          allowCredit,
          creditLimit: limit.trim() ? amountOf(limit) : null,
          paymentTermDays: Number(days),
        })
      }
      onClose={onClose}
    >
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={allowCredit}
          onChange={(e) => setAllow(e.target.checked)}
        />
        Kasada veresiye satış yapılabilir
      </label>
      <Field label="Veresiye limiti (₺, boşsa limitsiz)">
        <input
          className={inputClass}
          inputMode="decimal"
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
        />
      </Field>
      <Field label="Vade günü (0: vadesiz)">
        <input
          type="number"
          min={0}
          max={365}
          required
          className={inputClass}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function PlanDialog({
  customerId,
  debt,
  onClose,
}: {
  customerId: string;
  debt: Debt;
  onClose: () => void;
}) {
  const [count, setCount] = useState("3");
  const [firstDueDate, setFirst] = useState(today);
  return (
    <FormDialog
      title="Taksitlendir"
      submitLabel="Planı oluştur"
      onSubmit={() =>
        crmService.createPlan(customerId, {
          debtId: debt.debtId,
          count: Number(count),
          firstDueDate,
        })
      }
      onClose={onClose}
    >
      <p>
        {debt.label}: {formatMoney(debt.open)} açık borç, aylık eşit taksitlere
        bölünür. Kuruş farkı son taksite yazılır.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Taksit sayısı">
          <input
            type="number"
            min={1}
            max={60}
            required
            className={inputClass}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </Field>
        <Field label="İlk vade">
          <input
            type="date"
            required
            min={debt.date}
            className={inputClass}
            value={firstDueDate}
            onChange={(e) => setFirst(e.target.value)}
          />
        </Field>
      </div>
    </FormDialog>
  );
}
