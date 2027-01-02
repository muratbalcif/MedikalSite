"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { EntityPicker } from "@/components/storefront/entity-picker";
import { usePermissions } from "@/hooks/use-permissions";
import {
  catalogService,
  inventoryService,
  type StockOperation,
  type WebPublishResult,
} from "@/services/admin-api.service";
import { WebPublishResultList } from "./web-publish-result";

const ACTIONS = [
  { id: "web", label: "Web mağazası", permission: "product.update" },
  { id: "pos", label: "POS satışı", permission: "product.update" },
  { id: "category", label: "Kategori", permission: "product.update" },
  { id: "brand", label: "Marka", permission: "product.update" },
  { id: "stock", label: "Stok", permission: "stock.update" },
  { id: "seo", label: "SEO metinleri", permission: "product.update" },
] as const;

type Result = {
  message?: string;
  web?: { result: WebPublishResult; published: boolean; checkOnly: boolean };
};

const input = "rounded-md border border-slate-300 px-3 py-2 text-sm";

export function BulkEditForm({ productIds }: { productIds: string[] }) {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const actions = ACTIONS.filter((action) => can(action.permission));
  const [action, setAction] = useState(actions[0]?.id);
  const [enabled, setEnabled] = useState(true);
  const [target, setTarget] = useState<string[]>([]);
  const [operation, setOperation] = useState<StockOperation>("INCREASE");
  const [quantity, setQuantity] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [overwrite, setOverwrite] = useState(false);

  const save = useMutation({
    mutationFn: async (checkOnly: boolean): Promise<Result> => {
      if (action === "web") {
        const result = await catalogService.bulkWeb(
          productIds,
          enabled,
          checkOnly,
        );
        return { web: { result, published: enabled, checkOnly } };
      }
      if (action === "stock") {
        const { updated, failed } = await inventoryService.bulk({
          productIds,
          operation,
          quantity: Number(quantity),
          note: "Toplu düzenleme",
        });
        return {
          message: failed.length
            ? `${updated} ürünün stoğu değişti, ${failed.length} ürün değişmedi: yeni stok sıfırın veya siparişlere ayrılan miktarın altına düşüyor.`
            : `${updated} ürünün stoğu değişti.`,
        };
      }
      const { updated } = await catalogService.bulkEdit({
        productIds,
        ...(action === "pos" ? { posEnabled: enabled } : {}),
        ...(action === "category" ? { categoryId: target[0] } : {}),
        ...(action === "brand" ? { brandId: target[0] } : {}),
        ...(action === "seo"
          ? {
              seo: {
                title: title.trim() || undefined,
                description: description.trim() || undefined,
                overwrite,
              },
            }
          : {}),
      });
      return { message: `${updated} ürün güncellendi.` };
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["admin-products"] }),
  });

  const needsTarget = action === "category" || action === "brand";

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(false);
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-medium text-slate-700">
            Değiştirilecek alan
          </span>
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value as typeof action);
              setTarget([]);
              save.reset();
            }}
            className={input}
          >
            {actions.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>

        {action === "web" || action === "pos" ? (
          <label className="text-sm">
            <span className="mb-1 block font-medium text-slate-700">Durum</span>
            <select
              value={String(enabled)}
              onChange={(e) => setEnabled(e.target.value === "true")}
              className={input}
            >
              <option value="true">
                {action === "web" ? "Yayınla" : "Satışa aç"}
              </option>
              <option value="false">
                {action === "web" ? "Yayından kaldır" : "Satışa kapat"}
              </option>
            </select>
          </label>
        ) : null}

        {action === "stock" ? (
          <>
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-700">
                İşlem
              </span>
              <select
                value={operation}
                onChange={(e) => setOperation(e.target.value as StockOperation)}
                className={input}
              >
                <option value="INCREASE">Artır</option>
                <option value="DECREASE">Azalt</option>
                <option value="SET">Eşitle</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-700">
                Miktar
              </span>
              <input
                type="number"
                required
                min={operation === "SET" ? 0 : 1}
                max={1_000_000}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className={`w-28 ${input}`}
              />
            </label>
          </>
        ) : null}
      </div>

      {needsTarget ? (
        <EntityPicker
          key={action}
          kind={action === "brand" ? "brand" : "category"}
          single
          label={action === "brand" ? "Yeni marka" : "Yeni kategori"}
          value={target}
          onChange={setTarget}
        />
      ) : null}

      {action === "seo" ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Kullanılabilir alanlar: {"{ad} {marka} {kategori} {kod}"}. Boş
            bırakırsanız ürün adı ve ürün açıklaması kullanılır.
          </p>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              SEO başlığı
            </span>
            <input
              value={title}
              maxLength={200}
              placeholder="{ad} | {marka}"
              onChange={(e) => setTitle(e.target.value)}
              className={`w-full ${input}`}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              SEO açıklaması
            </span>
            <input
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
              className={`w-full ${input}`}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.target.checked)}
            />
            Dolu SEO metinlerinin de üzerine yaz
          </label>
        </div>
      ) : null}

      {action === "web" && enabled ? (
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate(true)}
          className="mr-2 rounded-md border border-[#16324f] px-4 py-2 text-sm text-[#16324f] disabled:opacity-40"
        >
          Önce kontrol et
        </button>
      ) : null}
      <button
        disabled={save.isPending || (needsTarget && !target.length)}
        className="rounded-md bg-[#16324f] px-4 py-2 text-sm text-white disabled:opacity-40"
      >
        {save.isPending
          ? "Uygulanıyor…"
          : `${productIds.length} ürüne uygula`}
      </button>

      {save.error ? (
        <p role="alert" className="text-sm text-red-700">
          {save.error.message}
        </p>
      ) : null}
      {save.data?.message ? (
        <p role="status" className="text-sm">
          {save.data.message}
        </p>
      ) : null}
      {save.data?.web ? <WebPublishResultList {...save.data.web} /> : null}
    </form>
  );
}
