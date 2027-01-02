"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { amountText, CustomerChooser, StaffChoice } from "@/components/crm/crm-ui";
import { amountOf, FormDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  Choice,
  Field,
  inputClass,
  today,
  type Chosen,
} from "@/components/purchasing/purchasing-ui";
import { formatDate } from "@/components/stock/stock-ui";
import {
  CHANNEL_LABEL,
  DEVICE_EAR_LABEL,
  DEVICE_STATUS_LABEL,
  FOLLOW_UP_KIND_LABEL,
} from "@/lib/enum-labels";
import {
  crmService,
  type Channel,
  type Device,
  type FollowUp,
} from "@/services/crm.service";

export function DeviceDialog({
  customer: given = null,
  device,
  onClose,
}: {
  customer?: Chosen;
  device?: Device;
  onClose: () => void;
}) {
  const [customer, setCustomer] = useState<Chosen>(
    device ? { id: device.customerId, name: device.customer } : given,
  );
  const [form, setForm] = useState({
    brand: device?.brand ?? "",
    model: device?.model ?? "",
    serialNumber: device?.serialNumber ?? "",
    ear: device?.ear ?? "BOTH",
    status: device?.status ?? "TRIAL",
    soldAt: device?.soldAt ?? "",
    warrantyStart: device?.warrantyStart ?? "",
    warrantyEnd: device?.warrantyEnd ?? "",
    price: amountText(device?.price ?? ""),
    posSaleId: device?.posSaleId ?? "",
    note: device?.note ?? "",
  });
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((old) => ({ ...old, [key]: value }));
  const sales = useQuery({
    queryKey: ["crm", "sales", customer?.id, 1],
    queryFn: () => crmService.sales(customer!.id, 1),
    enabled: !!customer,
  });
  const text = (
    key: "brand" | "model" | "serialNumber" | "note",
    label: string,
    required = false,
  ) => (
    <Field label={label}>
      <input
        className={inputClass}
        required={required}
        maxLength={key === "note" ? 1000 : 100}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
      />
    </Field>
  );
  const date = (key: "soldAt" | "warrantyStart" | "warrantyEnd", label: string) => (
    <Field label={label}>
      <input
        type="date"
        className={inputClass}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
      />
    </Field>
  );
  return (
    <FormDialog
      title={device ? "Cihazı düzenle" : "Cihaz ekle"}
      submitLabel="Kaydet"
      onSubmit={async () => {
        if (!customer) throw new Error("Müşteri seçin");
        return crmService.saveDevice(customer.id, device?.id ?? null, {
          ...form,
          price: form.price.trim() ? amountOf(form.price) : "",
        });
      }}
      onClose={onClose}
    >
      {given || device ? (
        <p className="font-medium">{customer?.name}</p>
      ) : (
        <CustomerChooser value={customer} onChange={setCustomer} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {text("brand", "Marka", true)}
        {text("model", "Model", true)}
        {text("serialNumber", "Seri numarası")}
        <Choice
          label="Kulak"
          value={form.ear}
          options={DEVICE_EAR_LABEL}
          onChange={set("ear")}
        />
        <Choice
          label="Durum"
          value={form.status}
          options={DEVICE_STATUS_LABEL}
          onChange={set("status")}
        />
        {date("soldAt", "Satış tarihi")}
        {date("warrantyStart", "Garanti başlangıcı")}
        {date("warrantyEnd", "Garanti bitişi")}
        <Field label="Satış fiyatı (₺)">
          <input
            className={inputClass}
            inputMode="decimal"
            value={form.price}
            onChange={(e) => set("price")(e.target.value)}
          />
        </Field>
        <Choice
          label="İlgili satış"
          value={form.posSaleId}
          all="Seçilmedi"
          options={[
            ...(sales.data?.items ?? [])
              .filter((row) => row.source === "POS")
              .map((row) => [row.id, `${row.number} · ${formatDate(row.createdAt)}`]),
            // An older sale than the list shows must not get lost on saving.
            ...(device?.posSaleId &&
            !sales.data?.items.some((row) => row.id === device.posSaleId)
              ? [[device.posSaleId, device.saleNumber ?? "Kayıtlı satış"]]
              : []),
          ]}
          onChange={set("posSaleId")}
        />
      </div>
      {text("note", "Açıklama")}
    </FormDialog>
  );
}

export function FollowUpDialog({
  customer: given = null,
  followUp,
  appointment = false,
  onClose,
}: {
  customer?: Chosen;
  followUp?: FollowUp;
  /** Asks for an hour. */
  appointment?: boolean;
  onClose: () => void;
}) {
  const timed = appointment || !!followUp?.appointment;
  const [customer, setCustomer] = useState<Chosen>(given);
  const [form, setForm] = useState({
    kind: followUp?.kind ?? "CHECKUP",
    date: followUp?.date ?? today(),
    time: followUp?.time ?? "",
    assigneeId: followUp?.assigneeId ?? "",
    description: followUp?.description ?? "",
  });
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((old) => ({ ...old, [key]: value }));
  return (
    <FormDialog
      title={
        followUp
          ? "Takibi düzenle veya ertele"
          : timed
            ? "Yeni randevu"
            : "Yeni takip"
      }
      submitLabel="Kaydet"
      onSubmit={async () => {
        if (followUp) return crmService.saveFollowUp(followUp.id, form);
        if (!customer) throw new Error("Müşteri seçin");
        return crmService.saveFollowUp(null, {
          ...form,
          customerId: customer.id,
        });
      }}
      onClose={onClose}
    >
      {followUp || given ? (
        <p className="font-medium">{followUp?.customer ?? given?.name}</p>
      ) : (
        <CustomerChooser value={customer} onChange={setCustomer} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice
          label="Tür"
          value={form.kind}
          options={FOLLOW_UP_KIND_LABEL}
          onChange={set("kind")}
        />
        <StaffChoice value={form.assigneeId} onChange={set("assigneeId")} />
        <Field label="Tarih">
          <input
            type="date"
            required
            className={inputClass}
            value={form.date}
            onChange={(e) => set("date")(e.target.value)}
          />
        </Field>
        <Field label={timed ? "Saat" : "Saat (yazılırsa randevu olur)"}>
          <input
            type="time"
            required={timed}
            className={inputClass}
            value={form.time}
            onChange={(e) => set("time")(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Açıklama">
        <textarea
          className={inputClass}
          rows={2}
          maxLength={1000}
          value={form.description}
          onChange={(e) => set("description")(e.target.value)}
        />
      </Field>
      <p className="text-xs text-slate-600">
        Tanı, test sonucu gibi sağlık bilgilerini buraya yazmayın.
      </p>
    </FormDialog>
  );
}

export function CompleteDialog({
  followUp,
  onClose,
}: {
  followUp: FollowUp;
  onClose: () => void;
}) {
  const [result, setResult] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [nextTime, setNextTime] = useState("");
  return (
    <FormDialog
      title="Takibi tamamla"
      submitLabel="Tamamlandı"
      onSubmit={() =>
        crmService.completeFollowUp(followUp.id, {
          result: result.trim() || undefined,
          nextDate: nextDate || undefined,
          nextTime: nextTime || undefined,
        })
      }
      onClose={onClose}
    >
      <p className="font-medium">
        {followUp.customer} · {FOLLOW_UP_KIND_LABEL[followUp.kind]}
      </p>
      <Field label="Sonuç">
        <textarea
          className={inputClass}
          rows={3}
          maxLength={1000}
          value={result}
          onChange={(e) => setResult(e.target.value)}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Sonraki takip (isteğe bağlı)">
          <input
            type="date"
            min={today()}
            className={inputClass}
            value={nextDate}
            onChange={(e) => setNextDate(e.target.value)}
          />
        </Field>
        <Field label="Saat (randevu ise)">
          <input
            type="time"
            disabled={!nextDate}
            className={inputClass}
            value={nextTime}
            onChange={(e) => setNextTime(e.target.value)}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

export function ConsentDialog({
  customerId,
  onClose,
}: {
  customerId: string;
  onClose: () => void;
}) {
  const [channel, setChannel] = useState<string>("SMS");
  const [answer, setAnswer] = useState("yes");
  const [source, setSource] = useState("");
  return (
    <FormDialog
      title="İleti izni kaydet"
      submitLabel="Kaydet"
      onSubmit={() =>
        crmService.setConsent(customerId, {
          channel: channel as Channel,
          commercial: answer === "yes",
          blocked: answer === "blocked",
          source: source.trim(),
        })
      }
      onClose={onClose}
    >
      <Choice
        label="Kanal"
        value={channel}
        options={CHANNEL_LABEL}
        onChange={setChannel}
      />
      <Choice
        label="Müşterinin cevabı"
        value={answer}
        options={{
          yes: "Ticari iletiye izin veriyor",
          no: "Ticari ileti istemiyor, bilgilendirme olabilir",
          blocked: "Bu kanaldan hiç mesaj istemiyor",
        }}
        onChange={setAnswer}
      />
      <Field label="İzin nasıl alındı?">
        <input
          className={inputClass}
          required
          minLength={2}
          maxLength={200}
          placeholder="Örn. ıslak imzalı form"
          value={source}
          onChange={(e) => setSource(e.target.value)}
        />
      </Field>
      <p className="text-xs text-slate-600">
        Kayıt burada saklanır; İleti Yönetim Sistemi&apos;ne (İYS) ayrıca
        bildirilmelidir.
      </p>
    </FormDialog>
  );
}
