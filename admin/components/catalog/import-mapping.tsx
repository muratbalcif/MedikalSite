"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { EntityPicker } from "@/components/storefront/entity-picker";
import { usePermissions } from "@/hooks/use-permissions";
import {
  catalogService,
  type ImportUnmatched,
  type ProductImportOptions,
} from "@/services/admin-api.service";

const KINDS = [
  { kind: "brand", list: "brands", map: "brandMap", label: "Marka" },
  {
    kind: "category",
    list: "categories",
    map: "categoryMap",
    label: "Kategori",
  },
] as const;

/** Lets the user say which brand or category an unknown name in the file means. */
export function ImportMapping({
  unmatched,
  options,
  busy,
  onApply,
}: {
  unmatched: ImportUnmatched;
  options: ProductImportOptions;
  busy: boolean;
  onApply: (options: ProductImportOptions) => void;
}) {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(options);

  const create = useMutation({
    mutationFn: async ({
      kind,
      name,
      key,
    }: {
      kind: "brand" | "category";
      name: string;
      key: string;
    }) => {
      const body = { name, slug: key };
      const { id } =
        kind === "brand"
          ? await catalogService.createBrand(body)
          : // Hidden from the shop menu until someone activates it.
            await catalogService.createCategory({ ...body, active: false });
      await queryClient.invalidateQueries({ queryKey: ["picker", kind] });
      return { kind, key, id };
    },
    onSuccess: ({ kind, key, id }) =>
      choose(kind === "brand" ? "brandMap" : "categoryMap", key, [id]),
  });

  const missingBrands = unmatched.brands.filter(
    ({ key }) => key && !draft.brandMap[key],
  );
  const createAll = useMutation({
    mutationFn: () =>
      catalogService.createBrands(
        missingBrands.map(({ key, name }) => ({ name, slug: key })),
      ),
    onSuccess: (brands) => {
      void queryClient.invalidateQueries({ queryKey: ["picker", "brand"] });
      const next = {
        ...draft,
        brandMap: {
          ...draft.brandMap,
          ...Object.fromEntries(brands.map(({ id, slug }) => [slug, id])),
        },
      };
      setDraft(next);
      onApply(next);
    },
  });

  function choose(
    map: "brandMap" | "categoryMap",
    key: string,
    ids: string[],
  ) {
    setDraft((current) => {
      const next = { ...current[map] };
      if (ids[0]) next[key] = ids[0];
      else delete next[key];
      return { ...current, [map]: next };
    });
  }

  return (
    <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <div>
        <h4 className="font-semibold text-amber-900">
          Eşleşmeyen marka ve kategoriler
        </h4>
        <p className="text-sm text-amber-900">
          Dosyadaki bu adlar sistemde yok. Karşılığını seçin; seçmedikleriniz
          hatalı satır olarak kalır.
        </p>
      </div>
      {missingBrands.length > 1 && can("brand.create") ? (
        <button
          type="button"
          disabled={busy || createAll.isPending}
          onClick={() => createAll.mutate()}
          className="rounded-md border border-[#16324f] bg-white px-4 py-2 text-sm text-[#16324f] disabled:opacity-40"
        >
          {createAll.isPending
            ? "Markalar açılıyor…"
            : `Eksik ${missingBrands.length} markanın hepsini aç`}
        </button>
      ) : null}
      <div className="grid max-h-[28rem] gap-3 overflow-y-auto md:grid-cols-2">
        {KINDS.flatMap(({ kind, list, map, label }) =>
          unmatched[list].map(({ key, name, rows }) => (
            <div
              key={`${kind}:${key}`}
              className="space-y-2 rounded-lg border border-amber-200 bg-white p-3"
            >
              <EntityPicker
                kind={kind}
                single
                label={`${label}: ${name || "(boş)"} · ${rows} satır`}
                value={draft[map][key] ? [draft[map][key]] : []}
                onChange={(ids) => choose(map, key, ids)}
              />
              {key && !draft[map][key] && can(`${kind}.create`) ? (
                <button
                  type="button"
                  disabled={create.isPending}
                  onClick={() => create.mutate({ kind, name, key })}
                  className="text-xs text-[#1b6b8f] underline disabled:opacity-40"
                >
                  “{name}” adıyla yeni {label.toLocaleLowerCase("tr-TR")} aç
                  {kind === "category" ? " (mağazada gizli)" : ""}
                </button>
              ) : null}
            </div>
          )),
        )}
      </div>
      {(create.error ?? createAll.error) ? (
        <p role="alert" className="text-sm text-red-700">
          {(create.error ?? createAll.error)?.message}
        </p>
      ) : null}
      <button
        type="button"
        disabled={busy || draft === options}
        onClick={() => onApply(draft)}
        className="rounded-md bg-[#16324f] px-4 py-2 text-sm text-white disabled:opacity-40"
      >
        {busy ? "Kontrol ediliyor…" : "Seçimleri uygula"}
      </button>
    </section>
  );
}
