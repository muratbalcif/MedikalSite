"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { PurchaseTable } from "@/components/purchasing/purchase-list";
import {
  formatDay,
  InvoiceLink,
  linkButton,
  textLink,
} from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  formatMoney,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { StatCard } from "@/components/ui/stat-card";
import { usePermissions } from "@/hooks/use-permissions";
import { purchasingService } from "@/services/purchasing.service";

const Empty = ({ children }: { children: string }) => (
  <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
    {children}
  </p>
);

export default function PurchasingOverviewPage() {
  const { can } = usePermissions();
  const overview = useQuery({
    queryKey: ["purchasing", "overview"],
    queryFn: purchasingService.overview,
  });
  const data = overview.data;
  return (
    <StockPage
      title="Satın Alma Genel Bakış"
      permission="purchasing.read"
      actions={
        can("purchasing.write") ? (
          <Link href="/purchasing/invoices/new" className={linkButton}>
            Yeni alış faturası
          </Link>
        ) : null
      }
    >
      <QueryState query={overview} empty={!data}>
        {data ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <StatCard
                label="Toplam alış"
                value={formatMoney(data.totalPurchases)}
                hint={`İade edilen ${formatMoney(data.totalReturns)}`}
              />
              <StatCard label="Bu ayki alış" value={formatMoney(data.monthPurchases)} />
              <StatCard
                label="Açık tedarikçi borcu"
                value={formatMoney(data.openDebt)}
              />
              <StatCard label="Ödenen tutar" value={formatMoney(data.paid)} />
              <StatCard label="Onay bekleyen fatura" value={data.pendingInvoices} />
            </div>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <section className="space-y-2">
                <h2 className="text-lg font-semibold">
                  Yaklaşan ödemeler (30 gün)
                </h2>
                {data.upcomingPayments.length ? (
                  <Table head={["Vade", "Tedarikçi", "Fatura", "Kalan"]}>
                    {data.upcomingPayments.map((row) => (
                      <tr key={row.id}>
                        <td className="whitespace-nowrap">
                          {formatDay(row.dueDate)}{" "}
                          {row.overdue ? <Badge tone="bad">Gecikti</Badge> : null}
                        </td>
                        <td>{row.supplierName}</td>
                        <td>
                          <InvoiceLink row={row} />
                        </td>
                        <td className="whitespace-nowrap tabular-nums">
                          {formatMoney(row.remaining)}
                        </td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <Empty>Vadesi yaklaşan ödeme yok.</Empty>
                )}
              </section>
              <section className="space-y-2">
                <h2 className="text-lg font-semibold">
                  En çok alış yapılan tedarikçiler
                </h2>
                {data.topSuppliers.length ? (
                  <Table head={["Tedarikçi", "Net alış"]}>
                    {data.topSuppliers.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {can("supplier.read") ? (
                            <Link
                              href={`/purchasing/suppliers/${row.id}`}
                              className={textLink}
                            >
                              {row.name}
                            </Link>
                          ) : (
                            row.name
                          )}
                        </td>
                        <td className="whitespace-nowrap tabular-nums">
                          {formatMoney(row.total)}
                        </td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <Empty>Henüz onaylı alış yok.</Empty>
                )}
              </section>
            </div>
            <section className="space-y-2">
              <h2 className="text-lg font-semibold">Son alış faturaları</h2>
              {data.latestInvoices.length ? (
                <PurchaseTable rows={data.latestInvoices} />
              ) : (
                <Empty>Henüz alış faturası yok.</Empty>
              )}
            </section>
          </div>
        ) : null}
      </QueryState>
    </StockPage>
  );
}
