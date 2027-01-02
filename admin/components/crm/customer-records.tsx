"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ConsentDialog } from "@/components/crm/care-dialogs";
import { Field, inputClass, useRefresh } from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  Button,
  ConfirmDialog,
  errorText,
  formatDate,
  formatMoney,
  Notice,
  Pager,
  QueryState,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import {
  CHANNEL_LABEL,
  COLLECTION_METHOD_LABEL,
  CUSTOMER_EVENT_LABEL,
  DEVICE_STATUS_LABEL,
  FOLLOW_UP_KIND_LABEL,
  MESSAGE_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  POS_SALE_STATUS_LABEL,
  SALE_STATUS_LABEL,
} from "@/lib/enum-labels";
import { crmService, type DocumentRow } from "@/services/crm.service";

/** The history carries the words of the database; people read their labels. */
const WORDS: Record<string, string> = {
  ...COLLECTION_METHOD_LABEL,
  ...FOLLOW_UP_KIND_LABEL,
  ...DEVICE_STATUS_LABEL,
  ...CHANNEL_LABEL,
};
const words = (text: string | null) =>
  text?.replace(/\b[A-Z][A-Z_]{2,}\b/g, (word) => WORDS[word] ?? word);

export function CustomerSales({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const sales = useQuery({
    queryKey: ["crm", "sales", customerId, page],
    queryFn: () => crmService.sales(customerId, page),
  });
  const status = { POS: POS_SALE_STATUS_LABEL, SALE: SALE_STATUS_LABEL, ORDER: ORDER_STATUS_LABEL };
  const source = { POS: "Kasa", SALE: "Satış", ORDER: "Web siparişi" };
  return (
    <QueryState
      query={sales}
      empty={!sales.data?.items.length}
      emptyText="Satış kaydı yok."
    >
      <Table head={["Tarih", "Belge", "Kanal", "Durum", "Tutar", "İade"]}>
        {(sales.data?.items ?? []).map((row) => (
          <tr key={row.id}>
            <td className="whitespace-nowrap">{formatDate(row.createdAt)}</td>
            <td className="whitespace-nowrap">{row.number}</td>
            <td>{source[row.source]}</td>
            <td>{status[row.source][row.status] ?? row.status}</td>
            <td className="tabular-nums">
              {row.amount === null ? "—" : formatMoney(row.amount)}
            </td>
            <td className="tabular-nums">
              {Number(row.returned) ? formatMoney(row.returned!) : ""}
            </td>
          </tr>
        ))}
      </Table>
      <Pager meta={sales.data?.meta} onPage={setPage} />
    </QueryState>
  );
}

export function CustomerTimeline({ customerId }: { customerId: string }) {
  const timeline = useQuery({
    queryKey: ["crm", "timeline", customerId],
    queryFn: () => crmService.timeline(customerId),
  });
  return (
    <QueryState
      query={timeline}
      empty={!timeline.data?.length}
      emptyText="Henüz işlem yok."
    >
      <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
        {timeline.data?.map((row, index) => (
          <li key={index} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr_auto]">
            <span className="text-slate-600">{formatDate(row.at)}</span>
            <span>
              <strong className="font-medium">
                {CUSTOMER_EVENT_LABEL[row.kind] ?? row.kind}
              </strong>{" "}
              {words(row.title)}
              {row.detail ? (
                <span className="block text-slate-600">
                  {row.kind === "MESSAGE"
                    ? (MESSAGE_STATUS_LABEL[row.detail] ?? row.detail)
                    : words(row.detail)}
                </span>
              ) : null}
              {row.by ? (
                <span className="block text-xs text-slate-500">{row.by}</span>
              ) : null}
            </span>
            <span className="tabular-nums">
              {row.amount ? formatMoney(row.amount) : ""}
            </span>
          </li>
        ))}
      </ol>
    </QueryState>
  );
}

export function CustomerNotes({ customerId }: { customerId: string }) {
  const refresh = useRefresh();
  const [text, setText] = useState("");
  const notes = useQuery({
    queryKey: ["crm", "notes", customerId],
    queryFn: () => crmService.notes(customerId),
  });
  const add = useMutation({
    mutationFn: () => crmService.addNote(customerId, text.trim()),
    onSuccess: () => {
      setText("");
      return refresh();
    },
  });
  return (
    <div className="space-y-4">
      <form
        className="space-y-2 rounded-xl border border-slate-200 bg-white p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!add.isPending) add.mutate();
        }}
      >
        <Field label="Yeni not">
          <textarea
            className={inputClass}
            rows={3}
            required
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <p className="text-xs text-slate-600">
          Notlar sonradan değiştirilemez. Tanı, test sonucu gibi sağlık
          bilgilerini yazmayın.
        </p>
        {add.error ? <Notice tone="error">{errorText(add.error)}</Notice> : null}
        <Button type="submit" tone="primary" disabled={add.isPending}>
          Notu ekle
        </Button>
      </form>
      <QueryState query={notes} empty={!notes.data?.length} emptyText="Not yok.">
        <ul className="space-y-2">
          {notes.data?.map((row) => (
            <li
              key={row.id}
              className="rounded-xl border border-slate-200 bg-white p-4 text-sm"
            >
              <p className="whitespace-pre-line break-words">{row.text}</p>
              <p className="mt-1 text-xs text-slate-500">
                {formatDate(row.createdAt)} {row.createdBy}
              </p>
            </li>
          ))}
        </ul>
      </QueryState>
    </div>
  );
}

