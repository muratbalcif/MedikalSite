"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Choice,
  Field,
  inputClass,
  textLink,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import { Badge, Button } from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { CUSTOMER_STAGE_LABEL, DEBT_STATUS_LABEL } from "@/lib/enum-labels";
import {
  crmService,
  type CustomerStage,
  type PartStatus,
} from "@/services/crm.service";

/** "1250.50" as an amount field shows it. */
export const amountText = (value: string) => value.replace(".", ",");

const STAGE_TONE = {
  NEW: "info",
  ACTIVE: "good",
  FOLLOW_UP: "warn",
  PASSIVE: "muted",
} as const;
export const StageBadge = ({ stage }: { stage: CustomerStage }) => (
  <Badge tone={STAGE_TONE[stage]}>{CUSTOMER_STAGE_LABEL[stage]}</Badge>
);

const PART_TONE = {
  PENDING: "info",
  PARTIAL: "warn",
  PAID: "good",
  OVERDUE: "bad",
  CANCELLED: "muted",
} as const;
export const PartBadge = ({ status }: { status: PartStatus }) => (
  <Badge tone={PART_TONE[status]}>{DEBT_STATUS_LABEL[status]}</Badge>
);

export function CustomerLink({ id, name }: { id: string; name: string }) {
  const { can } = usePermissions();
  return can("customer.read") ? (
    <Link href={`/crm/customers/${id}`} className={textLink}>
      {name || "Adsız müşteri"}
    </Link>
  ) : (
    <>{name}</>
  );
}

export function StaffChoice({
  label = "Sorumlu",
  all = "Seçilmedi",
  value,
  onChange,
}: {
  label?: string;
  all?: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const { data } = useQuery({
    queryKey: ["crm", "staff"],
    queryFn: crmService.staff,
  });
  return (
    <Choice
      label={label}
      value={value}
      all={all}
      options={(data ?? []).map((row) => [row.id, row.name])}
      onChange={onChange}
    />
  );
}

/** Also fits inside a form, where a second search form cannot stand. */
export function CustomerChooser({
  value,
  onChange,
}: {
  value: Chosen;
  onChange: (customer: Chosen) => void;
}) {
  const [q, setQ] = useState("");
  const list = useQuery({
    queryKey: ["crm", "choose", q],
    queryFn: () => crmService.customers({ q, limit: 50 }),
    enabled: !value,
  });
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium">{value.name}</span>
        <Button onClick={() => onChange(null)}>Değiştir</Button>
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Müşteri ara">
        <input
          className={inputClass}
          type="search"
          placeholder="Ad, telefon veya müşteri no"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </Field>
      <Choice
        label="Müşteri"
        value=""
        all={list.isLoading ? "Yükleniyor…" : "Seçin…"}
        options={(list.data?.items ?? []).map((row) => [
          row.id,
          `${row.name} (${row.code})${row.phone ? ` · ${row.phone}` : ""}`,
        ])}
        onChange={(id) => {
          const row = list.data?.items.find((entry) => entry.id === id);
          if (row) onChange({ id: row.id, name: row.name });
        }}
      />
    </div>
  );
}
