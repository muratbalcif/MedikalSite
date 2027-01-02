"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FormDialog } from "@/components/purchasing/purchasing-dialogs";
import { Field, inputClass } from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  Button,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { crmService, type Template } from "@/services/crm.service";

const VARIABLES = {
  customerName: "Müşteri adı",
  appointmentDate: "Yaklaşan randevu",
  amount: "Açık borç",
  dueDate: "Ödeme vadesi",
  deviceModel: "Cihaz",
  warrantyEndDate: "Garanti bitişi",
  businessName: "İşletme adı",
};

export default function MessageTemplatesPage() {
  const { can } = usePermissions();
  const [edited, setEdited] = useState<Template | "new" | null>(null);
  const templates = useQuery({
    queryKey: ["crm", "templates"],
    queryFn: crmService.templates,
  });
  const manage = can("message.template.manage");
  return (
    <StockPage
      title="Mesaj Şablonları"
      permission="message.read"
      actions={
        manage ? (
          <Button tone="primary" onClick={() => setEdited("new")}>
            Yeni şablon
          </Button>
        ) : null
      }
    >
      <QueryState
        query={templates}
        empty={!templates.data?.length}
        emptyText="Şablon yok."
      >
        <Table head={["Şablon", "Metin", "Tür", ""]}>
          {(templates.data ?? []).map((row) => (
            <tr key={row.id}>
              <td>
                {row.name}{" "}
                {row.isActive ? null : <Badge tone="muted">Kapalı</Badge>}
              </td>
              <td className="max-w-xl whitespace-pre-line">{row.body}</td>
              <td>
                {row.commercial ? (
                  <Badge tone="warn">Ticari</Badge>
                ) : (
                  <Badge tone="info">Bilgilendirme</Badge>
                )}
              </td>
              <td>
                {manage ? (
                  <Button onClick={() => setEdited(row)}>Düzenle</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      {edited ? (
        <TemplateDialog
          template={edited === "new" ? null : edited}
          onClose={() => setEdited(null)}
        />
      ) : null}
    </StockPage>
  );
}

function TemplateDialog({
  template,
  onClose,
}: {
  template: Template | null;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    name: template?.name ?? "",
    body: template?.body ?? "",
    commercial: template?.commercial ?? false,
    isActive: template?.isActive ?? true,
  });
  const check = (key: "commercial" | "isActive", label: string) => (
    <label className="flex min-h-11 items-center gap-2">
      <input
        type="checkbox"
        className="h-5 w-5"
        checked={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
      />
      {label}
    </label>
  );
  return (
    <FormDialog
      title={template ? "Şablonu düzenle" : "Yeni şablon"}
      submitLabel="Kaydet"
      onSubmit={() => crmService.saveTemplate(template?.id ?? null, form)}
      onClose={onClose}
    >
      <Field label="Şablon adı">
        <input
          className={inputClass}
          required
          maxLength={100}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </Field>
      <Field label="Metin">
        <textarea
          className={inputClass}
          rows={5}
          required
          maxLength={1000}
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        {Object.entries(VARIABLES).map(([name, label]) => (
          <Button
            key={name}
            onClick={() => setForm({ ...form, body: `${form.body}{${name}}` })}
          >
            {label}
          </Button>
        ))}
      </div>
      {check("commercial", "Ticari ileti: yalnız izin veren müşterilere gider")}
      {check("isActive", "Kullanımda")}
    </FormDialog>
  );
}
