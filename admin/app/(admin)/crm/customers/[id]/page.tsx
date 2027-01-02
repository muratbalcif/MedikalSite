"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DeviceDialog, FollowUpDialog } from "@/components/crm/care-dialogs";
import { DeviceList, FollowUpList, MessageList } from "@/components/crm/crm-lists";
import { StageBadge } from "@/components/crm/crm-ui";
import { CustomerAccount } from "@/components/crm/customer-account";
import { CustomerForm } from "@/components/crm/customer-form";
import {
  CustomerConsents,
  CustomerDocuments,
  CustomerNotes,
  CustomerSales,
  CustomerTimeline,
} from "@/components/crm/customer-records";
import { formatDay, textLink, useRefresh } from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  Button,
  ConfirmDialog,
  formatDate,
  QueryState,
  StockPage,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { crmService } from "@/services/crm.service";

const TABS = {
  general: ["Genel Bilgiler", "customer.read"],
  sales: ["Satışlar", "customer.read"],
  account: ["Cari Hesap", "customer.statement"],
  devices: ["Cihazlar", "customer.device.read"],
  history: ["Takip Geçmişi", "customer.read"],
  appointments: ["Randevular", "customer.appointment"],
  messages: ["Mesajlar", "message.read"],
  notes: ["Notlar", "customer.followup"],
} as const;
type Tab = keyof typeof TABS;

export default function CrmCustomerPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = usePermissions();
  const refresh = useRefresh();
  const [tab, setTab] = useState<Tab>("general");
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<
    "archive" | "device" | "task" | "appointment" | null
  >(null);
  const detail = useQuery({
    queryKey: ["crm", "customer", id],
    queryFn: () => crmService.customer(id),
  });
  const data = detail.data;
  const close = () => setDialog(null);
  const facts: [string, string | null][] = data
    ? [
        ["Telefon", data.phone],
        ["Alternatif telefon", data.secondPhone],
        ["E-posta", data.email],
        ["İl / ilçe", [data.city, data.district].filter(Boolean).join(" / ")],
        ["Adres", data.address],
        ["Doğum tarihi", data.birthDate && formatDay(data.birthDate)],
        ["Kaynak", data.source],
        ["Sorumlu personel", data.owner],
        ["Etiketler", data.tags.join(", ")],
        ["Kayıt tarihi", formatDate(data.createdAt)],
        ...(data.type === "CORPORATE"
          ? ([
              ["Firma", data.companyName],
              ["Vergi no", data.taxNumber],
              ["Vergi dairesi", data.taxOffice],
            ] as [string, string | null][])
          : []),
        ["Açıklama", data.description],
      ]
    : [];
  return (
    <StockPage
      title={data?.name || "Müşteri"}
      description={data?.code}
      permission="customer.read"
      actions={
        data ? (
          <>
            {can("customer.update") && !data.archivedAt ? (
              <Button
                onClick={() => {
                  setTab("general");
                  setEditing(!editing);
                }}
              >
                {editing ? "Düzenlemeyi kapat" : "Düzenle"}
              </Button>
            ) : null}
            {can("customer.archive") ? (
              <Button onClick={() => setDialog("archive")}>
                {data.archivedAt ? "Arşivden çıkar" : "Arşivle"}
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      <QueryState query={detail} empty={!data}>
        {data ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StageBadge stage={data.stage} />
              <Badge tone="info">
                {data.type === "CORPORATE" ? "Kurumsal" : "Bireysel"}
              </Badge>
              {data.archivedAt ? <Badge tone="muted">Arşivde</Badge> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(TABS) as Tab[])
                .filter((key) => can(TABS[key][1]))
                .map((key) => (
                  <Button
                    key={key}
                    tone={tab === key ? "primary" : "plain"}
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                  >
                    {TABS[key][0]}
                  </Button>
                ))}
            </div>

            {tab === "general" ? (
              <div className="space-y-6">
                {editing ? (
                  <CustomerForm customer={data} onSaved={() => setEditing(false)} />
                ) : (
                  <dl className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {facts.map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-slate-500">{label}</dt>
                        <dd className="whitespace-pre-line break-words">
                          {value || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {can("message.read") ? <CustomerConsents customerId={id} /> : null}
                {can("customer.followup") ? (
                  <CustomerDocuments customerId={id} />
                ) : null}
                <Link href={`/customers/${id}`} className={`${textLink} text-sm`}>
                  Üyelik, sipariş ve özel fiyat bilgileri
                </Link>
              </div>
            ) : null}
            {tab === "sales" ? <CustomerSales customerId={id} /> : null}
            {tab === "account" ? <CustomerAccount customer={data} /> : null}
            {tab === "devices" ? (
              <>
                {can("customer.device.write") ? (
                  <Button tone="primary" onClick={() => setDialog("device")}>
                    Cihaz ekle
                  </Button>
                ) : null}
                <DeviceList customer={data} />
              </>
            ) : null}
            {tab === "history" ? (
              <>
                {can("customer.followup") ? (
                  <>
                    <Button tone="primary" onClick={() => setDialog("task")}>
                      Yeni takip
                    </Button>
                    <FollowUpList customerId={id} />
                  </>
                ) : null}
                <h2 className="text-lg font-semibold">Bütün işlemler</h2>
                <CustomerTimeline customerId={id} />
              </>
            ) : null}
            {tab === "appointments" ? (
              <>
                {can("customer.followup") ? (
                  <Button tone="primary" onClick={() => setDialog("appointment")}>
                    Yeni randevu
                  </Button>
                ) : null}
                <FollowUpList appointments customerId={id} />
              </>
            ) : null}
            {tab === "messages" ? <MessageList customerId={id} /> : null}
            {tab === "notes" ? <CustomerNotes customerId={id} /> : null}
          </div>
        ) : null}
      </QueryState>
      {data && dialog === "device" ? (
        <DeviceDialog customer={data} onClose={close} />
      ) : null}
      {data && (dialog === "task" || dialog === "appointment") ? (
        <FollowUpDialog
          customer={data}
          appointment={dialog === "appointment"}
          onClose={close}
        />
      ) : null}
      {data && dialog === "archive" ? (
        <ConfirmDialog
          title={data.archivedAt ? "Arşivden çıkarılsın mı?" : "Arşivlensin mi?"}
          confirmLabel={data.archivedAt ? "Arşivden çıkar" : "Arşivle"}
          onConfirm={async () => {
            await crmService.archive(id, !data.archivedAt);
            await refresh();
          }}
          onClose={close}
        >
          <p>
            {data.archivedAt
              ? "Müşteri yeniden listelerde ve kasada görünür."
              : "Müşteri listelerde ve kasada görünmez. Satışları, borcu ve geçmişi silinmez."}
          </p>
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}