export function CustomerDocuments({ customerId }: { customerId: string }) {
  const refresh = useRefresh();
  const input = useRef<HTMLInputElement>(null);
  const [removed, setRemoved] = useState<DocumentRow | null>(null);
  const documents = useQuery({
    queryKey: ["crm", "documents", customerId],
    queryFn: () => crmService.documents(customerId),
  });
  const run = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onSuccess: refresh,
  });
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Belgeler</h2>
        <input
          ref={input}
          type="file"
          className="hidden"
          aria-label="Belge seç"
          accept="application/pdf,image/jpeg,image/png"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) run.mutate(() => crmService.addDocument(customerId, file));
          }}
        />
        <Button disabled={run.isPending} onClick={() => input.current?.click()}>
          Belge ekle
        </Button>
      </div>
      <p className="text-xs text-slate-600">
        PDF, JPG veya PNG; en fazla 5 MB. Sağlık raporu veya test sonucu
        yüklemeyin.
      </p>
      {run.error ? <Notice tone="error">{errorText(run.error)}</Notice> : null}
      <QueryState
        query={documents}
        empty={!documents.data?.length}
        emptyText="Belge yok."
      >
        <Table head={["Belge", "Boyut", "Eklenme", ""]}>
          {(documents.data ?? []).map((row) => (
            <tr key={row.id}>
              <td className="break-all">{row.name}</td>
              <td className="whitespace-nowrap">{Math.ceil(row.size / 1024)} KB</td>
              <td className="whitespace-nowrap">{formatDate(row.createdAt)}</td>
              <td>
                <div className="flex gap-2">
                  <Button
                    onClick={() =>
                      run.mutate(() => crmService.openDocument(customerId, row))
                    }
                  >
                    İndir
                  </Button>
                  <Button onClick={() => setRemoved(row)}>Arşivle</Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      {removed ? (
        <ConfirmDialog
          title="Belge arşivlensin mi?"
          confirmLabel="Arşivle"
          onConfirm={async () => {
            await crmService.archiveDocument(customerId, removed.id);
            await refresh();
          }}
          onClose={() => setRemoved(null)}
        >
          <p>{removed.name} listeden kalkar; kaydı saklanır.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

export function CustomerConsents({ customerId }: { customerId: string }) {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  const consents = useQuery({
    queryKey: ["crm", "consents", customerId],
    queryFn: () => crmService.consents(customerId),
  });
  const answer = (row: { commercial: boolean; blocked: boolean }) =>
    row.blocked ? (
      <Badge tone="bad">Mesaj istemiyor</Badge>
    ) : row.commercial ? (
      <Badge tone="good">Ticari izin var</Badge>
    ) : (
      <Badge tone="muted">Ticari izin yok</Badge>
    );
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">İleti izinleri</h2>
        {can("message.send") ? (
          <Button onClick={() => setOpen(true)}>İzin kaydet</Button>
        ) : null}
      </div>
      <QueryState query={consents} empty={!consents.data}>
        <ul className="flex flex-wrap gap-4 text-sm">
          {consents.data?.current.map((row) => (
            <li key={row.channel}>
              {CHANNEL_LABEL[row.channel]}: {answer(row)}
            </li>
          ))}
        </ul>
        {consents.data?.history.length ? (
          <ul className="space-y-1 text-xs text-slate-600">
            {consents.data.history.map((row) => (
              <li key={row.id}>
                {formatDate(row.createdAt)} · {CHANNEL_LABEL[row.channel]} ·{" "}
                {row.blocked
                  ? "mesaj istemiyor"
                  : row.commercial
                    ? "ticari izin verildi"
                    : "ticari izin yok"}{" "}
                · {row.source} {row.createdBy ? `· ${row.createdBy}` : ""}
              </li>
            ))}
          </ul>
        ) : null}
      </QueryState>
      {open ? (
        <ConsentDialog customerId={customerId} onClose={() => setOpen(false)} />
      ) : null}
    </section>
  );
}
