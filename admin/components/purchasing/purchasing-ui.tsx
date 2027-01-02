"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  Badge,
  Button,
  errorText,
  fieldClass,
  Notice,
  SearchPicker,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { PURCHASE_STATUS_LABEL } from "@/lib/enum-labels";
import { printReport } from "@/lib/print-report";
import {
  purchasingService,
  supplierService,
  type Params,
  type PurchaseStatus,
} from "@/services/purchasing.service";

export const linkButton =
  "inline-flex min-h-11 items-center rounded-md bg-[#16324f] px-4 text-sm font-medium text-white hover:bg-[#1b6b8f]";
export const textLink = "font-medium text-[#1b6b8f] underline";
export const formatDay = (day: string | null) =>
  day ? day.split("-").reverse().join(".") : "—";
/** The calendar day of this computer, as date fields write it. */
export const today = () => new Date().toLocaleDateString("en-CA");

/** One change shows on many screens, so all of them are read again. */
export function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["purchasing"] }),
      client.invalidateQueries({ queryKey: ["stock"] }),
      client.invalidateQueries({ queryKey: ["crm"] }),
    ]);
}

export function PurchaseBadge({ status }: { status: PurchaseStatus }) {
  const tone = { DRAFT: "warn", APPROVED: "good", CANCELLED: "muted" } as const;
  return <Badge tone={tone[status]}>{PURCHASE_STATUS_LABEL[status]}</Badge>;
}

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={clsx("block text-sm text-slate-700", className)}>
      {label}
      {children}
    </label>
  );
}
export const inputClass = `${fieldClass} mt-1`;

export function Choice({
  label,
  value,
  options,
  all,
  onChange,
}: {
  label: string;
  value: string;
  options: Record<string, string> | string[][];
  /** Text of the empty choice. */
  all?: string;
  onChange: (value: string) => void;
}) {
  const entries = Array.isArray(options) ? options : Object.entries(options);
  return (
    <Field label={label}>
      <select
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {all !== undefined ? <option value="">{all}</option> : null}
        {entries.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (range: { from?: string; to?: string }) => void;
}) {
  return (
    <>
      <Field label="Başlangıç">
        <input
          type="date"
          className={inputClass}
          value={from}
          max={to || undefined}
          onChange={(e) => onChange({ from: e.target.value })}
        />
      </Field>
      <Field label="Bitiş">
        <input
          type="date"
          className={inputClass}
          value={to}
          min={from || undefined}
          onChange={(e) => onChange({ to: e.target.value })}
        />
      </Field>
    </>
  );
}

/** The stock list of warehouses needs a stock permission; this one does not. */
export function PurchaseWarehouse({
  value,
  onChange,
  all,
}: {
  value: string;
  onChange: (id: string) => void;
  all?: boolean;
}) {
  const { data } = useQuery({
    queryKey: ["purchasing", "warehouses"],
    queryFn: purchasingService.warehouses,
  });
  const options = (data ?? []).filter(
    (row) => all || row.isActive || row.id === value,
  );
  const only = !all && options.length === 1 ? options[0]!.id : null;
  useEffect(() => {
    if (only && !value) onChange(only);
  }, [only, value, onChange]);
  return (
    <Choice
      label="Depo"
      value={value}
      all={all ? "Tüm depolar" : "Seçin…"}
      options={options.map((row) => [row.id, row.name])}
      onChange={onChange}
    />
  );
}

export type Chosen = { id: string; name: string } | null;
export function SupplierChooser({
  value,
  onChange,
  onlyActive,
}: {
  value: Chosen;
  onChange: (supplier: Chosen) => void;
  onlyActive?: boolean;
}) {
  if (value) {
    return (
      <div className="text-sm text-slate-700">
        Tedarikçi
        <div className="mt-1 flex items-center gap-2">
          <span className={clsx(fieldClass, "flex items-center font-medium")}>
            {value.name}
          </span>
          <Button onClick={() => onChange(null)}>Değiştir</Button>
        </div>
      </div>
    );
  }
  return (
    <SearchPicker
      label="Tedarikçi"
      placeholder="Ad, kod veya vergi no yazıp Enter'a basın"
      emptyText="Tedarikçi bulunamadı."
      search={async (q) =>
        (
          await supplierService.list({
            q,
            state: onlyActive ? "active" : undefined,
          })
        ).items.map(({ id, name, code }) => ({ id, name, sku: code }))
      }
      info={() => ""}
      onPick={({ id, name }) => onChange({ id, name })}
    />
  );
}

/** Excel file, and the print dialog for paper or PDF, with the same filters. */
export function ExportButtons({
  kind,
  params,
  service = purchasingService,
  permission = "supplier.report",
}: {
  kind: string;
  params: Params;
  service?: Pick<typeof purchasingService, "report" | "excel">;
  permission?: string;
}) {
  const { can } = usePermissions();
  const run = useMutation({
    mutationFn: async (target: "excel" | "print") => {
      if (target === "excel") return service.excel(kind, params);
      const report = await service.report(kind, params);
      const { from, to } = params as Record<string, string | undefined>;
      const range =
        from || to
          ? `${from ? formatDay(from) : "Baştan"} – ${to ? formatDay(to) : "bugüne"}`
          : "Tüm tarihler";
      printReport(
        report,
        `${range} · ${report.rows.length} satır · Hazırlanma: ${new Date().toLocaleString("tr-TR")}`,
      );
    },
  });
  if (!can(permission)) return null;
  return (
    <>
      <Button disabled={run.isPending} onClick={() => run.mutate("excel")}>
        Excel indir
      </Button>
      <Button disabled={run.isPending} onClick={() => run.mutate("print")}>
        PDF / Yazdır
      </Button>
      {run.error ? (
        <div className="basis-full">
          <Notice tone="error">{errorText(run.error)}</Notice>
        </div>
      ) : null}
    </>
  );
}

export function InvoiceLink({
  row,
}: {
  row: { id: string; code: string; invoiceNumber?: string | null };
}) {
  const { can } = usePermissions();
  const text = row.invoiceNumber || row.code;
  return can("purchasing.read") ? (
    <Link href={`/purchasing/invoices/${row.id}`} className={textLink}>
      {text}
    </Link>
  ) : (
    <>{text}</>
  );
}
