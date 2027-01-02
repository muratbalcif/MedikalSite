"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ModulePage } from "@/components/auth/module-page";
import { usePermissions } from "@/hooks/use-permissions";
import { ApiError } from "@/lib/api-client";
import { isOnlyCashier } from "@/lib/permissions";
import {
  stockService,
  warehouseService,
  type StockProduct,
} from "@/services/stock.service";

export const fieldClass =
  "min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";

export const errorText = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : error instanceof TypeError
      ? "Sunucuya ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin."
      : error instanceof Error
        ? error.message
        : "İşlem yapılamadı";

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
  });
export const formatMoney = (value: string) =>
  Number(value).toLocaleString("tr-TR", { style: "currency", currency: "TRY" });
export const signed = (value: number) =>
  value > 0 ? `+${value}` : String(value);

export function StockPage({
  title,
  description,
  permission,
  actions,
  children,
}: {
  title: string;
  description?: string;
  permission: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { roles } = usePermissions();
  if (isOnlyCashier(roles)) {
    return <Notice tone="warning">Bu sayfa için yetkiniz yok.</Notice>;
  }
  return (
    <ModulePage permission={permission}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-slate-900">
              {title}
            </h1>
            {description ? (
              <p className="text-sm text-slate-600">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
        {children}
      </div>
    </ModulePage>
  );
}

export function Button({
  tone = "plain",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "plain" | "primary" | "danger";
}) {
  return (
    <button
      type="button"
      {...props}
      className={clsx(
        "min-h-11 rounded-md px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
        tone === "plain" && "border border-slate-300 bg-white hover:bg-slate-50",
        tone === "primary" && "bg-[#16324f] text-white hover:bg-[#1b6b8f]",
        tone === "danger" && "bg-red-600 text-white hover:bg-red-700",
        className,
      )}
    />
  );
}

const TONES = {
  error: "border-red-200 bg-red-50 text-red-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
};
export function Notice({
  tone,
  children,
}: {
  tone: keyof typeof TONES;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={clsx("rounded-lg border p-4 text-sm", TONES[tone])}
    >
      {children}
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone: "good" | "warn" | "bad" | "muted" | "info";
  children: ReactNode;
}) {
  return (
    <span
      className={clsx(
        "inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        {
          good: "bg-emerald-100 text-emerald-800",
          warn: "bg-amber-100 text-amber-900",
          bad: "bg-red-100 text-red-800",
          muted: "bg-slate-100 text-slate-700",
          info: "bg-[#d9e8ef] text-[#16324f]",
        }[tone],
      )}
    >
      {children}
    </span>
  );
}

/** Loading, error and empty states of a list in one place. */
export function QueryState({
  query,
  empty,
  emptyText = "Kayıt bulunamadı.",
  children,
}: {
  query: { isLoading: boolean; error: unknown; refetch: () => unknown };
  empty: boolean;
  emptyText?: string;
  children: ReactNode;
}) {
  if (query.isLoading) {
    return (
      <div className="space-y-2" aria-label="Yükleniyor" role="status">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-200" />
        ))}
      </div>
    );
  }
  if (query.error) {
    return (
      <Notice tone="error">
        {errorText(query.error)}{" "}
        <button
          type="button"
          className="font-medium underline"
          onClick={() => void query.refetch()}
        >
          Tekrar dene
        </button>
      </Notice>
    );
  }
  if (empty) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-slate-600">
        {emptyText}
      </p>
    );
  }
  return <>{children}</>;
}

