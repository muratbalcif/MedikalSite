"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bannerLinkTypeLabel } from "@/lib/enum-labels";
import { ModulePage } from "@/components/auth/module-page";
import { usePermissions } from "@/hooks/use-permissions";
import { bannersService } from "@/services/admin-api.service";
import { ImageField } from "@/components/storefront/image-field";
import {
  SelectField,
  TextField,
  Toggle,
} from "@/components/storefront/section-fields";
import { toLocalInput } from "@/lib/local-datetime";

type BannerRow = {
  id: string;
  name?: string | null;
  imageAlt?: string | null;
  buttonText?: string | null;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  mobileImageUrl?: string | null;
  linkType: string;
  linkValue: string | null;
  active: boolean;
  sortOrder: number;
  startsAt: string | null;
  endsAt: string | null;
};

const EMPTY_FORM = {
  name: "",
  imageAlt: "",
  buttonText: "",
  title: "",
  subtitle: "",
  imageUrl: "",
  mobileImageUrl: "",
  linkType: "NONE",
  linkValue: "",
  sortOrder: "0",
  active: true,
  startsAt: "",
  endsAt: "",
};

export default function BannersPage() {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ["admin-banners"],
    queryFn: () => bannersService.list(),
  });

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(row: BannerRow) {
    setEditingId(row.id);
    setForm({
      name: row.name ?? "",
      imageAlt: row.imageAlt ?? "",
      buttonText: row.buttonText ?? "",
      title: row.title,
      subtitle: row.subtitle ?? "",
      imageUrl: row.imageUrl,
      mobileImageUrl: row.mobileImageUrl ?? "",
      linkType: row.linkType || "NONE",
      linkValue: row.linkValue ?? "",
      sortOrder: String(row.sortOrder ?? 0),
      active: row.active,
      startsAt: toLocalInput(row.startsAt),
      endsAt: toLocalInput(row.endsAt),
    });
    setFormError(null);
    setShowForm(true);
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form.title.trim() || !form.imageUrl.trim()) {
        throw new Error("Başlık ve görsel zorunlu");
      }
      const body: Record<string, unknown> = {
        name: form.name.trim() || undefined,
        imageAlt: form.imageAlt.trim() || undefined,
        buttonText: form.buttonText.trim() || undefined,
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || undefined,
        imageUrl: form.imageUrl.trim(),
        mobileImageUrl: form.mobileImageUrl.trim() || undefined,
        linkType: form.linkType,
        linkValue:
          form.linkType === "NONE"
            ? undefined
            : form.linkValue.trim() || undefined,
        sortOrder: Number(form.sortOrder) || 0,
        active: form.active,
        startsAt: form.startsAt
          ? new Date(form.startsAt).toISOString()
          : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
      };
      if (editingId) {
        return bannersService.update(editingId, {
          ...body,
          name: form.name.trim() || null,
          imageAlt: form.imageAlt.trim() || null,
          buttonText: form.buttonText.trim() || null,
          subtitle: form.subtitle.trim() || null,
          mobileImageUrl: form.mobileImageUrl.trim() || null,
          linkValue:
            form.linkType === "NONE" ? null : form.linkValue.trim() || null,
          startsAt: form.startsAt
            ? new Date(form.startsAt).toISOString()
            : null,
          endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
        });
      }
      return bannersService.create(body);
    },
    onSuccess: () => {
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      void queryClient.invalidateQueries({ queryKey: ["admin-banners"] });
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => bannersService.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-banners"] });
    },
  });

  const set = (key: keyof typeof EMPTY_FORM) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));
  const rows = (list.data ?? []) as BannerRow[];

  return (
    <ModulePage permission="banner.read">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold">
              Banner Yönetimi
            </h1>
            <p className="text-sm text-slate-500">
              Hero slider’da gösterilen görseller. Buradaki değişiklikler taslak
              beklemeden mağazaya yansır.
            </p>
          </div>
          {can("banner.create") ? (
            <button
              type="button"
              className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white"
              onClick={() =>
                showForm && !editingId ? setShowForm(false) : openCreate()
              }
            >
              {showForm && !editingId ? "Kapat" : "Yeni banner"}
            </button>
          ) : null}
        </div>

        {showForm ? (
          <form
            className="grid gap-2 rounded-xl border bg-white p-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              saveMutation.mutate();
            }}
          >
            <p className="sm:col-span-2 text-sm font-medium text-slate-700">
              {editingId ? "Banner düzenle" : "Yeni banner"}
            </p>
            <TextField
              label="Banner adı"
              help="Yalnız yönetim panelinde görünür."
              value={form.name}
              onChange={set("name")}
            />
            <TextField
              label="Başlık"
              required
              value={form.title}
              onChange={set("title")}
            />
            <TextField
              label="Açıklama"
              value={form.subtitle}
              onChange={set("subtitle")}
            />
            <TextField
              label="Buton yazısı"
              value={form.buttonText}
              onChange={set("buttonText")}
            />
            <ImageField
              label="Masaüstü görsel (önerilen 1600×600)"
              folder="banners"
              value={form.imageUrl}
              onChange={set("imageUrl")}
            />
            <ImageField
              label="Mobil görsel (önerilen 800×800, isteğe bağlı)"
              folder="banners"
              value={form.mobileImageUrl}
              onChange={set("mobileImageUrl")}
            />
            <TextField
              label="Görsel açıklaması (alt)"
              help="Görseli göremeyen ziyaretçiler ve arama motorları için."
              value={form.imageAlt}
              onChange={set("imageAlt")}
            />
            <TextField
              label="Sıra"
              type="number"
              min={0}
              value={form.sortOrder}
              onChange={set("sortOrder")}
            />
            <SelectField
              label="Bağlantı türü"
              value={form.linkType}
              options={[
                ["NONE", "Yok"],
                ["PRODUCT", "Ürün"],
                ["CATEGORY", "Kategori"],
                ["CAMPAIGN", "Kampanya"],
                ["URL", "Bağlantı (URL)"],
              ]}
              onChange={set("linkType")}
            />
            {form.linkType !== "NONE" ? (
              <TextField
                label={
                  form.linkType === "URL" ? "Adres" : "Hedefin slug değeri"
                }
                required
                help={
                  form.linkType === "URL"
                    ? "/ ile başlayan yol veya https:// adresi"
                    : "Ör. medikal-cihazlar"
                }
                value={form.linkValue}
                onChange={set("linkValue")}
              />
            ) : (
              <span />
            )}
            <TextField
              label="Yayın başlangıcı"
              type="datetime-local"
              value={form.startsAt}
              onChange={set("startsAt")}
            />
            <TextField
              label="Yayın bitişi"
              type="datetime-local"
              value={form.endsAt}
              onChange={set("endsAt")}
            />
            <Toggle
              label="Aktif"
              checked={form.active}
              onChange={(active) => setForm((f) => ({ ...f, active }))}
            />
            {formError ? (
              <p className="text-sm text-red-600 sm:col-span-2">{formError}</p>
            ) : null}
            <div className="flex gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {saveMutation.isPending ? "Kaydediliyor…" : "Kaydet"}
              </button>
              <button
                type="button"
                className="rounded-md border px-3 py-2 text-sm"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
              >
                İptal
              </button>
            </div>
          </form>
        ) : null}

        {removeMutation.error ? (
          <p role="alert" className="text-sm text-red-600">
            {removeMutation.error.message}
          </p>
        ) : null}

        {list.isLoading ? (
          <p className="text-sm text-slate-500">Yükleniyor…</p>
        ) : list.error ? (
          <p className="text-sm text-red-600">Banner listesi alınamadı.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">Henüz banner yok.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-medium">Başlık</th>
                  <th className="px-4 py-3 font-medium">Sıra</th>
                  <th className="px-4 py-3 font-medium">Aktif</th>
                  <th className="px-4 py-3 font-medium">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={row.imageUrl}
                          alt=""
                          className="h-10 w-16 rounded object-cover"
                        />
                        <div>
                          <div className="font-medium">
                            {row.name || row.title}
                          </div>
                          <div className="text-xs text-slate-500">
                            {bannerLinkTypeLabel(row.linkType)}
                            {row.linkValue ? ` · ${row.linkValue}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">{row.sortOrder}</td>
                    <td className="px-4 py-3">
                      {row.active ? "Evet" : "Hayır"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        {can("banner.update") ? (
                          <button
                            type="button"
                            className="text-[#1b6b8f] underline"
                            onClick={() => openEdit(row)}
                          >
                            Düzenle
                          </button>
                        ) : null}
                        {can("banner.delete") && row.active ? (
                          <button
                            type="button"
                            className="text-red-700 underline"
                            disabled={removeMutation.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `"${row.title}" bannerını pasife almak istiyor musunuz?`,
                                )
                              ) {
                                removeMutation.mutate(row.id);
                              }
                            }}
                          >
                            Pasife al
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ModulePage>
  );
}
