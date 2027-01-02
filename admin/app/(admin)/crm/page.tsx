"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { debtName } from "@/components/crm/account-dialogs";
import { FollowUpTable } from "@/components/crm/crm-lists";
import { CustomerLink, PartBadge } from "@/components/crm/crm-ui";
import { formatDay, linkButton, textLink } from "@/components/purchasing/purchasing-ui";
import {
  formatDate,
  formatMoney,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { StatCard } from "@/components/ui/stat-card";
import { usePermissions } from "@/hooks/use-permissions";
import { CUSTOMER_EVENT_LABEL } from "@/lib/enum-labels";
import { crmService } from "@/services/crm.service";

function Section({
  title,
  href,
  empty,
  children,
}: {
  title: string;
  href?: string;
  /** Shown in place of the table when there is nothing in it. */
  empty: string | false;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {href ? (
          <Link href={href} className={`${textLink} text-sm`}>
            Tümü
          </Link>
        ) : null}
      </div>
      {empty ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
          {empty}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

export default function CrmOverviewPage() {
  const { can } = usePermissions();
  const overview = useQuery({
    queryKey: ["crm", "overview"],
    queryFn: crmService.overview,
  });
  const data = overview.data;
  const { finance, followUps, warranty } = data ?? {};
  return (
    <StockPage
      title="CRM Genel Bakış"
      permission="customer.read"
      actions={
        can("customer.update") ? (
          <Link href="/crm/customers/new" className={linkButton}>
            Yeni müşteri
          </Link>
        ) : null
      }
    >
      <QueryState query={overview} empty={!data}>
        {data ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Toplam müşteri" value={data.customers.total} />
              <StatCard label="Aktif müşteri" value={data.customers.active} />
              <StatCard
                label="Yeni müşteri"
                value={data.customers.recent}
                hint="Son 30 gün"
              />
              {finance ? (
                <>
                  <StatCard
                    label="Toplam alacak"
                    value={formatMoney(finance.receivable)}
                    hint={`Müşterilere borcumuz ${formatMoney(finance.payable)}`}
                  />
                  <StatCard
                    label="Gecikmiş borç"
                    value={formatMoney(finance.overdue)}
                    hint={`${finance.overdueCustomers} müşteri`}
                  />
                  <StatCard
                    label="Bugünkü tahsilat"
                    value={formatMoney(finance.collectedToday)}
                    hint="Kasadaki peşin satışlar hariç"
                  />
                  <StatCard
                    label="Bu ayki tahsilat"
                    value={formatMoney(finance.collectedMonth)}
                    hint="Kasadaki peşin satışlar hariç"
                  />
                </>
              ) : null}
              {followUps ? (
                <>
                  <StatCard
                    label="Takip bekleyen"
                    value={followUps.open}
                    hint={`${followUps.overdue} geciken, ${followUps.today} bugün`}
                  />
                  <StatCard
                    label="Yaklaşan randevu"
                    value={followUps.appointments}
                  />
                </>
              ) : null}
              {warranty ? (
                <StatCard
                  label="Garantisi yaklaşan cihaz"
                  value={warranty.count}
                />
              ) : null}
            </div>

            {followUps ? (
              <>
                <Section
                  title="Geciken takipler"
                  href="/crm/follow-ups"
                  empty={!followUps.overdueItems.length && "Geciken takip yok."}
                >
                  <FollowUpTable rows={followUps.overdueItems} />
                </Section>
                <Section
                  title="Bugünkü takipler"
                  empty={!followUps.todayItems.length && "Bugün takip yok."}
                >
                  <FollowUpTable rows={followUps.todayItems} />
                </Section>
                {can("customer.appointment") ? (
                  <Section
                    title="Yaklaşan randevular"
                    href="/crm/appointments"
                    empty={
                      !followUps.appointmentItems.length && "Yaklaşan randevu yok."
                    }
                  >
                    <FollowUpTable rows={followUps.appointmentItems} />
                  </Section>
                ) : null}
              </>
            ) : null}

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              {finance ? (
                <Section
                  title="Yaklaşan vadeler"
                  href="/crm/installments"
                  empty={!finance.upcoming.length && "Yaklaşan vade yok."}
                >
                  <Table head={["Vade", "Müşteri", "Belge", "Kalan", "Durum"]}>
                    {finance.upcoming.map((row, index) => (
                      <tr key={index}>
                        <td className="whitespace-nowrap">
                          {formatDay(row.dueDate)}
                        </td>
                        <td>
                          <CustomerLink {...row.customer} />
                        </td>
                        <td>{debtName(row)}</td>
                        <td className="tabular-nums">{formatMoney(row.open)}</td>
                        <td>
                          <PartBadge status={row.status} />
                        </td>
                      </tr>
                    ))}
                  </Table>
                </Section>
              ) : null}
              {warranty ? (
                <Section
                  title="Garantisi yaklaşan cihazlar"
                  href="/crm/devices"
                  empty={!warranty.items.length && "Garantisi yaklaşan cihaz yok."}
                >
                  <Table head={["Bitiş", "Müşteri", "Cihaz"]}>
                    {warranty.items.map((row) => (
                      <tr key={row.id}>
                        <td className="whitespace-nowrap">
                          {formatDay(row.warrantyEnd)}
                        </td>
                        <td>
                          <CustomerLink id={row.customerId} name={row.customer} />
                        </td>
                        <td>
                          {row.brand} {row.model}
                        </td>
                      </tr>
                    ))}
                  </Table>
                </Section>
              ) : null}
            </div>

            <Section
              title="Son müşteri hareketleri"
              empty={!data.latest.length && "Henüz hareket yok."}
            >
              <Table head={["Zaman", "Müşteri", "Hareket", "Tutar"]}>
                {data.latest.map((row, index) => (
                  <tr key={index}>
                    <td className="whitespace-nowrap">{formatDate(row.at)}</td>
                    <td>
                      <CustomerLink id={row.customerId} name={row.customer} />
                    </td>
                    <td>
                      {CUSTOMER_EVENT_LABEL[row.kind] ?? row.kind} {row.title}
                    </td>
                    <td className="tabular-nums">
                      {row.amount ? formatMoney(row.amount) : ""}
                    </td>
                  </tr>
                ))}
              </Table>
            </Section>
          </div>
        ) : null}
      </QueryState>
    </StockPage>
  );
}
