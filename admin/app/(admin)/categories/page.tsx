"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ModulePage } from "@/components/auth/module-page";
import { usePermissions } from "@/hooks/use-permissions";
import { SelectField } from "@/components/storefront/section-fields";
import { ICON_OPTIONS } from "@/lib/homepage-sections";
import { ApiError } from "@/lib/api-client";
import { catalogService } from "@/services/admin-api.service";
import { uploadResizedImage } from "@/lib/r2-image-upload";

type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  image?: string | null;
  icon?: string | null;
  active: boolean;
  parentId?: string | null;
  sortOrder?: number;
};

const EMPTY_FORM = {
  name: "",
  slug: "",
  parentId: "",
  image: "",
  icon: "",
  sortOrder: "0",
  active: true,
};

function slugify(input: string): string {
  const map: Record<string, string> = {
    ç: "c",
    Ç: "c",
    ğ: "g",
    Ğ: "g",
    ı: "i",
    İ: "i",
    ö: "o",
    Ö: "o",
    ş: "s",
    Ş: "s",
    ü: "u",
    Ü: "u",
  };
  return input
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180);
}

export default function CategoriesPage() {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const canCreate = can("category.create");
  const canUpdate = can("category.update");
  const canDelete = can("category.delete");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const list = useQuery({
    queryKey: ["admin-categories"],
    queryFn: () => catalogService.listCategories(1, 100),
  });

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setSlugTouched(false);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(row: CategoryRow) {
    setEditingId(row.id);
    setForm({
      name: row.name,
      slug: row.slug,
      parentId: row.parentId ?? "",
      image: row.image ?? "",
      icon: row.icon ?? "",
      sortOrder: String(row.sortOrder ?? 0),
      active: row.active,
    });
    setSlugTouched(true);
    setFormError(null);
    setShowForm(true);
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form.name.trim() || !form.slug.trim()) {
        throw new Error("Ad ve slug zorunlu");
      }
      const body = {
        name: form.name.trim(),
        slug: form.slug.trim(),
        parentId: form.parentId.trim() || undefined,
        image: form.image.trim() || undefined,
        icon: form.icon || undefined,
        sortOrder: Number(form.sortOrder) || 0,
        active: form.active,
      };
      if (editingId) {
        return catalogService.updateCategory(editingId, {
          ...body,
          parentId: form.parentId.trim() ? form.parentId.trim() : null,
          image: form.image.trim() || null,
          icon: form.icon || null,
        });
      }
      return catalogService.createCategory(body);
    },
    onSuccess: () => {
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-categories"] });
    },
    onError: (err: Error) => {
      setFormError(
        err instanceof ApiError ? err.message : err.message || "Kayıt başarısız",
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      catalogService.updateCategory(id, { active }),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-categories"] });
    },
    onError: (err: Error) => {
      setActionError(
        err instanceof ApiError ? err.message : err.message || "Kategori durumu değiştirilemedi",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => catalogService.deleteCategory(id),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-categories"] });
    },
    onError: (err: Error) => {
      setActionError(
        err instanceof ApiError ? err.message : err.message || "Kategori silinemedi",
      );
    },
  });

  async function onPickCategoryImage(file: File | null) {
    if (!file) return;
    setUploadingImage(true);
    setFormError(null);
    try {
      const uploaded = await uploadResizedImage({ file, folder: "categories" });
      setForm((current) => ({ ...current, image: uploaded.publicUrl }));
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Kategori görseli yüklenemedi");
    } finally {
      setUploadingImage(false);
    }
  }

  const rows = list.data?.items ?? [];
  const parentOptions = rows.filter((row) => row.id !== editingId);

  return (
    <ModulePage permission="category.read">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-slate-900">
              Kategoriler
            </h1>
            <p className="text-sm text-slate-600">
              Toplam: {list.data?.meta.total ?? rows.length}
            </p>
          </div>
          {canCreate ? (
            <button
              type="button"
              className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white"
              onClick={() =>
                showForm && !editingId ? setShowForm(false) : openCreate()
              }
            >
              {showForm && !editingId ? "Kapat" : "Yeni kategori"}
            </button>
          ) : null}
        </div>

        {showForm && (editingId ? canUpdate : canCreate) ? (
          <form
            className="grid gap-2 rounded-xl border bg-white p-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
          >
            <input
              className="rounded border px-3 py-2 text-sm"
              placeholder="Ad"
              required
              value={form.name}
              onChange={(e) => {
                const name = e.target.value;
                setForm((f) => ({
                  ...f,
                  name,
                  slug: slugTouched ? f.slug : slugify(name),
                }));
              }}
            />
            <input
              className="rounded border px-3 py-2 font-mono text-sm"
              placeholder="slug"
              required
              value={form.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setForm((f) => ({ ...f, slug: e.target.value }));
              }}
            />
            <div className="space-y-2 sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700">Kategori görseli</label>
              <div className="flex flex-wrap items-center gap-3">
                {form.image ? (
                  <img src={form.image} alt="Kategori önizleme" className="h-24 w-24 rounded-lg border bg-slate-50 object-cover" />
                ) : (
                  <div className="flex h-24 w-24 items-center justify-center rounded-lg border border-dashed bg-slate-50 text-xs text-slate-400">Görsel yok</div>
                )}
                <div className="space-y-2">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingImage || saveMutation.isPending}
                    className="block max-w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm"
                    onChange={(event) => {
                      void onPickCategoryImage(event.target.files?.[0] ?? null);
                      event.currentTarget.value = "";
                    }}
                  />
                  <p className="text-xs text-slate-500">
                    {uploadingImage ? "Görsel optimize ediliyor ve yükleniyor…" : "JPG, PNG veya WebP. Görsel otomatik optimize edilir."}
                  </p>
                  {form.image ? (
                    <button type="button" className="text-xs text-red-600 underline" onClick={() => setForm((current) => ({ ...current, image: "" }))}>
                      Görseli kaldır
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <select
              className="rounded border px-3 py-2 text-sm"
              value={form.parentId}
              onChange={(e) =>
                setForm((f) => ({ ...f, parentId: e.target.value }))
              }
            >
              <option value="">Üst kategori yok</option>
              {parentOptions.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
            <input
              className="rounded border px-3 py-2 text-sm"
              placeholder="Sıra"
              type="number"
              min={0}
              value={form.sortOrder}
              onChange={(e) =>
                setForm((f) => ({ ...f, sortOrder: e.target.value }))
              }
            />
            <SelectField
              label="İkon (menüde ve görselsiz kartlarda)"
              value={form.icon}
              options={ICON_OPTIONS}
              onChange={(icon) => setForm((f) => ({ ...f, icon }))}
            />
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) =>
                  setForm((f) => ({ ...f, active: e.target.checked }))
                }
              />
              Aktif
            </label>
            {formError ? (
              <p className="text-sm text-red-600 sm:col-span-2">{formError}</p>
            ) : null}
            <div className="flex gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={saveMutation.isPending || uploadingImage}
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

        {actionError ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {actionError}
          </p>
        ) : null}

        {list.isLoading ? (
          <p className="text-sm text-slate-500">Yükleniyor…</p>
        ) : list.isError ? (
          <p className="text-sm text-red-600">
            {list.error instanceof ApiError
              ? list.error.message
              : "Liste yüklenemedi"}
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">Kategori bulunamadı.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-medium">Görsel</th>
                  <th className="px-4 py-3 font-medium">Ad</th>
                  <th className="px-4 py-3 font-medium">Slug</th>
                  <th className="px-4 py-3 font-medium">Üst</th>
                  <th className="px-4 py-3 font-medium">Durum</th>
                  <th className="px-4 py-3 font-medium">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const parentName = rows.find(
                    (item) => item.id === row.parentId,
                  )?.name;
                  return (
                    <tr key={row.id} className="border-t border-slate-100">
                      <td className="px-4 py-3">{row.image ? <img src={row.image} alt="" className="h-10 w-10 rounded-md border object-cover" /> : <span className="text-xs text-slate-400">—</span>}</td>
                      <td className="px-4 py-3">{row.name}</td>
                      <td className="px-4 py-3 text-slate-500">{row.slug}</td>
                      <td className="px-4 py-3 text-slate-500">
                        {parentName ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        {row.active ? "Aktif" : "Pasif"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          {canUpdate ? (
                            <button
                              type="button"
                              className="rounded border px-2 py-1 text-xs"
                              onClick={() => openEdit(row)}
                            >
                              Düzenle
                            </button>
                          ) : null}
                          {canUpdate ? (
                            <button
                              type="button"
                              className="rounded border px-2 py-1 text-xs"
                              disabled={statusMutation.isPending}
                              onClick={() => {
                                const nextActive = !row.active;
                                const action = nextActive ? "aktif etmek" : "pasife almak";
                                if (window.confirm(`"${row.name}" kategorisini ${action} istiyor musunuz?`)) {
                                  statusMutation.mutate({ id: row.id, active: nextActive });
                                }
                              }}
                            >
                              {row.active ? "Pasif et" : "Aktif et"}
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              className="rounded border border-red-200 px-2 py-1 text-xs text-red-700"
                              disabled={deleteMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `"${row.name}" kategorisi veritabanından kalıcı olarak silinecek. Bu işlem geri alınamaz. Devam etmek istiyor musunuz?`,
                                  )
                                ) {
                                  deleteMutation.mutate(row.id);
                                }
                              }}
                            >
                              Sil
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ModulePage>
  );
}
