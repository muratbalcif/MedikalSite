import { useEffect, useMemo, useRef, useState } from "react";
import { ModalShell } from "./CustomerModal";
import type { PosPaymentMethod } from "../types/api";
import { amountsEqual, formatTry, money, sumAmounts } from "../utils/money";

export const PAYMENT_METHODS: Array<{ method: PosPaymentMethod; label: string }> = [
  { method: "CASH", label: "NAKİT" },
  { method: "CARD", label: "KART" },
  { method: "BANK_TRANSFER", label: "HAVALE/EFT" },
  { method: "ON_ACCOUNT", label: "VERESİYE" },
];

export function paymentLabel(method: PosPaymentMethod): string {
  return PAYMENT_METHODS.find((m) => m.method === method)!.label;
}

type Draft = { method: PosPaymentMethod; amount: string };

export function PaymentModal({
  total,
  hasCustomer,
  allowCredit = true,
  method = "CASH",
  submitting,
  onClose,
  onConfirm,
}: {
  total: string;
  hasCustomer: boolean;
  /** False: this customer may not buy on account. */
  allowCredit?: boolean;
  /** Starts with the whole total on this method. */
  method?: PosPaymentMethod;
  submitting: boolean;
  onClose: () => void;
  onConfirm: (
    payments: Array<{ method: PosPaymentMethod; amount: number }>,
    dueDate?: string,
  ) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([
    { method, amount: total },
  ]);
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const onAccount = drafts.some((d) => d.method === "ON_ACCOUNT");

  function creditProblem(method: PosPaymentMethod): string | null {
    if (method !== "ON_ACCOUNT") return null;
    if (!hasCustomer) return "Veresiye için müşteri seçimi zorunlu";
    return allowCredit ? null : "Bu müşteriye veresiye satış kapalı";
  }

  const paid = useMemo(
    () => sumAmounts(drafts.map((d) => d.amount || 0)),
    [drafts],
  );
  const remaining = money(total).sub(money(paid)).toFixed(2);

  function setSingle(method: PosPaymentMethod) {
    const problem = creditProblem(method);
    setError(problem);
    if (problem) return;
    setDrafts([{ method, amount: total }]);
  }

  function updateAmount(index: number, amount: string) {
    setDrafts((prev) =>
      prev.map((d, i) => (i === index ? { ...d, amount } : d)),
    );
  }

  function addSplit(method: PosPaymentMethod) {
    const problem = creditProblem(method);
    setError(problem);
    if (problem) return;
    const rem = money(remaining);
    if (rem.lessThanOrEqualTo(0)) return;
    setDrafts((prev) => [...prev, { method, amount: rem.toFixed(2) }]);
  }

  function confirm() {
    const problem = onAccount ? creditProblem("ON_ACCOUNT") : null;
    if (problem) {
      setError(problem);
      return;
    }
    if (drafts.some((d) => money(d.amount || 0).decimalPlaces() > 2)) {
      setError("Ödeme tutarları en fazla 2 ondalık olabilir");
      return;
    }
    if (!amountsEqual(paid, total)) {
      setError(`Ödeme toplamı (${formatTry(paid)}) satış tutarıyla eşleşmiyor`);
      return;
    }
    if (drafts.some((d) => money(d.amount || 0).lessThanOrEqualTo(0))) {
      setError("Ödeme tutarları pozitif olmalı");
      return;
    }
    onConfirm(
      drafts.map((d) => ({
        method: d.method,
        amount: money(d.amount).toNumber(),
      })),
      (onAccount && dueDate) || undefined,
    );
  }

  const confirmRef = useRef(confirm);
  confirmRef.current = confirm;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "F12") return;
      e.preventDefault();
      if (!submitting) confirmRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submitting]);

  return (
    <ModalShell title="Ödeme (F8)" onClose={onClose} wide>
      <p className="text-sm text-slate-500">Toplam</p>
      <p className="text-4xl font-bold tabular-nums">{formatTry(total)}</p>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PAYMENT_METHODS.map((m) => (
          <button
            key={m.method}
            type="button"
            disabled={submitting}
            onClick={() => setSingle(m.method)}
            className="rounded-xl border-2 border-[var(--border)] py-4 text-sm font-bold hover:border-[var(--primary)]"
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-2">
        <p className="text-xs font-semibold uppercase text-slate-500">
          Ödeme satırları
        </p>
        {drafts.map((d, i) => (
          <div key={`${d.method}-${i}`} className="flex items-center gap-2">
            <span className="w-32 text-sm font-medium">
              {paymentLabel(d.method)}
            </span>
            <input
              type="number"
              min={0.01}
              step="0.01"
              disabled={submitting}
              value={d.amount}
              autoFocus={i === 0}
              aria-label={`${paymentLabel(d.method)} tutarı`}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirm();
                }
              }}
              onChange={(e) => updateAmount(i, e.target.value)}
              className="flex-1 rounded-xl border border-[var(--border)] px-3 py-2 tabular-nums"
            />
            {drafts.length > 1 ? (
              <button
                type="button"
                disabled={submitting}
                aria-label={`${paymentLabel(d.method)} satırını sil`}
                className="h-11 w-11 rounded-lg text-[var(--error)] hover:bg-red-50"
                onClick={() =>
                  setDrafts((prev) => prev.filter((_, j) => j !== i))
                }
              >
                ✕
              </button>
            ) : null}
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          {PAYMENT_METHODS.map((m) => (
            <button
              key={`add-${m.method}`}
              type="button"
              disabled={submitting}
              className="rounded-lg border border-dashed border-slate-300 px-2 py-1 text-xs pointer-coarse:min-h-11 pointer-coarse:px-3"
              onClick={() => addSplit(m.method)}
            >
              + {m.label}
            </button>
          ))}
        </div>
      </div>

      {onAccount ? (
        <label className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          Veresiye vadesi
          <input
            type="date"
            disabled={submitting}
            value={dueDate}
            min={new Date().toLocaleDateString("en-CA")}
            onChange={(e) => setDueDate(e.target.value)}
            className="rounded-xl border border-[var(--border)] px-3 py-2"
          />
          <span className="text-slate-600">
            Boşsa müşterinin vade günü kullanılır.
          </span>
        </label>
      ) : null}

      <div className="mt-4 flex justify-between text-sm">
        <span>Ödenen: {formatTry(paid)}</span>
        <span
          className={
            amountsEqual(remaining, 0)
              ? "text-[var(--success)]"
              : "text-[var(--error)]"
          }
        >
          Kalan: {formatTry(remaining)}
        </span>
      </div>

      {error ? (
        <p className="mt-3 text-sm text-[var(--error)]" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        disabled={submitting}
        onClick={confirm}
        className="mt-5 w-full rounded-2xl bg-[var(--primary)] py-4 text-lg font-bold text-white hover:bg-[var(--primary-dark)]"
      >
        {submitting ? "Satış işleniyor…" : "SATIŞI TAMAMLA (F12)"}
      </button>
    </ModalShell>
  );
}
