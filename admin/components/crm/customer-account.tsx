"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AdjustDialog,
  CollectDialog,
  CreditDialog,
  debtName,
  PlanDialog,
} from "@/components/crm/account-dialogs";
import { PaymentList } from "@/components/crm/crm-lists";
import { PartBadge } from "@/components/crm/crm-ui";
import { CustomerStatement } from "@/components/crm/customer-statement";
import { formatDay, useRefresh } from "@/components/purchasing/purchasing-ui";
import {
  Button,
  ConfirmDialog,
  formatMoney,
  QueryState,
  Table,
} from "@/components/stock/stock-ui";
import { StatCard } from "@/components/ui/stat-card";
import { usePermissions } from "@/hooks/use-permissions";
import { crmService, type Debt } from "@/services/crm.service";

export function CustomerAccount({
  customer,
}: {
  customer: { id: string; name: string };
}) {
  const { can } = usePermissions();
  const refresh = useRefresh();
  const [dialog, setDialog] = useState<"collect" | "adjust" | "credit" | null>(
    null,
  );
  const [planned, setPlanned] = useState<Debt | null>(null);
  const [cancelled, setCancelled] = useState<string | null>(null);
  const account = useQuery({
    queryKey: ["crm", "account", customer.id],
    queryFn: () => crmService.account(customer.id),
  });
  const plans = useQuery({
    queryKey: ["crm", "installments", customer.id],
    queryFn: () => crmService.installments(customer.id),
  });
  const data = account.data;
  const close = () => setDialog(null);
  // A plan can be dropped while it still has something to pay.
  const running = [
    ...new Set(
      (plans.data ?? [])
        .filter((row) => !["PAID", "CANCELLED"].includes(row.status))
        .map((row) => row.debtId),
    ),
  ];
  return (
    <QueryState query={account} empty={!data}>
      {data ? (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {can("customer.payment") ? (
              <Button tone="primary" onClick={() => setDialog("collect")}>
                Tahsilat al
              </Button>
            ) : null}
            {can("accounting.create") ? (
              <Button onClick={() => setDialog("adjust")}>Cari düzeltme</Button>
            ) : null}
            {can("customer.credit") ? (
              <Button onClick={() => setDialog("credit")}>
                Veresiye ayarları
              </Button>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Bakiye"
              value={formatMoney(data.balance)}
              hint={
                Number(data.balance) < 0 ? "Müşterinin alacağı" : "Müşterinin borcu"
              }
            />
            <StatCard label="Gecikmiş borç" value={formatMoney(data.overdue)} />
            <StatCard label="Toplam satış" value={formatMoney(data.totalSales)} />
            <StatCard
              label="Toplam tahsilat"
              value={formatMoney(data.totalCollected)}
            />
            <StatCard label="Toplam borç" value={formatMoney(data.totalDebit)} />
            <StatCard label="Toplam alacak" value={formatMoney(data.totalCredit)} />
            <StatCard
              label="Veresiye"
              value={data.allowCredit ? "Açık" : "Kapalı"}
              hint={
                data.paymentTermDays ? `Vade ${data.paymentTermDays} gün` : "Vadesiz"
              }
            />
            <StatCard
              label="Kalan veresiye limiti"
              value={
                !data.allowCredit
                  ? "Kapalı"
                  : data.creditLeft === null
                    ? "Limitsiz"
                    : formatMoney(data.creditLeft)
              }
              hint={
                data.creditLimit ? `Limit ${formatMoney(data.creditLimit)}` : undefined
              }
            />
          </div>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Açık borçlar</h2>
            {data.debts.length ? (
              <Table
                head={["Belge", "Tarih", "Vade", "Tutar", "Kalan", "Durum", ""]}
              >
                {data.debts.map((row, index) => (
                  <tr key={index}>
                    <td>{debtName(row)}</td>
                    <td className="whitespace-nowrap">{formatDay(row.date)}</td>
                    <td className="whitespace-nowrap">{formatDay(row.dueDate)}</td>
                    <td className="tabular-nums">{formatMoney(row.amount)}</td>
                    <td className="tabular-nums">{formatMoney(row.open)}</td>
                    <td>
                      <PartBadge status={row.status} />
                    </td>
                    <td>
                      {can("customer.credit") &&
                      row.canCollect &&
                      !row.installmentId ? (
                        <Button onClick={() => setPlanned(row)}>
                          Taksitlendir
                        </Button>
                      ) : row.source === "ORDER" ? (
                        <span className="text-xs text-slate-600">
                          Sipariş ekranından tahsil edilir
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="text-sm text-slate-600">Açık borç yok.</p>
            )}
          </section>

          {plans.data?.length ? (
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Taksit planları</h2>
                {can("customer.credit")
                  ? running.map((debtId) => (
                      <Button key={debtId} onClick={() => setCancelled(debtId)}>
                        {plans.data.find((row) => row.debtId === debtId)!.label}{" "}
                        planını iptal et
                      </Button>
                    ))
                  : null}
              </div>
              <Table head={["Taksit", "Vade", "Tutar", "Kalan", "Durum"]}>
                {plans.data.map((row) => (
                  <tr key={row.installmentId}>
                    <td>{debtName(row)}</td>
                    <td className="whitespace-nowrap">{formatDay(row.dueDate)}</td>
                    <td className="tabular-nums">{formatMoney(row.amount)}</td>
                    <td className="tabular-nums">{formatMoney(row.open)}</td>
                    <td>
                      <PartBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </Table>
            </section>
          ) : null}

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Cari ekstre</h2>
            <CustomerStatement customerId={customer.id} />
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Tahsilatlar</h2>
            <PaymentList customerId={customer.id} />
          </section>

          {dialog === "collect" ? (
            <CollectDialog customer={customer} onClose={close} />
          ) : dialog === "adjust" ? (
            <AdjustDialog customer={customer} onClose={close} />
          ) : dialog === "credit" ? (
            <CreditDialog customerId={customer.id} account={data} onClose={close} />
          ) : null}
          {planned ? (
            <PlanDialog
              customerId={customer.id}
              debt={planned}
              onClose={() => setPlanned(null)}
            />
          ) : null}
          {cancelled ? (
            <ConfirmDialog
              title="Taksit planı iptal edilsin mi?"
              confirmLabel="Planı iptal et"
              danger
              onConfirm={async () => {
                await crmService.cancelPlan(customer.id, cancelled);
                await refresh();
              }}
              onClose={() => setCancelled(null)}
            >
              <p>
                Borç silinmez; kalan tutar tek parça borç olarak kalır. Alınan
                tahsilatlar değişmez.
              </p>
            </ConfirmDialog>
          ) : null}
        </div>
      ) : null}
    </QueryState>
  );
}
