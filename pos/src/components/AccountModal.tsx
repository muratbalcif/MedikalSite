import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { collectPayment, getCustomerAccount } from "../api/customers";
import { friendlyErrorMessage } from "../api/http";
import { usePosStore, type SelectedCustomer } from "../store/pos-store";
import type { CollectionMethod } from "../types/api";
import { createIdempotencyKey } from "../utils/idempotency";
import { formatTry, money } from "../utils/money";
import { ModalShell } from "./CustomerModal";

const METHODS: Array<{ method: CollectionMethod; label: string }> = [
  { method: "CASH", label: "NAKİT" },
  { method: "CREDIT_CARD", label: "KART" },
  { method: "HAVALE", label: "HAVALE" },
  { method: "EFT", label: "EFT" },
];
const fieldClass =
  "min-h-11 w-full rounded-xl border border-[var(--border)] px-3 py-2";
const day = (iso: string) => iso.split("-").reverse().join(".");

/** Debts of the selected customer and, with the right, a payment for them. */
export function AccountModal({
  customer,
  canCollect,
  onClose,
}: {
  customer: SelectedCustomer;
  canCollect: boolean;
  onClose: () => void;
}) {
  const registerId = usePosStore((s) => s.registerId);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<CollectionMethod>("CASH");
  const [description, setDescription] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // Kept until it succeeds, so a try after a lost answer is not paid twice.
  const requestId = useRef(createIdempotencyKey());

  const account = useQuery({
    queryKey: ["customer-account", customer.id],
    queryFn: () => getCustomerAccount(customer.id),
  });
  const collect = useMutation({
    mutationFn: () =>
      collectPayment(customer.id, {
        requestId: requestId.current,
        registerId: registerId!,
        amount: money(amount.replace(",", ".")).toFixed(2),
        method,
        ...(description.trim() ? { description: description.trim() } : {}),
      }),
    onSuccess: ({ balance }) => {
      requestId.current = createIdempotencyKey();
      setAmount("");
      setDescription("");
      const { customer: current, setCustomer } = usePosStore.getState();
      if (current?.id === customer.id) setCustomer({ ...current, balance });
      void account.refetch();
    },
  });

  function submit() {
    if (collect.isPending) return;
    if (!/^\d+([.,]\d{1,2})?$/.test(amount.trim()) || !Number(amount.replace(",", "."))) {
      setProblem("Geçerli bir tutar yazın");
      return;
    }
    setProblem(null);
    collect.mutate();
  }

  const data = account.data;
  const error =
    problem ??
    (collect.isError ? friendlyErrorMessage(collect.error) : null) ??
    (account.isError ? friendlyErrorMessage(account.error) : null);

  return (
    <ModalShell title={`Hesap: ${customer.name}`} onClose={onClose} wide>
      {data ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Figure label="Bakiye" value={formatTry(data.balance)} />
            <Figure
              label="Gecikmiş"
              value={formatTry(data.overdue)}
              alert={Number(data.overdue) > 0}
            />
            <Figure
              label="Veresiye"
              value={data.allowCredit ? "Açık" : "Kapalı"}
            />
            <Figure
              label="Kalan limit"
              value={
                data.allowCredit
                  ? data.creditLeft
                    ? formatTry(data.creditLeft)
                    : "Limitsiz"
                  : "—"
              }
            />
          </dl>

          <h3 className="mt-4 text-sm font-semibold">Açık borçlar</h3>
          {data.debts.length === 0 ? (
            <p className="text-sm text-slate-600">Açık borç yok.</p>
          ) : (
            <ul className="mt-1 max-h-56 divide-y divide-[var(--border)] overflow-auto rounded-xl border border-[var(--border)]">
              {data.debts.map((debt, index) => (
                <li
                  key={debt.installmentId ?? debt.debtId ?? index}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span>
                    {debt.label}
                    {debt.position ? ` · ${debt.position}/${debt.count}. taksit` : ""}
                    <span
                      className={`block text-xs ${
                        debt.status === "OVERDUE"
                          ? "font-semibold text-[var(--error)]"
                          : "text-slate-600"
                      }`}
                    >
                      {debt.dueDate ? `Vade ${day(debt.dueDate)}` : "Vadesiz"}
                      {debt.status === "OVERDUE" ? " · Gecikti" : ""}
                    </span>
                  </span>
                  <strong className="tabular-nums">{formatTry(debt.open)}</strong>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : account.isPending ? (
        <p className="text-sm text-slate-600">Hesap yükleniyor…</p>
      ) : null}

      {canCollect && data ? (
        <form
          className="mt-5 grid gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="text-sm font-medium">
            Tahsil edilen tutar
            <input
              autoFocus
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              disabled={collect.isPending}
              onChange={(e) => setAmount(e.target.value)}
              className={`${fieldClass} tabular-nums`}
            />
          </label>
          <label className="text-sm font-medium">
            Açıklama (isteğe bağlı)
            <input
              value={description}
              maxLength={500}
              disabled={collect.isPending}
              onChange={(e) => setDescription(e.target.value)}
              className={fieldClass}
            />
          </label>
          <fieldset className="grid grid-cols-4 gap-2 sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">Yöntem</legend>
            {METHODS.map((m) => (
              <button
                key={m.method}
                type="button"
                aria-pressed={method === m.method}
                disabled={collect.isPending}
                onClick={() => setMethod(m.method)}
                className={`min-h-11 rounded-xl border-2 text-sm font-bold ${
                  method === m.method
                    ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                    : "border-[var(--border)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </fieldset>
          <button
            type="submit"
            disabled={collect.isPending}
            className="min-h-12 rounded-2xl bg-[var(--success)] font-bold text-white sm:col-span-2"
          >
            {collect.isPending ? "Kaydediliyor…" : "TAHSİL ET"}
          </button>
          <p className="text-xs text-slate-600 sm:col-span-2">
            Tutar en eski borçtan başlanarak düşülür; fazlası müşterinin
            hesabında alacak olarak kalır.
          </p>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-sm text-[var(--error)]">
          {error}
        </p>
      ) : null}
      {collect.isSuccess && !error ? (
        <p role="status" className="mt-3 text-sm font-semibold text-[var(--success)]">
          {collect.data.code} kaydedildi. Yeni bakiye{" "}
          {formatTry(collect.data.balance)}
          {Number(collect.data.onAccount) > 0
            ? `, ${formatTry(collect.data.onAccount)} hesapta kaldı`
            : ""}
          .
        </p>
      ) : null}
    </ModalShell>
  );
}

function Figure({
  label,
  value,
  alert,
}: {
  label: string;
  value: string;
  alert?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd
        className={`text-lg font-bold tabular-nums ${alert ? "text-[var(--error)]" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}
