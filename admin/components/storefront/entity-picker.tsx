"use client";

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import type { EntityKind } from "@/lib/homepage-sections";
import { fetchAllPages, moveItem } from "@/lib/list";
import {
  bannersService,
  campaignsService,
  catalogService,
  type AdminProduct,
} from "@/services/admin-api.service";

type Option = { id: string; label: string; active: boolean };

const productOption = (product: AdminProduct): Option => ({
  id: product.id,
  label: `${product.name} (${product.sku})`,
  active: product.active,
});

/** Everything except products is small enough to load once and filter here. */
const LOADERS: Record<
  Exclude<EntityKind, "product">,
  () => Promise<Option[]>
> = {
  category: async () => {
    const rows = await fetchAllPages(catalogService.listCategories);
    const names = new Map(rows.map((row) => [row.id, row.name]));
    return rows.map((row) => {
      const parent = row.parentId ? names.get(row.parentId) : null;
      return {
        id: row.id,
        label: parent ? `${parent} › ${row.name}` : row.name,
        active: row.active,
      };
    });
  },
  brand: async () =>
    (await fetchAllPages(catalogService.listBrands)).map((row) => ({
      id: row.id,
      label: row.name,
      active: row.active,
    })),
  banner: async () =>
    (await bannersService.list()).map((row) => ({
      id: row.id,
      label: row.name || row.title,
      active: row.active,
    })),
  campaign: async () =>
    (await campaignsService.list()).map((row) => ({
      id: row.id,
      label: row.name,
      active: row.active,
    })),
};

function useOptions(kind: EntityKind, search: string) {
  const isProduct = kind === "product";
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const products = useQuery({
    queryKey: ["picker", "product-search", term],
    queryFn: async () =>
      (
        await catalogService.listProducts(1, 20, {
          search: term || undefined,
          active: true,
        })
      ).items.map(productOption),
    enabled: isProduct,
  });
  const others = useQuery({
    queryKey: ["picker", kind],
    queryFn: () => (isProduct ? Promise.resolve([]) : LOADERS[kind]()),
    enabled: !isProduct,
  });
  if (isProduct) return { ...products, options: products.data ?? [] };
  const needle = search.trim().toLocaleLowerCase("tr-TR");
  return {
    ...others,
    options: (others.data ?? []).filter((option) =>
      option.label.toLocaleLowerCase("tr-TR").includes(needle),
    ),
  };
}

function useSelected(kind: EntityKind, ids: string[]): Map<string, Option> {
  const isProduct = kind === "product";
  const all = useQuery({
    queryKey: ["picker", kind],
    queryFn: () => (isProduct ? Promise.resolve([]) : LOADERS[kind]()),
    enabled: !isProduct && ids.length > 0,
  });
  const products = useQueries({
    queries: (isProduct ? ids : []).map((id) => ({
      queryKey: ["picker", "product", id],
      queryFn: async () => productOption(await catalogService.getProduct(id)),
      staleTime: 5 * 60_000,
    })),
  });
  const found = isProduct
    ? products.flatMap((query) => query.data ?? [])
    : (all.data ?? []);
  return new Map(found.map((option) => [option.id, option]));
}

export function EntityPicker({
  kind,
  label,
  value,
  onChange,
  single = false,
  help,
}: {
  kind: EntityKind;
  label: string;
  value: string[];
  onChange: (ids: string[]) => void;
  single?: boolean;
  help?: string;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { options, isLoading, error } = useOptions(kind, search);
  const selected = useSelected(kind, value);
  const small =
    "rounded border border-slate-200 px-1.5 text-xs disabled:opacity-30";

  function toggle(option: Option) {
    // Known already, so the selected list does not have to fetch it again.
    if (kind === "product") {
      queryClient.setQueryData(["picker", "product", option.id], option);
    }
    if (single) {
      onChange([option.id]);
      setOpen(false);
      return;
    }
    onChange(
      value.includes(option.id)
        ? value.filter((entry) => entry !== option.id)
        : [...value, option.id],
    );
  }

  return (
    <div className="space-y-1.5 text-sm">
      <p id={id} className="font-medium text-slate-700">
        {label}
        {!single && value.length ? (
          <span className="font-normal text-slate-500">
            {" "}
            · {value.length} seçili
          </span>
        ) : null}
      </p>
      {value.length ? (
        <ol className="divide-y rounded border border-slate-200 bg-white">
          {value.map((entry, index) => {
            const name = selected.get(entry)?.label ?? "Yükleniyor…";
            return (
              <li key={entry} className="flex items-center gap-1 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate text-xs" title={name}>
                  {name}
                  {selected.get(entry)?.active === false ? (
                    <span className="text-amber-700"> (pasif)</span>
                  ) : null}
                </span>
                {!single ? (
                  <>
                    <button
                      type="button"
                      className={small}
                      aria-label={`${name}: yukarı taşı`}
                      disabled={index === 0}
                      onClick={() =>
                        onChange(moveItem(value, index, index - 1))
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={small}
                      aria-label={`${name}: aşağı taşı`}
                      disabled={index === value.length - 1}
                      onClick={() =>
                        onChange(moveItem(value, index, index + 1))
                      }
                    >
                      ↓
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className={`${small} text-red-700`}
                  aria-label={`${name}: çıkar`}
                  onClick={() =>
                    onChange(value.filter((other) => other !== entry))
                  }
                >
                  ×
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}
      {open ? (
        <div className="rounded border border-slate-300 bg-white">
          <div className="flex gap-1 border-b p-1.5">
            <input
              autoFocus
              type="search"
              aria-label={`${label}: ara`}
              placeholder={
                kind === "product" ? "Ürün adı, SKU veya barkod" : "Ara"
              }
              className="min-w-0 flex-1 rounded border px-2 py-1 text-xs"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
            <button
              type="button"
              className="rounded bg-slate-100 px-2 text-xs"
              onClick={() => setOpen(false)}
            >
              Bitti
            </button>
          </div>
          <ul aria-labelledby={id} className="max-h-56 overflow-y-auto py-1">
            {options.map((option) => (
              <li key={option.id}>
                <label className="flex cursor-pointer items-center gap-2 px-2 py-1 text-xs hover:bg-slate-50">
                  <input
                    type={single ? "radio" : "checkbox"}
                    checked={value.includes(option.id)}
                    onChange={() => toggle(option)}
                  />
                  <span className="min-w-0 flex-1">{option.label}</span>
                  {!option.active ? (
                    <span className="text-amber-700">pasif</span>
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
          {error ? (
            <p role="alert" className="p-2 text-xs text-red-700">
              Liste alınamadı: {error.message}
            </p>
          ) : isLoading ? (
            <p className="p-2 text-xs text-slate-500">Yükleniyor…</p>
          ) : options.length === 0 ? (
            <p className="p-2 text-xs text-slate-500">Kayıt bulunamadı.</p>
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
          onClick={() => setOpen(true)}
        >
          {single ? (value.length ? "Değiştir" : "Seç") : "Ekle / çıkar"}
        </button>
      )}
      {help ? <p className="text-xs text-slate-500">{help}</p> : null}
    </div>
  );
}
