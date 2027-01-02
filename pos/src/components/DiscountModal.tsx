import { useState } from "react";
import { ModalShell } from "./CustomerModal";
import { usePosStore } from "../store/pos-store";
import {
  exceedsMaxDiscount,
  MAX_DISCOUNT_PERCENT,
  priceCart,
  type Discount,
} from "../utils/cart";
import { formatTry } from "../utils/money";

const TYPES: [Discount["type"], string][] = [
  ["percent", "Yüzde (%)"],
  ["amount", "Tutar (₺)"],
];

/** Discount of one product, or of the whole cart without `productId`. */
export function DiscountModal({
  productId,
  onClose,
}: {
  productId?: string;
  onClose: () => void;
}) {
  const { cart, cartDiscount, setLineDiscount, setCartDiscount } =
    usePosStore();
  const line = cart.find((c) => c.productId === productId);
  const current = productId ? line?.discount : cartDiscount;
  const [type, setType] = useState<Discount["type"]>(current?.type ?? "percent");
  const [value, setValue] = useState(current?.value ?? "");

  const text = value.trim().replace(",", ".");
  const valid =
    text === "" ||
    (/^\d+(\.\d{1,2})?$/.test(text) &&
      (type === "amount" || Number(text) <= 100));
  const discount: Discount | null =
    valid && Number(text) > 0 ? { type, value: text } : null;
  const next = priceCart(
    productId
      ? cart.map((c) => (c.productId === productId ? { ...c, discount } : c))
      : cart,
    productId ? cartDiscount : discount,
  );
  const error = !valid
    ? "Geçerli bir değer girin (en fazla 2 ondalık)."
    : discount && exceedsMaxDiscount(next)
      ? `Toplam indirim %${MAX_DISCOUNT_PERCENT} sınırını aşamaz.`
      : null;

  function apply(value: Discount | null) {
    if (productId) setLineDiscount(productId, value);
    else setCartDiscount(value);
    onClose();
  }

  return (
    <ModalShell
      title={line ? `Ürün indirimi: ${line.name}` : "Sepet indirimi (F6)"}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!error) apply(discount);
        }}
      >
        <div className="flex gap-2">
          {TYPES.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={type === key}
              className={`min-h-11 flex-1 rounded-xl px-4 font-medium ${
                type === key
                  ? "bg-[var(--primary)] text-white"
                  : "border border-[var(--border)]"
              }`}
              onClick={() => setType(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          autoFocus
          aria-label="İndirim değeri"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="mt-4 w-full rounded-xl border border-[var(--border)] px-4 py-3 text-lg outline-none focus:border-[var(--primary)]"
          placeholder={type === "amount" ? "0,00" : "0"}
        />
        <p className="mt-3 flex justify-between text-sm">
          <span>Yeni genel toplam</span>
          <strong className="tabular-nums">{formatTry(next.grandTotal)}</strong>
        </p>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-[var(--error)]">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex gap-2">
          {current ? (
            <button
              type="button"
              onClick={() => apply(null)}
              className="min-h-12 rounded-xl border border-[var(--border)] px-4 font-semibold"
            >
              İndirimi kaldır
            </button>
          ) : null}
          <button
            type="submit"
            disabled={!!error}
            className="min-h-12 flex-1 rounded-xl bg-[var(--primary)] font-semibold text-white"
          >
            Uygula
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
