"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ModulePage } from "@/components/auth/module-page";
import { EntityPicker } from "@/components/storefront/entity-picker";
import { usePermissions } from "@/hooks/use-permissions";
import type { AttributeType } from "@/lib/attributes";
import { moveItem } from "@/lib/list";
import {
  attributeTemplatesService,
  type AttributeTemplate,
} from "@/services/admin-api.service";

const TYPE_LABELS: Record<AttributeType, string> = {
  TEXT: "Metin",
  NUMBER: "Sayı",
  BOOLEAN: "Evet / Hayır",
  SELECT: "Tek seçim",
  MULTI_SELECT: "Çoklu seçim",
};

type FieldDraft = {
  id?: string;
  key: string;
  name: string;
  type: AttributeType;
  unit: string;
  options: string;
  required: boolean;
  active: boolean;
};

type Draft = {
  id: string | null;
  name: string;
  description: string;
  active: boolean;
  categoryIds: string[];
  fields: FieldDraft[];
};

const NEW_TEMPLATE: Draft = {
  id: null,
  name: "",
  description: "",
  active: true,
  categoryIds: [],
  fields: [],
};

const NEW_FIELD: FieldDraft = {
  key: "",
  name: "",
  type: "TEXT",
  unit: "",
  options: "",
  required: false,
  active: true,
};

const toDraft = (template: AttributeTemplate): Draft => ({
  id: template.id,
  name: template.name,
  description: template.description ?? "",
  active: template.active,
  categoryIds: template.categories.map((category) => category.id),
  fields: template.fields.map((field) => ({
    ...field,
    unit: field.unit ?? "",
    options: field.options.join(", "),
  })),
});

const hasOptions = (type: AttributeType) =>
  type === "SELECT" || type === "MULTI_SELECT";

const inputClass = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const smallButton = "rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-40";

