"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ReasonDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  DateRange,
  ExportButtons,
  formatDay,
} from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  formatMoney,
  QueryState,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { CUSTOMER_MOVE_LABEL } from "@/lib/enum-labels";
import { crmService } from "@/services/crm.service";

export function CustomerStatement({ customerId }: { customerId: string }) {
  const { can } = usePermissions();
  const [range, setRange] = useState({ from: "", to: "" });
  const [undo, setUndo] = useState<string | null>(null);
  const statement = useQuery({
    queryKey: ["crm", "statement", customerId, range],
    queryFn: () => crmService.statement(customerId, range),
  });
  const data = statement.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <DateRange
          {...range}
          onChange={(next) => setRange((old) => ({ ...old, ...next }))}
        />
        <ExportButtons
          kind="statement"
          params={{ customerId, ...range }}
          service={crmService}
          permission="customer.report"
        />
      </div>
      <QueryState query={statement} empty={!data}>
        {data ? (
          <Table
            head={["Tarih", "İşlem türü", "Belge no", "Açıklama", "Borç", "Alacak", "Kalan bakiye", ""]}
          >
            <tr className="bg-slate-50 font-medium">
              <td colSpan={6}>Devreden bakiye</td>
              <td className="tabular-nums">{formatMoney(data.opening)}</td>
              <td />
            </tr>
            {data.rows.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap">{formatDay(row.date)}</td>
                <td className="whitespace-nowrap">
                  {CUSTOMER_MOVE_LABEL[row.kind] ?? row.kind}{" "}
                  {row.isReversed ? <Badge tone="muted">Geri alındı</Badge> : null}
                </td>
                <td className="whitespace-nowrap">{row.number ?? "—"}</td>
                <td>{row.description}</td>
                <td className="tabular-nums">
                  {Number(row.debit) ? formatMoney(row.debit) : ""}
                </td>
                <td className="tabular-nums">
                  {Number(row.credit) ? formatMoney(row.credit) : ""}
                </td>
                <td className="tabular-nums">{formatMoney(row.balance)}</td>
                <td>
                  {row.kind.endsWith("ADJUSTMENT") &&
                  !row.isReversed &&
                  can("accounting.create") ? (
                    <button
                      type="button"
                      className="min-h-11 text-red-700 underline"
                      onClick={() => setUndo(row.reference)}
                    >
                      Geri al
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-semibold">
              <td colSpan={4}>Toplam</td>
              <td className="tabular-nums">{formatMoney(data.debit)}</td>
              <td className="tabular-nums">{formatMoney(data.credit)}</td>
              <td className="tabular-nums">{formatMoney(data.closing)}</td>
              <td />
            </tr>
          </Table>
        ) : null}
      </QueryState>
      <p className="text-sm text-slate-600">
        Artı bakiye müşterinin borcudur, eksi bakiye müşterinin alacağıdır.
        Hareketler silinmez; hata ters kayıtla düzeltilir.
      </p>
      {undo ? (
        <ReasonDialog
          title="Düzeltme geri alınsın mı?"
          submitLabel="Ters kayıt oluştur"
          onSubmit={(reason) => crmService.reverseEntry(customerId, undo, reason)}
          onClose={() => setUndo(null)}
        />
      ) : null}
    </div>
  );
}
