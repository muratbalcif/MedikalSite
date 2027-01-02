import { memo, useState } from "react";
import { usePosStore, type CartLine } from "../store/pos-store";
import type { PricedCart } from "../utils/cart";
import { formatTry } from "../utils/money";

export const quantityInputId = (productId: string) => `qty-${productId}`;

export function CartPanel({
  priced,
  onLineDiscount,
  onQuantityDone,
}: {
  priced: PricedCart;
  onLineDiscount: (productId: string) => void;
  onQuantityDone: () => void;
}) {
  const cart = usePosStore((s) => s.cart);
  const selectedId = usePosStore((s) => s.selectedLineId);
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <section
      aria-label="Sepet"
      className="flex min-h-0 flex-col border-[var(--border)] bg-slate-50 p-3 lg:border-r"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-base font-bold">SEPET</h2>
        <span className="text-sm text-slate-600">
          {cart.length} çeşit · {count} adet
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-[var(--border)] bg-white">
        {cart.length === 0 ? (
          <p className="p-8 text-center text-slate-600">
            Sepet boş. Barkod okutun veya ürün seçin.
          </p>
        ) : (
          <ul>
            {cart.map((line, index) => {
              const price = priced.lines[index]!;
              return (
                <CartRow
                  key={line.productId}
                  line={line}
                  selected={selectedId === line.productId}
                  tax={price.taxAmount.toFixed(2)}
                  discount={price.lineDiscount.toFixed(2)}
                  total={price.total.toFixed(2)}
                  onLineDiscount={onLineDiscount}
                  onQuantityDone={onQuantityDone}
                />
              );
            })}
          </ul>
        )}
      </div>

      <dl className="mt-3 rounded-xl border border-[var(--border)] bg-white px-4 py-3 text-sm tabular-nums">
        <TotalRow label="Ara toplam" value={formatTry(priced.gross)} />
        <TotalRow
          label="Ürün indirimi"
          value={`−${formatTry(priced.lineDiscountTotal)}`}
        />
        <TotalRow
          label="Sepet indirimi"
          value={`−${formatTry(priced.cartDiscountTotal)}`}
        />
        <TotalRow label="KDV (fiyata dahil)" value={formatTry(priced.taxTotal)} />
        <div className="mt-1 flex items-baseline justify-between border-t border-[var(--border)] pt-2">
          <dt className="font-bold">GENEL TOPLAM</dt>
          <dd
            data-testid="grand-total"
            className="text-3xl font-bold text-[var(--primary-dark)]"
          >
            {formatTry(priced.grandTotal)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-0.5">
      <dt className="text-slate-600">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const stepClass =
  "h-10 w-10 rounded-lg border border-slate-300 bg-white text-lg font-bold hover:bg-slate-100 pointer-coarse:h-11 pointer-coarse:w-11";

const CartRow = memo(function CartRow({
  line,
  selected,
  tax,
  discount,
  total,
  onLineDiscount,
  onQuantityDone,
}: {
  line: CartLine;
  selected: boolean;
  tax: string;
  discount: string;
  total: string;
  onLineDiscount: (productId: string) => void;
  onQuantityDone: () => void;
}) {
  const { selectLine, increment, decrement, removeLine } =
    usePosStore.getState();
  const short = line.quantity > line.availableStock;
  return (
    <li
      aria-current={selected || undefined}
      className={`border-b border-slate-100 p-3 ${
        selected ? "bg-[var(--primary-light)]" : ""
      }`}
      onClick={() => selectLine(line.productId)}
    >
      <div className="flex gap-3">
        <ProductImage url={line.imageUrl} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{line.name}</p>
          <p className="break-words text-xs text-slate-600">
            {line.sku}
            {line.barcode ? ` · ${line.barcode}` : ""}
          </p>
        </div>
        <button
          type="button"
          aria-label={`${line.name} ürününü sil`}
          className="h-9 w-9 shrink-0 rounded-lg text-lg text-[var(--error)] hover:bg-red-50 pointer-coarse:h-11 pointer-coarse:w-11"
          onClick={(e) => {
            e.stopPropagation();
            removeLine(line.productId);
          }}
        >
          ✕
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Azalt"
            className={stepClass}
            onClick={() => decrement(line.productId)}
          >
            −
          </button>
          <QuantityInput
            productId={line.productId}
            name={line.name}
            quantity={line.quantity}
            onDone={onQuantityDone}
          />
          <button
            type="button"
            aria-label="Artır"
            className={stepClass}
            onClick={() => increment(line.productId)}
          >
            +
          </button>
          <span className="ml-1 text-sm tabular-nums text-slate-600">
            × {formatTry(line.unitPrice)}
          </span>
        </div>
        <span className="text-lg font-bold tabular-nums">
          {formatTry(total)}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-600">
        <button
          type="button"
          className="min-h-8 rounded px-1 font-medium text-[var(--primary)] underline pointer-coarse:min-h-11"
          onClick={() => onLineDiscount(line.productId)}
        >
          {line.discount
            ? `İndirim −${formatTry(discount)}${
                line.discount.type === "percent"
                  ? ` (%${line.discount.value})`
                  : ""
              }`
            : "İndirim ekle"}
        </button>
        <span className="tabular-nums">
          KDV %{Number(line.vatRate)} · {formatTry(tax)}
        </span>
      </div>
      {short ? (
        <p className="mt-1 text-xs font-semibold text-[var(--error)]">
          Stok yetersiz: {line.availableStock} adet var
        </p>
      ) : null}
    </li>
  );
});

/** Keeps the typed text until it is left, so the field can be emptied first. */
function QuantityInput({
  productId,
  name,
  quantity,
  onDone,
}: {
  productId: string;
  name: string;
  quantity: number;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    const value = Number(draft);
    if (draft && Number.isInteger(value) && value >= 1) {
      usePosStore.getState().setQuantity(productId, value);
    }
    setDraft(null);
  }

  return (
    <input
      id={quantityInputId(productId)}
      aria-label={`${name} adedi`}
      inputMode="numeric"
      autoComplete="off"
      className="h-10 w-14 rounded-lg border border-slate-300 bg-white text-center text-base font-semibold tabular-nums pointer-coarse:h-11"
      value={draft ?? quantity}
      onFocus={(e) => e.target.select()}
      onChange={(e) =>
        setDraft(e.target.value.replace(/\D/g, "").slice(0, 5))
      }
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          onDone();
        }
        if (e.key === "Escape") {
          e.stopPropagation();
          setDraft(null);
          onDone();
        }
      }}
    />
  );
}

export function ProductImage({
  url,
  className,
}: {
  url?: string | null;
  className: string;
}) {
  const [broken, setBroken] = useState(false);
  return url && !broken ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
      className={`shrink-0 rounded-lg bg-white object-contain ${className}`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xl text-slate-400 ${className}`}
    >
      ✚
    </span>
  );
}
