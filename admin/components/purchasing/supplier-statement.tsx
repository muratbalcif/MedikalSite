"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ReasonDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  DateRange,
  ExportButtons,
  formatDay,
  InvoiceLink,
} from "@/components/purchasing/purchasing-ui";
import { Badge, formatMoney, QueryState, Table } from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { SUPPLIER_MOVE_LABEL } from "@/lib/enum-labels";
import { supplierService } from "@/services/purchasing.service";

export function SupplierStatement({ supplierId }: { supplierId: string }) {
  const { can } = usePermissions();
  const [range, setRange] = useState({ from: "", to: "" });
  const [undo, setUndo] = useState<string | null>(null);
  const statement = useQuery({
    queryKey: ["purchasing", "statement", supplierId, range],
    queryFn: () => supplierService.statement(supplierId, range),
  });
  const data = statement.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <DateRange
          {...range}
          onChange={(next) => setRange((old) => ({ ...old, ...next }))}
        />
        <ExportButtons kind="statement" params={{ supplierId, ...range }} />
      </div>
      <QueryState query={statement} empty={!data}>
        {data ? (
          <Table head={["Tarih", "İşlem", "Açıklama", "Borç", "Alacak", "Bakiye", ""]}>
            <tr className="bg-slate-50 font-medium">
              <td colSpan={5}>Devreden bakiye</td>
              <td className="tabular-nums">{formatMoney(data.opening)}</td>
              <td />
            </tr>
            {data.rows.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap">{formatDay(row.date)}</td>
                <td className="whitespace-nowrap">
                  {SUPPLIER_MOVE_LABEL[row.type] ?? row.type}{" "}
                  {row.isReversal ? <Badge tone="info">Ters kayıt</Badge> : null}
                  {row.isReversed ? <Badge tone="muted">Geri alındı</Badge> : null}
                </td>
                <td>
                  {row.documentId && row.type !== "PAYMENT" ? (
                    <InvoiceLink row={{ id: row.documentId, code: row.description }} />
                  ) : (
                    row.description
                  )}
                </td>
                <td className="tabular-nums">
                  {Number(row.debit) ? formatMoney(row.debit) : ""}
                </td>
                <td className="tabular-nums">
                  {Number(row.credit) ? formatMoney(row.credit) : ""}
                </td>
                <td className="tabular-nums">{formatMoney(row.balance)}</td>
                <td>
                  {row.type.endsWith("ADJUSTMENT") &&
                  !row.isReversal &&
                  !row.isReversed &&
                  can("supplier.payment") ? (
                    <button
                      type="button"
                      className="min-h-11 text-red-700 underline"
                      onClick={() => setUndo(row.id)}
                    >
                      Geri al
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-semibold">
              <td colSpan={3}>Toplam</td>
              <td className="tabular-nums">{formatMoney(data.debit)}</td>
              <td className="tabular-nums">{formatMoney(data.credit)}</td>
              <td className="tabular-nums">{formatMoney(data.closing)}</td>
              <td />
            </tr>
          </Table>
        ) : null}
      </QueryState>
      <p className="text-sm text-slate-600">
        Alacak borcumuzu artırır, borç azaltır. Artı bakiye tedarikçiye olan
        borcumuzdur. Hareketler silinmez; hata ters kayıtla düzeltilir.
      </p>
      {undo ? (
        <ReasonDialog
          title="Düzeltme geri alınsın mı?"
          submitLabel="Ters kayıt oluştur"
          onSubmit={(reason) => supplierService.reverseAdjustment(undo, reason)}
          onClose={() => setUndo(null)}
        />
      ) : null}
    </div>
  );
}
