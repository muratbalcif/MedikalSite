import type { SelectedCustomer } from "../store/pos-store";
import type { PosPaymentMethod } from "../types/api";
import { formatTry } from "../utils/money";
import { PAYMENT_METHODS } from "./PaymentModal";

const actionClass =
  "flex min-h-12 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-white px-3 text-left text-sm font-semibold hover:border-[var(--primary)]";

export function SalePanel({
  customer,
  total,
  empty,
  submitting,
  method,
  onMethod,
  onCustomer,
  onAccount,
  onClearCustomer,
  onPay,
  onComplete,
  onDiscount,
  onReturn,
  onHistory,
  onClear,
}: {
  customer: SelectedCustomer | null;
  total: string;
  empty: boolean;
  submitting: boolean;
  method: PosPaymentMethod | null;
  onMethod: (method: PosPaymentMethod) => void;
  onCustomer: () => void;
  onAccount: () => void;
  onClearCustomer: () => void;
  onPay: () => void;
  onComplete: () => void;
  onDiscount: () => void;
  onReturn: () => void;
  onHistory: () => void;
  onClear: () => void;
}) {
  return (
    <aside
      aria-label="Satış işlemleri"
      className="flex flex-col gap-2 overflow-auto border-t border-[var(--border)] bg-slate-50 p-3 lg:min-h-0 lg:border-l lg:border-t-0"
    >
      <div className="rounded-xl border border-[var(--border)] bg-white p-3">
        <p className="text-xs font-semibold uppercase text-slate-600">
          Müşteri
        </p>
        <p className="font-bold">{customer?.name ?? "Misafir"}</p>
        {customer?.balance != null ? (
          <p className="text-sm tabular-nums text-slate-600">
            Cari bakiye: {formatTry(customer.balance)}
          </p>
        ) : null}
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={onCustomer}
            className="min-h-11 flex-1 rounded-lg bg-[var(--primary-light)] px-3 text-sm font-semibold text-[var(--primary-dark)]"
          >
            Müşteri seç <Key>F4</Key>
          </button>
          {customer ? (
            <button
              type="button"
              onClick={onClearCustomer}
              className="min-h-11 rounded-lg border border-[var(--border)] px-3 text-sm"
            >
              Kaldır
            </button>
          ) : null}
        </div>
        {customer ? (
          <button
            type="button"
            onClick={onAccount}
            className="mt-2 min-h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm font-semibold"
          >
            Hesap / tahsilat
          </button>
        ) : null}
      </div>

      <fieldset className="grid grid-cols-4 gap-2 lg:grid-cols-2">
        <legend className="mb-1 text-xs font-semibold uppercase text-slate-600">
          Ödeme yöntemi
        </legend>
        {PAYMENT_METHODS.map((m) => (
          <button
            key={m.method}
            type="button"
            aria-pressed={method === m.method}
            disabled={submitting}
            onClick={() => onMethod(m.method)}
            className={`min-h-12 rounded-xl border-2 px-1 text-sm font-bold ${
              method === m.method
                ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                : "border-[var(--border)] bg-white hover:border-[var(--primary)]"
            }`}
          >
            {m.label}
          </button>
        ))}
      </fieldset>

      <button
        type="button"
        disabled={empty || submitting}
        onClick={onComplete}
        className="min-h-16 rounded-2xl bg-[var(--success)] px-3 text-lg font-bold text-white shadow hover:brightness-95"
      >
        {submitting ? "Satış işleniyor…" : "SATIŞI TAMAMLA"} <Key>F12</Key>
        <span className="block text-base tabular-nums">{formatTry(total)}</span>
      </button>

      <div className="grid grid-cols-3 gap-2 lg:grid-cols-1">
        <button
          type="button"
          disabled={empty || submitting}
          onClick={onPay}
          className={actionClass}
        >
          Ödeme al / böl <Key>F8</Key>
        </button>
        <button type="button" onClick={onDiscount} className={actionClass}>
          Sepet indirimi <Key>F6</Key>
        </button>
        <button type="button" onClick={onHistory} className={actionClass}>
          Satış geçmişi <Key>F7</Key>
        </button>
        <button type="button" onClick={onReturn} className={actionClass}>
          İade <Key>F9</Key>
        </button>
        <button
          type="button"
          disabled={empty || submitting}
          onClick={onClear}
          className={`${actionClass} text-[var(--error)]`}
        >
          Sepeti temizle
        </button>
      </div>
    </aside>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd className="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-semibold text-white">
      {children}
    </kbd>
  );
}
