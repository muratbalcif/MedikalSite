"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CollectDialog, debtName } from "@/components/crm/account-dialogs";
import {
  CompleteDialog,
  DeviceDialog,
  FollowUpDialog,
} from "@/components/crm/care-dialogs";
import { CustomerLink, PartBadge, StaffChoice } from "@/components/crm/crm-ui";
import { ReasonDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  Choice,
  DateRange,
  formatDay,
  useRefresh,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  Button,
  Dialog,
  errorText,
  formatDate,
  formatMoney,
  Notice,
  Pager,
  QueryState,
  SearchField,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import {
  CHANNEL_LABEL,
  COLLECTION_METHOD_LABEL,
  DEVICE_EAR_LABEL,
  DEVICE_STATUS_LABEL,
  FOLLOW_UP_KIND_LABEL,
  MESSAGE_STATUS_LABEL,
} from "@/lib/enum-labels";
import {
  crmService,
  type Collection,
  type DebtRow,
  type Device,
  type FollowUp,
} from "@/services/crm.service";

const money = "whitespace-nowrap tabular-nums";
const SEARCH = {
  label: "Müşteri ara",
  placeholder: "Ad, telefon veya müşteri no",
};
const filters = "grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4";

/** Filters and page together: a new filter starts on page 1. */
function useFilters<T extends object>(start: T) {
  const [state, setState] = useState({ ...start, page: 1 });
  return [
    state,
    (next: Partial<T> & { page?: number }) =>
      setState((old) => ({ ...old, page: 1, ...next })),
  ] as const;
}

export function DebtList({
  state,
  emptyText,
}: {
  state: "open" | "overdue" | "installments";
  emptyText: string;
}) {
  const { can } = usePermissions();
  const [filter, change] = useFilters({ q: "", from: "", to: "" });
  const [paying, setPaying] = useState<DebtRow | null>(null);
  const debts = useQuery({
    queryKey: ["crm", "debts", state, filter],
    queryFn: () => crmService.debts({ state, ...filter }),
  });
  const rows = debts.data?.items ?? [];
  return (
    <>
      <div className={filters}>
        <SearchField {...SEARCH} onSearch={(q) => change({ q })} />
        <DateRange from={filter.from} to={filter.to} onChange={change} />
      </div>
      <QueryState query={debts} empty={!rows.length} emptyText={emptyText}>
        <p className="text-sm">
          Kalan toplam:{" "}
          <strong className="tabular-nums">
            {formatMoney(debts.data?.openTotal ?? "0")}
          </strong>
        </p>
        <Table
          head={["Vade", "Müşteri", "Belge", "Tutar", "Kalan", "Durum", ""]}
        >
          {rows.map((row, index) => (
            <tr key={`${row.debtId}:${row.installmentId}:${index}`}>
              <td className="whitespace-nowrap">
                {row.dueDate ? formatDay(row.dueDate) : "Vadesiz"}
              </td>
              <td>
                <CustomerLink {...row.customer} />
                <span className="block text-xs text-slate-500">
                  {row.customer.phone}
                </span>
              </td>
              <td>{debtName(row)}</td>
              <td className={money}>{formatMoney(row.amount)}</td>
              <td className={money}>{formatMoney(row.open)}</td>
              <td>
                <PartBadge status={row.status} />
              </td>
              <td>
                {can("customer.payment") &&
                row.debtId &&
                row.source !== "ORDER" &&
                Number(row.open) > 0 ? (
                  <Button onClick={() => setPaying(row)}>Tahsil et</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
        <Pager meta={debts.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
      {paying ? (
        <CollectDialog
          customer={paying.customer}
          debt={paying}
          onClose={() => setPaying(null)}
        />
      ) : null}
    </>
  );
}

export function PaymentList({ customerId }: { customerId?: string }) {
  const { can } = usePermissions();
  const [filter, change] = useFilters({
    q: "",
    from: "",
    to: "",
    method: "",
    staffId: "",
  });
  const [reversing, setReversing] = useState<Collection | null>(null);
  const payments = useQuery({
    queryKey: ["crm", "payments", customerId, filter],
    queryFn: () => crmService.payments({ customerId, ...filter }),
  });
  const rows = payments.data?.items ?? [];
  return (
    <>
      {customerId ? null : (
        <div className={filters}>
          <SearchField
            label="Ara"
            placeholder="Müşteri veya TAH-000123"
            onSearch={(q) => change({ q })}
          />
          <DateRange from={filter.from} to={filter.to} onChange={change} />
          <Choice
            label="Yöntem"
            value={filter.method}
            all="Tümü"
            options={COLLECTION_METHOD_LABEL}
            onChange={(method) => change({ method })}
          />
          <StaffChoice
            label="Personel"
            all="Tümü"
            value={filter.staffId}
            onChange={(staffId) => change({ staffId })}
          />
        </div>
      )}
      <QueryState
        query={payments}
        empty={!rows.length}
        emptyText="Tahsilat kaydı yok."
      >
        <p className="text-sm">
          Geçerli tahsilat toplamı:{" "}
          <strong className="tabular-nums">
            {formatMoney(payments.data?.amountTotal ?? "0")}
          </strong>
        </p>
        <Table
          head={["Tahsilat", "Tarih", "Müşteri", "Yöntem", "Uygulandığı borç", "Tutar", "Alan", ""]}
        >
          {rows.map((row) => (
            <tr key={row.id} className={row.reversedAt ? "text-slate-500" : ""}>
              <td className="whitespace-nowrap font-medium">{row.code}</td>
              <td className="whitespace-nowrap">{formatDay(row.paymentDate)}</td>
              <td>
                <CustomerLink {...row.customer} />
              </td>
              <td>
                {COLLECTION_METHOD_LABEL[row.method]}
                <span className="block text-xs text-slate-500">
                  {row.register ?? "Yönetim paneli"}
                </span>
              </td>
              <td>
                {row.allocations.map((part, index) => (
                  <span key={index} className="block">
                    {part.label}
                    {part.installment ? ` (${part.installment}. taksit)` : ""}:{" "}
                    {formatMoney(part.amount)}
                  </span>
                ))}
                {Number(row.onAccount) > 0 ? (
                  <span className="block">
                    Hesapta: {formatMoney(row.onAccount)}
                  </span>
                ) : null}
              </td>
              <td className={money}>{formatMoney(row.amount)}</td>
              <td>{row.createdBy}</td>
              <td>
                {row.reversedAt ? (
                  <>
                    <Badge tone="muted">Geri alındı</Badge>
                    <span className="block text-xs">{row.reverseReason}</span>
                  </>
                ) : can("customer.credit") ? (
                  <Button onClick={() => setReversing(row)}>Geri al</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
        <Pager meta={payments.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
      {reversing ? (
        <ReasonDialog
          title={`${reversing.code} geri alınsın mı?`}
          submitLabel="Tahsilatı geri al"
          onSubmit={(reason) => crmService.reversePayment(reversing.id, reason)}
          onClose={() => setReversing(null)}
        >
          <p>
            {formatMoney(reversing.amount)} müşterinin borcuna geri yazılır.
            Kayıt silinmez; ters kayıt eklenir.
          </p>
        </ReasonDialog>
      ) : null}
    </>
  );
}

const DEVICE_TONE: Record<string, "good" | "warn" | "muted" | "info"> = {
  TRIAL: "info",
  SOLD: "good",
  IN_SERVICE: "warn",
  DELIVERED: "good",
  RETURNED: "muted",
};
export function DeviceList({ customer }: { customer?: Chosen }) {
  const { can } = usePermissions();
  const [filter, change] = useFilters({ q: "", status: "", warrantyDays: "" });
  const [edited, setEdited] = useState<Device | null>(null);
  const devices = useQuery({
    queryKey: ["crm", "devices", customer?.id, filter],
    queryFn: () => crmService.devices({ customerId: customer?.id, ...filter }),
  });
  const rows = devices.data?.items ?? [];
  return (
    <>
      {customer ? null : (
        <div className={filters}>
          <SearchField
            label="Ara"
            placeholder="Müşteri, marka, model veya seri no"
            onSearch={(q) => change({ q })}
          />
          <Choice
            label="Durum"
            value={filter.status}
            all="Tümü"
            options={DEVICE_STATUS_LABEL}
            onChange={(status) => change({ status })}
          />
          <Choice
            label="Garanti"
            value={filter.warrantyDays}
            all="Tümü"
            options={[
              ["30", "30 gün içinde bitecek"],
              ["90", "90 gün içinde bitecek"],
            ]}
            onChange={(warrantyDays) => change({ warrantyDays })}
          />
        </div>
      )}
      <QueryState query={devices} empty={!rows.length} emptyText="Cihaz kaydı yok.">
        <Table
          head={[
            ...(customer ? [] : ["Müşteri"]),
            "Cihaz",
            "Seri no",
            "Kulak",
            "Satış",
            "Garanti bitişi",
            "Durum",
            "",
          ]}
        >
          {rows.map((row) => (
            <tr key={row.id}>
              {customer ? null : (
                <td>
                  <CustomerLink id={row.customerId} name={row.customer} />
                </td>
              )}
              <td>
                {row.brand} {row.model}
                {row.note ? (
                  <span className="block text-xs text-slate-500">{row.note}</span>
                ) : null}
              </td>
              <td className="whitespace-nowrap">{row.serialNumber ?? "—"}</td>
              <td>{DEVICE_EAR_LABEL[row.ear]}</td>
              <td className="whitespace-nowrap">
                {formatDay(row.soldAt)}
                <span className="block text-xs text-slate-500">
                  {[row.saleNumber, row.price && formatMoney(row.price)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </td>
              <td className="whitespace-nowrap">{formatDay(row.warrantyEnd)}</td>
              <td>
                <Badge tone={DEVICE_TONE[row.status]!}>
                  {DEVICE_STATUS_LABEL[row.status]}
                </Badge>
              </td>
              <td>
                {can("customer.device.write") ? (
                  <Button onClick={() => setEdited(row)}>Düzenle</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
        <Pager meta={devices.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
      {edited ? (
        <DeviceDialog device={edited} onClose={() => setEdited(null)} />
      ) : null}
    </>
  );
}

const TASK_EVENTS: Record<string, string> = {
  FOLLOW_UP_CREATED: "Oluşturuldu",
  FOLLOW_UP_MOVED: "Tarihi değişti",
  FOLLOW_UP_UPDATED: "Düzenlendi",
  FOLLOW_UP_DONE: "Tamamlandı",
  FOLLOW_UP_CANCELLED: "İptal edildi",
};
function HistoryDialog({
  followUp,
  onClose,
}: {
  followUp: FollowUp;
  onClose: () => void;
}) {
  const history = useQuery({
    queryKey: ["crm", "follow-up-history", followUp.id],
    queryFn: () => crmService.followUpHistory(followUp.id),
  });
  return (
    <Dialog title="Görev geçmişi" onClose={onClose}>
      <QueryState
        query={history}
        empty={!history.data?.length}
        emptyText="Bu görevi sistem oluşturdu; henüz işlem yapılmadı."
      >
        <ul className="space-y-2 text-sm">
          {history.data?.map((row, index) => (
            <li key={index}>
              {formatDate(row.at)} · {TASK_EVENTS[row.action] ?? row.action}
              {row.by ? ` · ${row.by}` : ""}
            </li>
          ))}
        </ul>
      </QueryState>
      <div className="mt-4 text-right">
        <Button onClick={onClose}>Kapat</Button>
      </div>
    </Dialog>
  );
}

type Action = "edit" | "done" | "cancel" | "history";
export function FollowUpTable({
  rows,
  customer = false,
}: {
  rows: FollowUp[];
  /** Inside the page of one customer, whose name is known. */
  customer?: boolean;
}) {
  const { can } = usePermissions();
  const [open, setOpen] = useState<{ row: FollowUp; action: Action } | null>(
    null,
  );
  const close = () => setOpen(null);
  const act = can("customer.followup");
  return (
    <>
      <Table
        head={["Tarih", ...(customer ? [] : ["Müşteri"]), "Tür", "Açıklama", "Sorumlu", "Durum", ""]}
      >
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="whitespace-nowrap">
              {formatDay(row.date)} {row.time}
            </td>
            {customer ? null : (
              <td>
                <CustomerLink id={row.customerId} name={row.customer} />
                <span className="block text-xs text-slate-500">{row.phone}</span>
              </td>
            )}
            <td>
              {FOLLOW_UP_KIND_LABEL[row.kind]}
              {row.isAuto ? (
                <span className="block text-xs text-slate-500">Otomatik</span>
              ) : null}
            </td>
            <td>
              {row.description}
              {row.result ? (
                <span className="block text-slate-600">Sonuç: {row.result}</span>
              ) : null}
            </td>
            <td>{row.assignee ?? "—"}</td>
            <td>
              {row.status === "DONE" ? (
                <Badge tone="good">Yapıldı</Badge>
              ) : row.status === "CANCELLED" ? (
                <Badge tone="muted">İptal</Badge>
              ) : row.overdue ? (
                <Badge tone="bad">Gecikti</Badge>
              ) : (
                <Badge tone="info">Bekliyor</Badge>
              )}
            </td>
            <td>
              {act ? (
                <div className="flex min-w-72 flex-wrap gap-2">
                  {row.status === "OPEN" ? (
                    <>
                      <Button onClick={() => setOpen({ row, action: "done" })}>
                        Tamamla
                      </Button>
                      <Button onClick={() => setOpen({ row, action: "edit" })}>
                        Ertele / düzenle
                      </Button>
                      <Button onClick={() => setOpen({ row, action: "cancel" })}>
                        İptal
                      </Button>
                    </>
                  ) : null}
                  <Button onClick={() => setOpen({ row, action: "history" })}>
                    Geçmiş
                  </Button>
                </div>
              ) : null}
            </td>
          </tr>
        ))}
      </Table>
      {open?.action === "edit" ? (
        <FollowUpDialog followUp={open.row} onClose={close} />
      ) : open?.action === "done" ? (
        <CompleteDialog followUp={open.row} onClose={close} />
      ) : open?.action === "history" ? (
        <HistoryDialog followUp={open.row} onClose={close} />
      ) : open?.action === "cancel" ? (
        <ReasonDialog
          title="Takip iptal edilsin mi?"
          submitLabel="Takibi iptal et"
          onSubmit={(reason) => crmService.cancelFollowUp(open.row.id, reason)}
          onClose={close}
        />
      ) : null}
    </>
  );
}

export function FollowUpList({
  appointments = false,
  customerId,
}: {
  appointments?: boolean;
  customerId?: string;
}) {
  const [filter, change] = useFilters({
    q: "",
    from: "",
    to: "",
    state: customerId ? "" : "open",
    kind: "",
    assigneeId: "",
  });
  const followUps = useQuery({
    queryKey: ["crm", "follow-ups", appointments, customerId, filter],
    queryFn: () =>
      (appointments ? crmService.appointments : crmService.followUps)({
        customerId,
        ...filter,
      }),
  });
  const rows = followUps.data?.items ?? [];
  return (
    <>
      {customerId ? null : (
        <div className={filters}>
          <SearchField {...SEARCH} onSearch={(q) => change({ q })} />
          <Choice
            label="Durum"
            value={filter.state}
            all="Tümü"
            options={{
              open: "Bekleyenler",
              overdue: "Gecikenler",
              today: "Bugün",
              upcoming: "Yaklaşanlar",
              done: "Yapılanlar",
              cancelled: "İptal edilenler",
            }}
            onChange={(state) => change({ state })}
          />
          <Choice
            label="Tür"
            value={filter.kind}
            all="Tümü"
            options={FOLLOW_UP_KIND_LABEL}
            onChange={(kind) => change({ kind })}
          />
          <StaffChoice
            all="Tümü"
            value={filter.assigneeId}
            onChange={(assigneeId) => change({ assigneeId })}
          />
          <DateRange from={filter.from} to={filter.to} onChange={change} />
        </div>
      )}
      <QueryState
        query={followUps}
        empty={!rows.length}
        emptyText={appointments ? "Randevu yok." : "Takip yok."}
      >
        <FollowUpTable rows={rows} customer={!!customerId} />
        <Pager meta={followUps.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
    </>
  );
}

const MESSAGE_TONE: Record<string, "good" | "warn" | "bad" | "muted" | "info"> = {
  PENDING: "info",
  SENDING: "info",
  SENT: "good",
  DELIVERED: "good",
  FAILED: "bad",
  CANCELLED: "muted",
};
export function MessageList({
  customerId,
  status = "",
}: {
  customerId?: string;
  status?: string;
}) {
  const { can } = usePermissions();
  const refresh = useRefresh();
  const [filter, change] = useFilters({
    q: "",
    from: "",
    to: "",
    status,
    channel: "",
  });
  const messages = useQuery({
    queryKey: ["crm", "messages", customerId, filter],
    queryFn: () => crmService.messages({ customerId, ...filter }),
  });
  const run = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onSettled: refresh,
  });
  const rows = messages.data?.items ?? [];
  return (
    <>
      {customerId || status ? null : (
        <div className={filters}>
          <SearchField {...SEARCH} onSearch={(q) => change({ q })} />
          <Choice
            label="Durum"
            value={filter.status}
            all="Tümü"
            options={MESSAGE_STATUS_LABEL}
            onChange={(next) => change({ status: next })}
          />
          <Choice
            label="Kanal"
            value={filter.channel}
            all="Tümü"
            options={CHANNEL_LABEL}
            onChange={(channel) => change({ channel })}
          />
          <DateRange from={filter.from} to={filter.to} onChange={change} />
        </div>
      )}
      {run.error ? <Notice tone="error">{errorText(run.error)}</Notice> : null}
      <QueryState query={messages} empty={!rows.length} emptyText="Mesaj yok.">
        <Table head={["Zaman", "Müşteri", "Kanal", "Mesaj", "Durum", ""]}>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap">
                {formatDate(row.sentAt ?? row.sendAt)}
                <span className="block text-xs text-slate-500">
                  {row.createdBy}
                </span>
              </td>
              <td>
                <CustomerLink id={row.customerId} name={row.customer} />
                <span className="block text-xs text-slate-500">+{row.phone}</span>
              </td>
              <td>{CHANNEL_LABEL[row.channel]}</td>
              <td className="max-w-md">
                {row.body}
                <span className="block text-xs text-slate-500">
                  {[row.template, row.commercial ? "Ticari" : "Bilgilendirme"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </td>
              <td>
                <Badge tone={MESSAGE_TONE[row.status]!}>
                  {MESSAGE_STATUS_LABEL[row.status]}
                </Badge>
                {row.provider === "mock" ? (
                  <span className="block text-xs text-amber-800">
                    Deneme; gerçekte gönderilmedi
                  </span>
                ) : null}
                {row.error ? (
                  <span className="block text-xs text-red-700">{row.error}</span>
                ) : null}
              </td>
              <td>
                {can("message.send") && row.status === "PENDING" ? (
                  <Button
                    disabled={run.isPending}
                    onClick={() => run.mutate(() => crmService.cancelMessage(row.id))}
                  >
                    İptal et
                  </Button>
                ) : can("message.send") && row.status === "FAILED" ? (
                  <Button
                    disabled={run.isPending}
                    onClick={() => run.mutate(() => crmService.retryMessage(row.id))}
                  >
                    Yeniden dene
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
        <Pager meta={messages.data?.meta} onPage={(page) => change({ page })} />
      </QueryState>
    </>
  );
}
