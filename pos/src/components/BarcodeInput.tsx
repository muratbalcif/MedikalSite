import { forwardRef, KeyboardEvent, useState } from "react";

export const BarcodeInput = forwardRef<
  HTMLInputElement,
  {
    onSubmit: (value: string) => void;
    /** Every change of the text, for a list that filters while typing. */
    onChange?: (value: string) => void;
    disabled?: boolean;
  }
>(function BarcodeInput({ onSubmit, onChange, disabled }, ref) {
  const [value, setValue] = useState("");
  // The field takes focus after every scan. On a tablet the keyboard would open
  // each time and cover the cart, so it opens only when the field is tapped.
  const [typing, setTyping] = useState(false);

  function change(next: string) {
    setValue(next);
    onChange?.(next);
  }

  function submit() {
    const q = value.trim();
    if (!q) return;
    onSubmit(q);
    change("");
    setTyping(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Scanners end a code with Enter or Tab. Tab in an empty field moves on.
    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey && value.trim())) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div>
      <label
        htmlFor="barcode-input"
        className="text-xs font-semibold uppercase tracking-wide text-slate-500"
      >
        Barkod / Ürün Ara
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="barcode-input"
          ref={ref}
          value={value}
          disabled={disabled}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          inputMode={typing ? "text" : "none"}
          onPointerDown={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          placeholder="Barkod okutun veya yazın + Enter"
          className="w-full rounded-xl border-2 border-[var(--primary)] px-4 py-3 text-lg outline-none focus:ring-4 focus:ring-[var(--primary)]/20"
          autoComplete="off"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={submit}
          className="rounded-xl bg-[var(--primary)] px-4 py-3 font-semibold text-white"
          aria-label="Ara"
        >
          🔍
        </button>
      </div>
    </div>
  );
});
