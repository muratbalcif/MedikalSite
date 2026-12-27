"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import { ICON_OPTIONS } from "@/lib/homepage-sections";
import { fetchAllPages } from "@/lib/list";
import { catalogService } from "@/services/admin-api.service";
import { ImageField } from "./image-field";
import { inputClass } from "./section-fields";

type Row = {
  id: string;
  name: string;
  image: string;
  icon: string | null;
  sortOrder: number;
  active: boolean;
};
type Patch = Partial<Omit<Row, "id" | "name">>;

const KINDS = {
  category: {
    permission: "category.update",
    imageLabel: "Görsel",
    /** Only root categories appear on the homepage and in the menu bar. */
    load: async (): Promise<Row[]> =>
      (await fetchAllPages(catalogService.listCategories))
        .filter((row) => !row.parentId)
        .map((row) => ({
          id: row.id,
          name: row.name,
          image: row.image ?? "",
          icon: row.icon ?? "",
          sortOrder: row.sortOrder ?? 0,
          active: row.active,
        })),
    save: (id: string, { image, icon, ...patch }: Patch) =>
      catalogService.updateCategory(id, {
        ...patch,
        ...(image === undefined ? {} : { image: image || null }),
        ...(icon === undefined ? {} : { icon: icon || null }),
      }),
  },
  brand: {
    permission: "brand.update",
    imageLabel: "Logo",
    load: async (): Promise<Row[]> =>
      (await fetchAllPages(catalogService.listBrands)).map((row) => ({
        id: row.id,
        name: row.name,
        image: row.logo ?? "",
        icon: null,
        sortOrder: row.sortOrder ?? 0,
        active: row.active,
      })),
    save: (id: string, { image, sortOrder, active }: Patch) =>
      catalogService.updateBrand(id, {
        sortOrder,
        active,
        ...(image === undefined ? {} : { logo: image || null }),
      }),
  },
};

/** Image, order and status of the existing category / brand records. */
export function RecordTable({ kind }: { kind: keyof typeof KINDS }) {
  const { permission, imageLabel, load, save } = KINDS[kind];
  const canEdit = usePermissions().can(permission);
  const queryClient = useQueryClient();
  const [imageRow, setImageRow] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["storefront-records", kind],
    queryFn: load,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Patch }) =>
      save(id, patch),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: ["storefront-records", kind],
      });
      void queryClient.invalidateQueries({ queryKey: ["picker", kind] });
    },
  });
  const rows = [...(query.data ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "tr"),
  );

  return (
    <section className="space-y-2">
      <p className="text-sm text-slate-500">
        Bu bilgiler kaydın kendisindedir: değişiklik taslak beklemeden mağazaya
        yansır (en geç bir dakika içinde).
      </p>
      {query.error || update.error ? (
        <p role="alert" className="text-sm text-red-700">
          {(query.error ?? update.error)?.message}
        </p>
      ) : null}
      {query.isLoading ? (
        <p className="text-sm text-slate-500">Yükleniyor…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">{imageLabel}</th>
                <th className="px-3 py-2 font-medium">Ad</th>
                {kind === "category" ? (
                  <th className="px-3 py-2 font-medium">İkon</th>
                ) : null}
                <th className="px-3 py-2 font-medium">Sıra</th>
                <th className="px-3 py-2 font-medium">Aktif</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const change = (patch: Patch) =>
                  update.mutate({ id: row.id, patch });
                return (
                  <tr
                    key={row.id}
                    className="border-t border-slate-100 align-top"
                  >
                    <td className="w-72 px-3 py-2">
                      {imageRow === row.id ? (
                        <PendingImage
                          label={`${row.name}: ${imageLabel}`}
                          folder={kind === "brand" ? "brands" : "categories"}
                          initial={row.image}
                          onCancel={() => setImageRow(null)}
                          onSave={(image) => {
                            change({ image });
                            setImageRow(null);
                          }}
                        />
                      ) : (
                        <div className="flex items-center gap-2">
                          {row.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={row.image}
                              alt=""
                              className="h-12 w-16 rounded border object-contain"
                            />
                          ) : (
                            <span className="text-xs text-slate-400">Yok</span>
                          )}
                          {canEdit ? (
                            <button
                              type="button"
                              className="text-xs text-[#1b6b8f] underline"
                              aria-label={`${row.name}: ${imageLabel} değiştir`}
                              onClick={() => setImageRow(row.id)}
                            >
                              Değiştir
                            </button>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 font-medium">{row.name}</td>
                    {kind === "category" ? (
                      <td className="px-3 py-2">
                        <select
                          aria-label={`${row.name}: ikon`}
                          className={inputClass}
                          disabled={!canEdit}
                          value={row.icon ?? ""}
                          onChange={(event) =>
                            change({ icon: event.target.value })
                          }
                        >
                          {ICON_OPTIONS.map(([value, text]) => (
                            <option key={value} value={value}>
                              {text}
                            </option>
                          ))}
                        </select>
                      </td>
                    ) : null}
                    <td className="px-3 py-2">
                      <input
                        key={row.sortOrder}
                        type="number"
                        min={0}
                        aria-label={`${row.name}: sıra`}
                        className={`${inputClass} w-20`}
                        disabled={!canEdit}
                        defaultValue={row.sortOrder}
                        onBlur={(event) => {
                          const sortOrder = Number(event.target.value);
                          if (sortOrder !== row.sortOrder)
                            change({ sortOrder });
                        }}
                      />
                    </td>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`${row.name}: aktif`}
                        disabled={!canEdit || update.isPending}
                        checked={row.active}
                        onChange={(event) =>
                          change({ active: event.target.checked })
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PendingImage({
  label,
  folder,
  initial,
  onSave,
  onCancel,
}: {
  label: string;
  folder: string;
  initial: string;
  onSave: (image: string) => void;
  onCancel: () => void;
}) {
  const [image, setImage] = useState(initial);
  return (
    <div className="space-y-2">
      <ImageField
        label={label}
        folder={folder}
        value={image}
        onChange={setImage}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded bg-[#16324f] px-3 py-1.5 text-xs text-white"
          onClick={() => onSave(image)}
        >
          Kaydet
        </button>
        <button
          type="button"
          className="rounded border px-3 py-1.5 text-xs"
          onClick={onCancel}
        >
          İptal
        </button>
      </div>
    </div>
  );
}
