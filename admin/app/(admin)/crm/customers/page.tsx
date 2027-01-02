"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CustomerLink, StaffChoice, StageBadge } from "@/components/crm/crm-ui";
import { Choice, linkButton } from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  formatMoney,
  Pager,
  QueryState,
  SearchField,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { CUSTOMER_STAGE_LABEL } from "@/lib/enum-labels";
import { crmService } from "@/services/crm.service";

export default function CrmCustomersPage() {
  const { can } = usePermissions();
  const [filter, setFilter] = useState({
    q: "",
    stage: "",
    type: "",
    ownerId: "",
    tag: "",
    archived: "",
    page: 1,
  });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const list = useQuery({
    queryKey: ["crm", "customers", filter],
    queryFn: () => crmService.customers(filter),
  });
  const rows = list.data?.items ?? [];
  return (
    <StockPage
      title="Müşteriler"
      description="Telefonla aramak için numarayı istediğiniz biçimde yazın."
      permission="customer.read"
      actions={
        can("customer.update") ? (
          <Link href="/crm/customers/new" className={linkButton}>
            Yeni müşteri
          </Link>
        ) : null
      }
    >
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SearchField
          label="Müşteri ara"
          placeholder="Ad, telefon, e-posta veya müşteri no"
          onSearch={(q) => change({ q })}
        />
        <Choice
          label="Durum"
          value={filter.stage}
          all="Tümü"
          options={CUSTOMER_STAGE_LABEL}
          onChange={(stage) => change({ stage })}
        />
        <Choice
          label="Tür"
          value={filter.type}
          all="Tümü"
          options={{ INDIVIDUAL: "Bireysel", CORPORATE: "Kurumsal" }}
          onChange={(type) => change({ type })}
        />
        <StaffChoice
          all="Tümü"
          value={filter.ownerId}
          onChange={(ownerId) => change({ ownerId })}
        />
        <SearchField
          label="Etiket"
          placeholder="Etiketin tam adı"
          onSearch={(tag) => change({ tag })}
        />
        <Choice
          label="Kayıtlar"
          value={filter.archived}
          all="Kullanımdakiler"
          options={{ true: "Arşivdekiler" }}
          onChange={(archived) => change({ archived })}
        />
      </div>
      <QueryState query={list} empty={!rows.length} emptyText="Müşteri bulunamadı.">
        <Table
          head={["No", "Müşteri", "Telefon", "İl", "Sorumlu", "Durum", ...(can("customer.statement") ? ["Bakiye"] : [])]}
        >
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap">{row.code}</td>
              <td>
                <CustomerLink id={row.id} name={row.name} />{" "}
                {row.type === "CORPORATE" ? <Badge tone="info">Kurumsal</Badge> : null}
                {row.tags.length ? (
                  <span className="block text-xs text-slate-500">
                    {row.tags.join(", ")}
                  </span>
                ) : null}
              </td>
              <td className="whitespace-nowrap">{row.phone ?? "—"}</td>
              <td>{row.city ?? "—"}</td>
              <td>{row.owner ?? "—"}</td>
              <td>
                <StageBadge stage={row.stage} />
              </td>
              {can("customer.statement") ? (
                <td className="whitespace-nowrap tabular-nums">
                  {row.balance === null ? "—" : formatMoney(row.balance)}
                </td>
              ) : null}
            </tr>
          ))}
        </Table>
        <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
    </StockPage>
  );
}