export default function AttributeTemplatesPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can("category.update");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const list = useQuery({
    queryKey: ["attribute-templates"],
    queryFn: attributeTemplatesService.list,
  });

  const save = useMutation({
    mutationFn: (value: Draft) =>
      attributeTemplatesService.save(value.id, {
        name: value.name,
        description: value.description || null,
        active: value.active,
        categoryIds: value.categoryIds,
        fields: value.fields.map((field) => ({
          id: field.id,
          key: field.key || undefined,
          name: field.name,
          type: field.type,
          unit: field.unit || null,
          options: hasOptions(field.type)
            ? [
                ...new Set(
                  field.options
                    .split(",")
                    .flatMap((option) => option.trim() || []),
                ),
              ]
            : [],
          required: field.required,
          active: field.active,
        })),
      }),
    onSuccess: (template) => {
      setDraft(toDraft(template));
      setDirty(false);
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["attribute-templates"] });
      void queryClient.invalidateQueries({ queryKey: ["attribute-template"] });
    },
  });

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function open(next: Draft) {
    if (dirty && !window.confirm("Kaydedilmemiş değişiklikler silinsin mi?")) {
      return;
    }
    setDraft(next);
    setDirty(false);
    setSaved(false);
    save.reset();
  }

  function change(patch: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    setDirty(true);
    setSaved(false);
  }

  function changeField(index: number, patch: Partial<FieldDraft>) {
    if (!draft) return;
    change({
      fields: draft.fields.map((field, i) =>
        i === index ? { ...field, ...patch } : field,
      ),
    });
  }

  return (
    <ModulePage permission="product.read">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-slate-900">
              Teknik Özellik Şablonları
            </h1>
            <p className="text-sm text-slate-600">
              Alt kategorinin şablonu önceliklidir; yoksa üst kategorinin şablonu
              kullanılır.
            </p>
          </div>
          {canEdit ? (
            <button
              type="button"
              className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white"
              onClick={() => open(NEW_TEMPLATE)}
            >
              Yeni şablon
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {list.isLoading ? (
              <p role="status" className="p-4 text-sm text-slate-500">
                Yükleniyor…
              </p>
            ) : list.isError ? (
              <p role="alert" className="p-4 text-sm text-red-700">
                Şablonlar alınamadı: {list.error.message}
              </p>
            ) : list.data?.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">Henüz şablon yok.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {list.data?.map((template) => (
                  <li key={template.id}>
                    <button
                      type="button"
                      aria-current={draft?.id === template.id}
                      className={`w-full px-4 py-3 text-left text-sm hover:bg-slate-50 ${
                        draft?.id === template.id ? "bg-[#f0f5f8]" : ""
                      }`}
                      onClick={() => open(toDraft(template))}
                    >
                      <span className="font-medium text-slate-900">
                        {template.name}
                      </span>
                      {!template.active ? (
                        <span className="text-xs text-amber-700"> (pasif)</span>
                      ) : null}
                      <span className="block text-xs text-slate-500">
                        {template.fields.length} özellik ·{" "}
                        {template.categories.length
                          ? template.categories
                              .map((category) => category.name)
                              .join(", ")
                          : "kategori seçilmemiş"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {draft ? (
            <form
              className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4"
              onSubmit={(event) => {
                event.preventDefault();
                save.mutate(draft);
              }}
            >
              <fieldset disabled={!canEdit || save.isPending} className="min-w-0 space-y-4">
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-3">
                    <label className="block text-sm">
                      Şablon adı
                      <input
                        required
                        maxLength={120}
                        className={`mt-1 ${inputClass}`}
                        value={draft.name}
                        onChange={(e) => change({ name: e.target.value })}
                      />
                    </label>
                    <label className="block text-sm">
                      Açıklama
                      <input
                        maxLength={500}
                        className={`mt-1 ${inputClass}`}
                        value={draft.description}
                        onChange={(e) => change({ description: e.target.value })}
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.active}
                        onChange={(e) => change({ active: e.target.checked })}
                      />
                      Aktif
                    </label>
                  </div>
                  <EntityPicker
                    kind="category"
                    label="Kategoriler ve alt kategoriler"
                    value={draft.categoryIds}
                    onChange={(categoryIds) => change({ categoryIds })}
                  />
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[820px] text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-2 py-2 font-medium">Özellik adı</th>
                        <th className="w-36 px-2 py-2 font-medium">Veri tipi</th>
                        <th className="w-20 px-2 py-2 font-medium">Birim</th>
                        <th className="px-2 py-2 font-medium">Seçenekler</th>
                        <th className="w-16 px-2 py-2 font-medium">Zorunlu</th>
                        <th className="w-14 px-2 py-2 font-medium">Aktif</th>
                        <th className="w-32 px-2 py-2 text-right font-medium">
                          İşlem
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.fields.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-3 py-6 text-center text-slate-500"
                          >
                            Bu şablonda özellik yok.
                          </td>
                        </tr>
                      ) : null}
                      {draft.fields.map((field, index) => {
                        const label = field.name || `${index + 1}. özellik`;
                        return (
                          <tr
                            key={field.id ?? `new-${index}`}
                            className="border-t border-slate-100 align-top"
                          >
                            <td className="px-2 py-1.5">
                              <input
                                required
                                maxLength={120}
                                className={inputClass}
                                aria-label={`Özellik adı ${index + 1}`}
                                value={field.name}
                                onChange={(e) =>
                                  changeField(index, { name: e.target.value })
                                }
                              />
                              {field.id ? (
                                <span className="font-mono text-xs text-slate-500">
                                  {field.key}
                                </span>
                              ) : (
                                <input
                                  className="mt-1 w-full rounded border px-2 py-0.5 font-mono text-xs"
                                  aria-label={`${label}: sistem anahtarı`}
                                  placeholder="anahtar (boşsa addan)"
                                  pattern="[a-z0-9]+(_[a-z0-9]+)*"
                                  title="Küçük harf, rakam ve alt çizgi"
                                  value={field.key}
                                  onChange={(e) =>
                                    changeField(index, { key: e.target.value })
                                  }
                                />
                              )}
                            </td>
                            <td className="px-2 py-1.5">
                              <select
                                className={inputClass}
                                aria-label={`${label}: veri tipi`}
                                value={field.type}
                                onChange={(e) =>
                                  changeField(index, {
                                    type: e.target.value as AttributeType,
                                  })
                                }
                              >
                                {Object.entries(TYPE_LABELS).map(
                                  ([type, name]) => (
                                    <option key={type} value={type}>
                                      {name}
                                    </option>
                                  ),
                                )}
                              </select>
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                className={inputClass}
                                maxLength={30}
                                aria-label={`${label}: birim`}
                                value={field.unit}
                                onChange={(e) =>
                                  changeField(index, { unit: e.target.value })
                                }
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              {hasOptions(field.type) ? (
                                <input
                                  required
                                  className={inputClass}
                                  aria-label={`${label}: seçenekler, virgülle ayrılmış`}
                                  placeholder="Steril, Steril değil"
                                  value={field.options}
                                  onChange={(e) =>
                                    changeField(index, {
                                      options: e.target.value,
                                    })
                                  }
                                />
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-2 py-2.5">
                              <input
                                type="checkbox"
                                aria-label={`${label}: zorunlu`}
                                checked={field.required}
                                onChange={(e) =>
                                  changeField(index, {
                                    required: e.target.checked,
                                  })
                                }
                              />
                            </td>
                            <td className="px-2 py-2.5">
                              <input
                                type="checkbox"
                                aria-label={`${label}: aktif`}
                                checked={field.active}
                                onChange={(e) =>
                                  changeField(index, {
                                    active: e.target.checked,
                                  })
                                }
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <div className="flex justify-end gap-1">
                                <button
                                  type="button"
                                  className={smallButton}
                                  aria-label={`${label}: yukarı taşı`}
                                  disabled={index === 0}
                                  onClick={() =>
                                    change({
                                      fields: moveItem(
                                        draft.fields,
                                        index,
                                        index - 1,
                                      ),
                                    })
                                  }
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className={smallButton}
                                  aria-label={`${label}: aşağı taşı`}
                                  disabled={index === draft.fields.length - 1}
                                  onClick={() =>
                                    change({
                                      fields: moveItem(
                                        draft.fields,
                                        index,
                                        index + 1,
                                      ),
                                    })
                                  }
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  className={`${smallButton} text-red-700`}
                                  aria-label={`${label}: sil`}
                                  onClick={() =>
                                    change({
                                      fields: draft.fields.filter(
                                        (_, i) => i !== index,
                                      ),
                                    })
                                  }
                                >
                                  Sil
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {canEdit ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      className="rounded-md border border-[#1b6b8f] px-3 py-2 text-sm text-[#16324f]"
                      onClick={() =>
                        change({ fields: [...draft.fields, NEW_FIELD] })
                      }
                    >
                      + Özellik ekle
                    </button>
                    <button
                      type="submit"
                      disabled={!dirty}
                      className="rounded-md bg-[#16324f] px-4 py-2 text-sm text-white disabled:opacity-40"
                    >
                      {save.isPending ? "Kaydediliyor…" : "Kaydet"}
                    </button>
                    <span className="text-xs text-slate-500">
                      Silinen veya pasif yapılan özelliğin ürünlerdeki değerleri
                      korunur.
                    </span>
                  </div>
                ) : null}
              </fieldset>
              {save.isError ? (
                <p role="alert" className="text-sm text-red-700">
                  {save.error.message}
                </p>
              ) : saved ? (
                <p role="status" className="text-sm text-emerald-700">
                  Şablon kaydedildi.
                </p>
              ) : null}
            </form>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
              Düzenlemek için soldan bir şablon seçin.
            </p>
          )}
        </div>
      </div>
    </ModulePage>
  );
}
