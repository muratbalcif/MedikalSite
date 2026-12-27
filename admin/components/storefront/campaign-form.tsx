"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { fromLocalInput, toLocalInput } from "@/lib/local-datetime";
import { campaignsService, type Campaign } from "@/services/admin-api.service";
import { ImageField } from "./image-field";
import { SelectField, TextField, Toggle } from "./section-fields";

/** Create and edit share one form; prices stay in the existing campaign engine. */
export function CampaignForm({
  campaign,
  onSaved,
}: {
  campaign?: Campaign;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name: campaign?.name ?? "",
    slug: campaign?.slug ?? "",
    title: campaign?.title ?? "",
    description: campaign?.description ?? "",
    imageUrl: campaign?.imageUrl ?? "",
    linkUrl: campaign?.linkUrl ?? "",
    type: campaign?.type ?? "PERCENTAGE",
    priority: String(campaign?.priority ?? 10),
    startsAt: toLocalInput(campaign?.startsAt),
    endsAt: toLocalInput(campaign?.endsAt),
    active: campaign?.active ?? true,
  });
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: () => {
      // Clearing a field needs null on update; create simply leaves it out.
      const empty = campaign ? null : undefined;
      const body = {
        ...form,
        title: form.title.trim() || empty,
        imageUrl: form.imageUrl || empty,
        linkUrl: form.linkUrl.trim() || empty,
        priority: Number(form.priority) || 0,
        startsAt: fromLocalInput(form.startsAt),
        endsAt: fromLocalInput(form.endsAt),
      };
      return campaign
        ? campaignsService.update(campaign.id, body)
        : campaignsService.create(body);
    },
    onSuccess: onSaved,
  });

  return (
    <form
      className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <TextField
        label="Kampanya adı"
        required
        value={form.name}
        onChange={set("name")}
      />
      <TextField
        label="Slug (adres)"
        required
        value={form.slug}
        onChange={(value) =>
          set("slug")(value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))
        }
      />
      <TextField
        label="Mağazadaki başlık"
        help="Boş bırakılırsa kampanya adı kullanılır."
        value={form.title}
        onChange={set("title")}
      />
      <TextField
        label="Bağlantı"
        help="Boş bırakılırsa kampanya sayfası açılır."
        value={form.linkUrl}
        onChange={set("linkUrl")}
      />
      <TextField
        label="Açıklama"
        multiline
        value={form.description}
        onChange={set("description")}
      />
      <ImageField
        label="Görsel"
        folder="campaigns"
        value={form.imageUrl}
        onChange={set("imageUrl")}
      />
      <SelectField
        label="İndirim türü"
        value={form.type}
        options={[
          ["PERCENTAGE", "Yüzde indirim"],
          ["FIXED_AMOUNT", "Sabit tutar"],
          ["SPECIAL_PRICE", "Özel fiyat"],
        ]}
        onChange={set("type")}
      />
      <TextField
        label="Öncelik"
        type="number"
        help="Bir ürün birden çok kampanyadaysa yüksek öncelik kazanır."
        value={form.priority}
        onChange={set("priority")}
      />
      <TextField
        label="Başlangıç"
        type="datetime-local"
        required
        value={form.startsAt}
        onChange={set("startsAt")}
      />
      <TextField
        label="Bitiş"
        type="datetime-local"
        required
        value={form.endsAt}
        onChange={set("endsAt")}
      />
      <Toggle
        label="Aktif"
        checked={form.active}
        onChange={(active) => setForm((current) => ({ ...current, active }))}
      />
      {save.error ? (
        <p role="alert" className="text-sm text-red-700 sm:col-span-2">
          {save.error.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={save.isPending}
        className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50 sm:col-span-2"
      >
        {save.isPending ? "Kaydediliyor…" : "Kaydet"}
      </button>
    </form>
  );
}