export function Table({
  head,
  children,
}: {
  head: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="min-w-full text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_tbody_tr]:border-t [&_tbody_tr]:border-slate-100">
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            {head.map((label, index) => (
              <th
                key={index}
                scope="col"
                className="whitespace-nowrap px-4 py-3 font-medium"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Pager({
  meta,
  onPage,
}: {
  meta?: { page: number; totalPages: number; total: number };
  onPage: (page: number) => void;
}) {
  if (!meta) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
      <span>Toplam {meta.total.toLocaleString("tr-TR")} kayıt</span>
      {meta.totalPages > 1 ? (
        <span className="flex items-center gap-2">
          <Button disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
            Önceki
          </Button>
          {meta.page} / {meta.totalPages}
          <Button
            disabled={meta.page >= meta.totalPages}
            onClick={() => onPage(meta.page + 1)}
          >
            Sonraki
          </Button>
        </span>
      ) : null}
    </div>
  );
}

export const useWarehouses = () =>
  useQuery({
    queryKey: ["stock", "warehouses"],
    queryFn: warehouseService.list,
  });

export function WarehouseSelect({
  label = "Depo",
  value,
  onChange,
  all,
  onlyActive,
  disabled,
}: {
  label?: string;
  value: string;
  onChange: (id: string) => void;
  /** Offers "all warehouses" as the empty choice. */
  all?: boolean;
  onlyActive?: boolean;
  disabled?: boolean;
}) {
  const { data } = useWarehouses();
  const options = (data ?? []).filter((w) => w.isActive || !onlyActive);
  // With a single warehouse there is nothing to choose.
  const only = !all && options.length === 1 ? options[0]!.id : null;
  useEffect(() => {
    if (only && value !== only) onChange(only);
  }, [only, value, onChange]);
  return (
    <label className="block text-sm text-slate-700">
      {label}
      <select
        className={clsx(fieldClass, "mt-1")}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{all ? "Tüm depolar" : "Seçin…"}</option>
        {options.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
            {w.isActive ? "" : " (pasif)"}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Text that settles before it is searched, so each key is not a request. */
export function SearchField({
  label = "Ürün ara",
  placeholder = "Ad, ürün kodu veya barkod",
  onSearch,
}: {
  label?: string;
  placeholder?: string;
  onSearch: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const latest = useRef(onSearch);
  useEffect(() => {
    latest.current = onSearch;
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <label className="block text-sm text-slate-700">
      {label}
      <input
        type="search"
        className={clsx(fieldClass, "mt-1")}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </label>
  );
}

/** Scanner friendly: a scanned code adds its product and clears the field. */
export function ProductPicker({
  warehouseId,
  onPick,
}: {
  warehouseId: string;
  onPick: (product: StockProduct) => void;
}) {
  return (
    <SearchPicker
      label="Ürün ekle"
      placeholder={
        warehouseId
          ? "Barkod okutun veya ad / kod yazıp Enter'a basın"
          : "Önce depo seçin"
      }
      emptyText="Ürün bulunamadı."
      disabled={!warehouseId}
      search={(q) => stockService.products(warehouseId, q)}
      info={(product) => `${product.availableQuantity} adet`}
      onPick={onPick}
    />
  );
}

type Found = {
  id: string;
  name: string;
  exact?: boolean;
  sku?: string;
  barcode?: string | null;
};
export function SearchPicker<T extends Found>({
  label,
  placeholder,
  emptyText,
  disabled = false,
  search: find,
  info,
  onPick,
}: {
  label: string;
  placeholder: string;
  emptyText: string;
  disabled?: boolean;
  search: (q: string) => Promise<T[]>;
  info: (item: T) => string;
  onPick: (item: T) => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<T[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pick = (item: T) => {
    onPick(item);
    setText("");
    setFound(null);
    input.current?.focus();
  };
  const search = useMutation({
    mutationFn: find,
    onSuccess: (items) => {
      if (items.length === 1 && items[0]!.exact) pick(items[0]!);
      else setFound(items);
    },
  });
  return (
    <div className="space-y-2">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && !search.isPending) search.mutate(text.trim());
        }}
      >
        <label className="block flex-1 text-sm text-slate-700">
          {label}
          <input
            ref={input}
            className={clsx(fieldClass, "mt-1")}
            placeholder={placeholder}
            disabled={disabled}
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={disabled || search.isPending}>
          {search.isPending ? "Aranıyor…" : "Ara"}
        </Button>
      </form>
      {search.error ? (
        <Notice tone="error">{errorText(search.error)}</Notice>
      ) : found?.length === 0 ? (
        <Notice tone="warning">{emptyText}</Notice>
      ) : found ? (
        <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 bg-white">
          {found.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => pick(item)}
              >
                <span>
                  {item.name}
                  <span className="block text-xs text-slate-500">
                    {[item.sku, item.barcode].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="whitespace-nowrap text-slate-600">
                  {info(item)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The native dialog keeps the focus inside and closes with Escape. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl p-5 text-slate-800 shadow-xl backdrop:bg-black/50"
    >
      <h2 id={titleId} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

/** Asks first, then runs; a refusal stays readable in the dialog. */
export function ConfirmDialog({
  title,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const run = useMutation({ mutationFn: onConfirm, onSuccess: onClose });
  return (
    <Dialog
      title={title}
      onClose={() => {
        if (!run.isPending) onClose();
      }}
    >
      <div className="space-y-3 text-sm">
        {children}
        {run.error ? (
          <Notice tone="error">{errorText(run.error)}</Notice>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button disabled={run.isPending} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            tone={danger ? "danger" : "primary"}
            disabled={run.isPending}
            onClick={() => run.mutate()}
          >
            {run.isPending ? "İşleniyor…" : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function StockBadge({
  available,
  minimum,
}: {
  available: number;
  minimum: number;
}) {
  if (available <= 0) return <Badge tone="bad">Stok yok</Badge>;
  if (available <= minimum) return <Badge tone="warn">Kritik</Badge>;
  return <Badge tone="good">Yeterli</Badge>;
}
