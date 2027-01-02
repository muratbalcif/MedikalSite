"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  PaymentDialog,
  ReasonDialog,
} from "@/components/purchasing/purchasing-dialogs";
import {
  Choice,
  DateRange,
  ExportButtons,
  formatDay,
  InvoiceLink,
} from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  Button,
  formatMoney,
  Pager,
  QueryState,
  SearchField,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { SUPPLIER_PAYMENT_LABEL } from "@/lib/enum-labels";
import {
  supplierService,
  type SupplierPayment,
} from "@/services/purchasing.service";

const SORTS: [string, string][] = [
  ["paymentDate:desc", "Tarih, yeni önce"],
  ["paymentDate:asc", "Tarih, eski önce"],
  ["amount:desc", "Tutar, yüksek önce"],
];

/** All payments, or those of one supplier. */
export function PaymentList({
  supplier,
}: {
  supplier?: { id: string; name: string };
}) {
  const { can } = usePermissions();
  const [filter, setFilter] = useState({
    page: 1,
    q: "",
    method: "",
    from: "",
    to: "",
    sort: SORTS[0]![0],
  });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const [paying, setPaying] = useState(false);
  const [undo, setUndo] = useState<SupplierPayment | null>(null);
  const [sort, order] = filter.sort.split(":");
  const supplierId = supplier?.id;
  const list = useQuery({
    queryKey: ["purchasing", "payments", supplierId, filter],
    queryFn: () => supplierService.payments({ ...filter, supplierId, sort, order }),
  });
  const exported = { ...filter, page: undefined, sort: undefined };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <ExportButtons kind="payments" params={{ ...exported, supplierId }} />
        {can("supplier.payment") ? (
          <Button tone="primary" onClick={() => setPaying(true)}>
            Ödeme kaydet
          </Button>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SearchField
          label="Ara"
          placeholder="Tedarikçi, fatura, açıklama"
          onSearch={(q) => change({ q })}
        />
        <Choice
          label="Yöntem"
          value={filter.method}
          all="Tümü"
          options={SUPPLIER_PAYMENT_LABEL}
          onChange={(method) => change({ method })}
        />
        <DateRange from={filter.from} to={filter.to} onChange={change} />
        <Choice
          label="Sıralama"
          value={filter.sort}
          options={SORTS}
          onChange={(value) => change({ sort: value })}
        />
      </div>
      <QueryState
        query={list}
        empty={!list.data?.items.length}
        emptyText="Ödeme bulunamadı."
      >
        <Table
          head={["Ödeme no", "Tarih", "Tedarikçi", "Fatura", "Yöntem", "Tutar", "Açıklama", ""]}
        >
          {(list.data?.items ?? []).map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap">{row.code}</td>
              <td className="whitespace-nowrap">{formatDay(row.paymentDate)}</td>
              <td>{row.supplier.name}</td>
              <td>{row.invoice ? <InvoiceLink row={row.invoice} /> : "Cari hesaba"}</td>
              <td>{SUPPLIER_PAYMENT_LABEL[row.method]}</td>
              <td className="whitespace-nowrap tabular-nums">
                {formatMoney(row.amount)}
              </td>
              <td>{row.reverseReason ?? row.description ?? "—"}</td>
              <td className="whitespace-nowrap">
                {row.reversedAt ? (
                  <Badge tone="muted">Geri alındı</Badge>
                ) : can("supplier.payment") ? (
                  <button
                    type="button"
                    className="min-h-11 text-red-700 underline"
                    onClick={() => setUndo(row)}
                  >
                    Geri al
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
      {paying ? (
        <PaymentDialog supplier={supplier} onClose={() => setPaying(false)} />
      ) : null}
      {undo ? (
        <ReasonDialog
          title={`${undo.code} geri alınsın mı?`}
          submitLabel="Ödemeyi geri al"
          onSubmit={(reason) => supplierService.reversePayment(undo.id, reason)}
          onClose={() => setUndo(null)}
        >
          <p>
            {formatMoney(undo.amount)} yeniden borç olur. Kayıt silinmez, ters
            kayıt eklenir.
          </p>
        </ReasonDialog>
      ) : null}
    </div>
  );
}
