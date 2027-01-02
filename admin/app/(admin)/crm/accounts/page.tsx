"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CustomerLink } from "@/components/crm/crm-ui";
import { Choice, formatDay } from "@/components/purchasing/purchasing-ui";
import {
  formatMoney,
  Pager,
  QueryState,
  SearchField,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { crmService } from "@/services/crm.service";

export default function CustomerAccountsPage() {
  const [filter, setFilter] = useState({ q: "", state: "", page: 1 });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const list = useQuery({
    queryKey: ["crm", "accounts", filter],
    queryFn: () => crmService.accounts(filter),
  });
  const rows = list.data?.items ?? [];
  return (
    <StockPage
      title="Müşteri Cari Hesapları"
      description="Artı bakiye müşterinin borcudur, eksi bakiye müşterinin alacağıdır."
      permission="customer.statement"
    >
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <SearchField
          label="Müşteri ara"
          placeholder="Ad, telefon veya müşteri no"
          onSearch={(q) => change({ q })}
        />
        <Choice
          label="Hesaplar"
          value={filter.state}
          all="Tümü"
          options={{
            debtor: "Borçlu müşteriler",
            creditor: "Alacaklı müşteriler",
            overdue: "Gecikmiş borcu olanlar",
          }}
          onChange={(state) => change({ state })}
        />
      </div>
      <QueryState query={list} empty={!rows.length} emptyText="Cari hesap yok.">
        <Table
          head={["No", "Müşteri", "Telefon", "Bakiye", "Gecikmiş", "Sıradaki vade"]}
        >
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap">{row.code}</td>
              <td>
                <CustomerLink id={row.id} name={row.name} />
              </td>
              <td className="whitespace-nowrap">{row.phone ?? "—"}</td>
              <td className="whitespace-nowrap tabular-nums">
                {formatMoney(row.balance)}
              </td>
              <td className="whitespace-nowrap tabular-nums">
                {Number(row.overdue) ? formatMoney(row.overdue) : "—"}
              </td>
              <td className="whitespace-nowrap">{formatDay(row.nextDue)}</td>
            </tr>
          ))}
        </Table>
        <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
    </StockPage>
  );
}
