"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageList } from "@/components/crm/crm-lists";
import { CustomerChooser } from "@/components/crm/crm-ui";
import { FormDialog } from "@/components/purchasing/purchasing-dialogs";
import {
  Choice,
  Field,
  inputClass,
  useRefresh,
} from "@/components/purchasing/purchasing-ui";
import {
  Button,
  ConfirmDialog,
  errorText,
  Notice,
  StockPage,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { CHANNEL_LABEL } from "@/lib/enum-labels";
import { fromLocalInput } from "@/lib/local-datetime";
import {
  crmService,
  type Channel,
  type Compose,
  type CrmSettings,
} from "@/services/crm.service";

export default function MessageCentrePage() {
  const { can } = usePermissions();
  const refresh = useRefresh();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [channel, setChannel] = useState<string>("SMS");
  const [templateId, setTemplate] = useState("");
  const [body, setBody] = useState("");
  const [commercial, setCommercial] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // One id for one message: a second click or a retry does not send it twice.
  const requestId = useRef(crypto.randomUUID());

  const templates = useQuery({
    queryKey: ["crm", "templates"],
    queryFn: crmService.templates,
  });
  const settings = useQuery({
    queryKey: ["crm", "settings"],
    queryFn: crmService.settings,
  });
  const template = templates.data?.find((row) => row.id === templateId);
  const provider = settings.data?.channels.find(
    (row) => row.channel === channel,
  )?.provider;
  const message: Compose = {
    customerIds: people.map((row) => row.id),
    channel: channel as Channel,
    ...(template ? { templateId } : { body: body.trim(), commercial }),
  };
  const preview = useMutation({ mutationFn: crmService.preview });
  const [sent, setSent] = useState<Awaited<
    ReturnType<typeof crmService.sendMessages>
  > | null>(null);

  // A preview of an older text must not be what the user approves.
  const key = JSON.stringify([message, sendAt]);
  const { reset } = preview;
  useEffect(() => {
    reset();
    requestId.current = crypto.randomUUID();
  }, [key, reset]);

  const sendable = preview.data?.messages.filter((row) => !row.problem) ?? [];
  return (
    <StockPage
      title="Mesaj Merkezi"
      description="Hiçbir mesaj kendiliğinden gönderilmez; her gönderimi siz onaylarsınız."
      permission="message.send"
      actions={
        can("message.settings.manage") && settings.data ? (
          <Button onClick={() => setSettingsOpen(true)}>Ayarlar</Button>
        ) : null
      }
    >
      {settings.data && !provider ? (
        <Notice tone="warning">
          {CHANNEL_LABEL[channel]} için mesaj sağlayıcısı tanımlı değil. Metni
          önizleyebilirsiniz ama gönderemezsiniz.
        </Notice>
      ) : null}
      {provider === "mock" ? (
        <Notice tone="warning">
          Deneme kipi açık: mesajlar kaydedilir ama kimseye gitmez.
        </Notice>
      ) : null}
      <form
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"
        onSubmit={(e) => {
          e.preventDefault();
          setSent(null);
          preview.mutate(message);
        }}
      >
        <div className="space-y-2">
          {people.length ? (
            <ul className="flex flex-wrap gap-2 text-sm">
              {people.map((row) => (
                <li key={row.id}>
                  <Button
                    aria-label={`${row.name} adlı müşteriyi çıkar`}
                    onClick={() =>
                      setPeople(people.filter((other) => other.id !== row.id))
                    }
                  >
                    {row.name} ×
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <CustomerChooser
            value={null}
            onChange={(customer) => {
              if (customer && !people.some((row) => row.id === customer.id)) {
                setPeople([...people, customer]);
              }
            }}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Choice
            label="Kanal"
            value={channel}
            options={CHANNEL_LABEL}
            onChange={setChannel}
          />
          <Choice
            label="Şablon"
            value={templateId}
            all="Şablonsuz, metni kendim yazarım"
            options={(templates.data ?? [])
              .filter((row) => row.isActive)
              .map((row) => [row.id, row.name])}
            onChange={setTemplate}
          />
          <Field label="Gönderim zamanı (boşsa hemen)">
            <input
              type="datetime-local"
              className={inputClass}
              value={sendAt}
              onChange={(e) => setSendAt(e.target.value)}
            />
          </Field>
        </div>
        {template ? (
          <p className="rounded-md bg-slate-50 p-3 text-sm whitespace-pre-line">
            {template.body}
          </p>
        ) : (
          <>
            <Field label="Mesaj">
              <textarea
                className={inputClass}
                rows={4}
                required
                maxLength={1000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={commercial}
                onChange={(e) => setCommercial(e.target.checked)}
              />
              Ticari ileti (kampanya, tanıtım, kutlama). Yalnız izin verenlere
              gider.
            </label>
          </>
        )}
        {preview.error ? (
          <Notice tone="error">{errorText(preview.error)}</Notice>
        ) : null}
        {sent ? (
          <Notice tone={sent.queued ? "success" : "warning"}>
            {sent.queued} mesaj gönderim sırasına alındı.
            {sent.skipped.map((row, index) => (
              <span key={index} className="block">
                {row.name}: {row.reason}
              </span>
            ))}
          </Notice>
        ) : null}
        <Button
          type="submit"
          tone="primary"
          disabled={!people.length || preview.isPending}
        >
          Önizle
        </Button>
      </form>

      {preview.data ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Önizleme</h2>
          <ul className="space-y-2">
            {preview.data.messages.map((row) => (
              <li
                key={row.customerId}
                className="rounded-xl border border-slate-200 bg-white p-4 text-sm"
              >
                <p className="font-medium">
                  {row.name} {row.phone ? `· +${row.phone}` : ""}
                </p>
                <p className="whitespace-pre-line">{row.text}</p>
                {row.problem ? (
                  <p className="text-red-700">Gönderilmez: {row.problem}</p>
                ) : null}
              </li>
            ))}
          </ul>
          <Button
            tone="primary"
            disabled={!sendable.length || !provider}
            onClick={() => setConfirming(true)}
          >
            {sendable.length} mesajı gönder
          </Button>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Başarısız mesajlar</h2>
        <MessageList status="FAILED" />
      </section>

      {confirming ? (
        <ConfirmDialog
          title="Mesajlar gönderilsin mi?"
          confirmLabel="Gönder"
          onConfirm={async () => {
            setSent(
              await crmService.sendMessages({
                ...message,
                requestId: requestId.current,
                sendAt: fromLocalInput(sendAt) ?? undefined,
              }),
            );
            setPeople([]);
            setBody("");
            await refresh();
          }}
          onClose={() => setConfirming(false)}
        >
          <p>
            {sendable.length} müşteriye {CHANNEL_LABEL[channel]} mesajı{" "}
            {sendAt ? "seçtiğiniz zamanda" : "hemen"} gönderilir.
          </p>
        </ConfirmDialog>
      ) : null}
      {settingsOpen && settings.data ? (
        <SettingsDialog
          settings={settings.data}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </StockPage>
  );
}

function SettingsDialog({
  settings,
  onClose,
}: {
  settings: CrmSettings;
  onClose: () => void;
}) {
  const [businessName, setName] = useState(settings.businessName);
  const [autoTasks, setAuto] = useState(settings.autoTasks);
  const tasks = useMutation({ mutationFn: crmService.makeTasks });
  return (
    <FormDialog
      title="Mesaj ve hatırlatma ayarları"
      submitLabel="Kaydet"
      onSubmit={() =>
        crmService.saveSettings({ businessName: businessName.trim(), autoTasks })
      }
      onClose={onClose}
    >
      <Field label="Mesajlardaki işletme adı">
        <input
          className={inputClass}
          required
          maxLength={80}
          value={businessName}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={autoTasks}
          onChange={(e) => setAuto(e.target.checked)}
        />
        Vade, garanti ve bakım için görevleri otomatik oluştur
      </label>
      <p className="text-slate-600">
        Yalnız personel için görev oluşur; müşteriye mesaj gitmez.
      </p>
      <Button disabled={tasks.isPending} onClick={() => tasks.mutate()}>
        Görevleri şimdi oluştur
      </Button>
      {tasks.data ? (
        <Notice tone="success">{tasks.data.created} yeni görev oluştu.</Notice>
      ) : null}
      {tasks.error ? <Notice tone="error">{errorText(tasks.error)}</Notice> : null}
      <p className="text-slate-600">
        Sağlayıcılar:{" "}
        {settings.channels
          .map((row) => `${CHANNEL_LABEL[row.channel]}: ${row.provider ?? "yok"}`)
          .join(", ")}
        . Anahtarlar yalnız sunucuda tutulur.
      </p>
    </FormDialog>
  );
}
