"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CustomerChooser, StaffChoice } from "@/components/crm/crm-ui";
import {
  Choice,
  DateRange,
  ExportButtons,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import { Button, QueryState, StockPage, Table } from "@/components/stock/stock-ui";
import {
  COLLECTION_METHOD_LABEL,
  CUSTOMER_STAGE_LABEL,
  DEBT_STATUS_LABEL,
  DEVICE_STATUS_LABEL,
  FOLLOW_UP_KIND_LABEL,
} from "@/lib/enum-labels";
import { reportCell } from "@/lib/print-report";
import { crmService } from "@/services/crm.service";

const REPORTS = {
  customers: "Müşteri listesi",
  sales: "Müşteri satış raporu",
  debts: "Müşteri borç raporu",
  credits: "Müşteri alacak raporu",
  overdue: "Gecikmiş ödeme raporu",
  collections: "Tahsilat raporu",
  "credit-sales": "Veresiye satış raporu",
  installments: "Taksit raporu",
  profit: "Müşteri kârlılık raporu",
  "top-customers": "En çok alışveriş yapan müşteriler",
  "new-customers": "Yeni müşteri raporu",
  "follow-ups": "Takip raporu",
  warranty: "Garanti raporu",
  service: "Teknik servis raporu",
};
/** What the status filter means in each report that has one. */
const STATUS: Record<string, [string, Record<string, string>]> = {
  customers: ["Durum", CUSTOMER_STAGE_LABEL],
  installments: [
    "Durum",
    Object.fromEntries(
      Object.entries(DEBT_STATUS_LABEL).filter(([key]) => key !== "CANCELLED"),
    ),
  ],
  collections: ["Yöntem", COLLECTION_METHOD_LABEL],
  "follow-ups": ["Tür", FOLLOW_UP_KIND_LABEL],
  warranty: ["Cihaz durumu", DEVICE_STATUS_LABEL],
};
const PAGE = 50;

export default function CustomerReportsPage() {
  const [kind, setKind] = useState("customers");
  const [filter, setFilter] = useState({
    from: "",
    to: "",
    staffId: "",
    status: "",
  });
  const [customer, setCustomer] = useState<Chosen>(null);
  const [shown, setShown] = useState(PAGE);
  const change = (next: Partial<typeof filter>) => {
    setShown(PAGE);
    setFilter((old) => ({ ...old, ...next }));
  };
  const params = { ...filter, customerId: customer?.id };
  const report = useQuery({
    queryKey: ["crm", "report", kind, params],
    queryFn: () => crmService.report(kind, params),
  });
  const data = report.data;
  const status = STATUS[kind];
  return (
    <StockPage
      title="Müşteri Raporları"
      permission="customer.report"
      actions={
        <ExportButtons
          kind={kind}
          params={params}
          service={crmService}
          permission="customer.report"
        />
      }
    >
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Choice
          label="Rapor"
          value={kind}
          options={REPORTS}
          onChange={(next) => {
            setKind(next);
            change({ status: "" });
          }}
        />
        <DateRange from={filter.from} to={filter.to} onChange={change} />
        <StaffChoice
          label="Personel"
          all="Tümü"
          value={filter.staffId}
          onChange={(staffId) => change({ staffId })}
        />
        {status ? (
          <Choice
            label={status[0]}
            value={filter.status}
            all="Tümü"
            options={status[1]}
            onChange={(next) => change({ status: next })}
          />
        ) : null}
      </div>
      <CustomerChooser value={customer} onChange={setCustomer} />
      <QueryState
        query={report}
        empty={!data?.rows.length}
        emptyText="Bu seçimde kayıt yok."
      >
        {data ? (
          <>
            <Table head={data.columns.map((column) => column.label)}>
              {data.rows.slice(0, shown).map((row, index) => (
                <tr key={index}>
                  {row.map((cell, i) => (
                    <td
                      key={i}
                      className={
                        data.columns[i]!.kind === "text"
                          ? ""
                          : "whitespace-nowrap tabular-nums"
                      }
                    >
                      {reportCell(cell, data.columns[i]!.kind)}
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
            <div className="flex items-center justify-between text-sm text-slate-600">
              <span>{data.rows.length.toLocaleString("tr-TR")} satır</span>
              {shown < data.rows.length ? (
                <Button onClick={() => setShown((old) => old + 200)}>
                  Daha fazla göster
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </QueryState>
    </StockPage>
  );
}
