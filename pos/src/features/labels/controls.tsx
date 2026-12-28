import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LabelData, LabelTemplate } from "./label-model";
import { paintBitmap, renderPrint } from "./label-render";

export const inputClass =
  "mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[var(--primary)]";
export const buttonClass =
  "rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium hover:bg-[var(--primary-light)]";
export const primaryClass =
  "rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--primary-dark)]";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      {children}
    </label>
  );
}

/** Reports only complete, in-range numbers; the text can be half typed. */
export function NumberField({
  label,
  value,
  min,
  max,
  step = 0.5,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const shown = String(Math.round(value * 100) / 100);
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const current = editing ? text : shown;
  const parsed = Number(current.replace(",", "."));
  const valid = current.trim() !== "" && parsed >= min && parsed <= max;
  return (
    <Field label={label}>
      <input
        type="text"
        inputMode="decimal"
        value={current}
        aria-invalid={!valid}
        title={`${min} – ${max}`}
        className={`${inputClass} ${valid ? "" : "border-[var(--error)]"}`}
        onFocus={() => {
          setText(shown);
          setEditing(true);
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const next = value + (e.key === "ArrowUp" ? step : -step);
          const clamped = Math.min(max, Math.max(min, Math.round(next * 100) / 100));
          setText(String(clamped));
          onChange(clamped);
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value.replace(",", "."));
          if (e.target.value.trim() !== "" && n >= min && n <= max) onChange(n);
        }}
      />
    </Field>
  );
}

export function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** The exact dots the printer will get. */
export function LabelPreview({
  template,
  data,
  className = "",
}: {
  template: LabelTemplate;
  data: LabelData;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) paintBitmap(ref.current, renderPrint(template, data).bitmap);
  }, [template, data]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={`${template.name} önizlemesi`}
      className={`border border-slate-300 bg-white shadow ${className}`}
    />
  );
}
