"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { EntityPicker } from "@/components/storefront/entity-picker";
import {
  bulkPricingService,
  type BulkPriceInput,
  type BulkPricePreview,
} from "@/services/admin-api.service";

const field = "rounded border border-slate-300 px-3 py-2 text-sm";

/** Permanent retail price change for many products: preview first, then apply. */
export function BulkPriceForm({
  productIds,
}: {
  /** Fixed selection (product list); otherwise the admin picks the scope here. */
  productIds?: string[];
}) {
  const queryClient = useQueryClient();
  const [direction, setDirection] =
    useState<BulkPriceInput["direction"]>("INCREASE");
  const [mode, setMode] = useState<BulkPriceInput["mode"]>("PERCENT");
  const [value, setValue] = useState("");
  const [scope, setScope] = useState<BulkPriceInput["scope"]>("CATEGORY");
  const [picked, setPicked] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const input: BulkPriceInput = {
    direction,
    mode,
    value: value.trim().replace(",", "."),
    ...(productIds
      ? { scope: "PRODUCTS", productIds }
      : scope === "PRODUCTS"
        ? { scope, productIds: picked }
        : scope === "CATEGORY"
          ? { scope, categoryId: picked[0] }
          : scope === "BRAND"
            ? { scope, brandId: picked[0] }
            : { scope }),
  };
  const key = JSON.stringify(input);
  const ready =
    Number(input.value) > 0 && (productIds || scope === "ALL" || picked.length);

  const preview = useMutation({
    mutationFn: async (body: BulkPriceInput) => ({
      key: JSON.stringify(body),
      body,
      result: await bulkPricingService.preview(body),
    }),
  });
  const apply = useMutation({
    mutationFn: (request: { body: BulkPriceInput; fingerprint: string }) =>
      bulkPricingService.apply(request.body, request.fingerprint),
    onSuccess: ({ updated }) => {
      setDone(`${updated} ürünün fiyatı güncellendi.`);
      setValue("");
      preview.reset();
      for (const queryKey of [
        ["admin-products"],
        ["admin-product-prices"],
        ["admin-pricing-products"],
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
    // The result is unknown or outdated, so the old preview must not be reused.
    onError: () => preview.reset(),
  });

  // Only a preview of exactly what the form says now may be applied.
  const shown = preview.data?.key === key ? preview.data : null;
  const amount = input.value.replace(".", ",");
  const change = `${mode === "PERCENT" ? `%${amount}` : `${amount} TL`} ${direction === "INCREASE" ? "zam" : "indirim"}`;
  const error = apply.error ?? preview.error;

  return (
    <form
      className="space-y-4 rounded-xl border bg-white p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setDone(null);
        apply.reset();
        preview.mutate(input);
      }}
    >
      <p className="text-sm text-slate-600">
        Perakende fiyatı kalıcı olarak değiştirir. Kampanya, bayi, kurumsal ve
        müşteriye özel fiyatlar değişmez. Süreli ve üstü çizili indirim için{" "}
        <Link href="/campaigns" className="text-[#1b6b8f] underline">
          Kampanyalar
        </Link>
        ’ı kullanın.
      </p>

      <fieldset
        disabled={preview.isPending || apply.isPending}
        className="flex flex-wrap items-end gap-3"
      >
        <label className="grid gap-1 text-sm">
          İşlem
          <select
            className={field}
            value={direction}
            onChange={(e) =>
              setDirection(e.target.value as BulkPriceInput["direction"])
            }
          >
            <option value="INCREASE">Zam yap</option>
            <option value="DECREASE">İndirim yap</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Tür
          <select
            className={field}
            value={mode}
            onChange={(e) => setMode(e.target.value as BulkPriceInput["mode"])}
          >
            <option value="PERCENT">Yüzde (%)</option>
            <option value="AMOUNT">Tutar (TL)</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Değer
          <input
            required
            inputMode="decimal"
            pattern="\d{1,7}([.,]\d{1,2})?"
            title="Örn. 10 veya 12,50"
            placeholder="Örn. 10"
            className={`${field} w-28`}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {productIds ? (
          <p className="py-2 text-sm">{productIds.length} seçili ürün</p>
        ) : (
          <label className="grid gap-1 text-sm">
            Kapsam
            <select
              className={field}
              value={scope}
              onChange={(e) => {
                setScope(e.target.value as BulkPriceInput["scope"]);
                setPicked([]);
              }}
            >
              <option value="CATEGORY">Kategori (alt kategorilerle)</option>
              <option value="BRAND">Marka</option>
              <option value="PRODUCTS">Seçtiğim ürünler</option>
              <option value="ALL">Tüm ürünler</option>
            </select>
          </label>
        )}
        <button
          type="submit"
          disabled={!ready}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
        >
          {preview.isPending ? "Hesaplanıyor…" : "Önizle"}
        </button>
      </fieldset>

      {!productIds && scope !== "ALL" ? (
        <EntityPicker
          key={scope}
          kind={
            scope === "CATEGORY"
              ? "category"
              : scope === "BRAND"
                ? "brand"
                : "product"
          }
          label={
            scope === "CATEGORY"
              ? "Kategori"
              : scope === "BRAND"
                ? "Marka"
                : "Ürünler"
          }
          single={scope !== "PRODUCTS"}
          value={picked}
          onChange={setPicked}
        />
      ) : null}

      <div aria-live="polite" className="space-y-3 text-sm">
        {error ? <p className="text-red-700">{error.message}</p> : null}
        {done ? <p className="text-emerald-700">{done}</p> : null}
        {shown ? <Preview result={shown.result} /> : null}
      </div>

      {shown && shown.result.count > 0 ? (
        <button
          type="button"
          disabled={apply.isPending}
          className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50"
          onClick={() => {
            if (
              window.confirm(
                `${shown.result.count} ürüne ${change} uygulanacak. Fiyatlar hemen değişir. Devam edilsin mi?`,
              )
            ) {
              apply.mutate({
                body: shown.body,
                fingerprint: shown.result.fingerprint,
              });
            }
          }}
        >
          {apply.isPending
            ? "Uygulanıyor…"
            : `${shown.result.count} ürüne ${change} uygula`}
        </button>
      ) : null}
    </form>
  );
}

function Preview({ result }: { result: BulkPricePreview }) {
  return (
    <>
      <p>
        <strong>{result.count} ürünün</strong> fiyatı değişecek.
        {result.skipped > 0
          ? ` ${result.skipped} ürün, geçerli perakende fiyatı olmadığı veya fiyatı değişmediği için atlanacak.`
          : ""}
      </p>
      {result.onCampaign > 0 ? (
        <p className="text-amber-800">
          {result.onCampaign} ürün şu an kampanyada. Müşteri bu ürünlerde
          kampanya fiyatını görmeye devam eder; yüzdeli kampanyalar yeni fiyat
          üzerinden hesaplanır.
        </p>
      ) : null}
      {result.items.length > 0 ? (
        <div className="max-h-80 overflow-auto rounded border border-slate-200">
          <table className="min-w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Ürün</th>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2 text-right">Eski</th>
                <th className="px-3 py-2 text-right">Yeni</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((item) => (
                <tr key={item.productId} className="border-t border-slate-100">
                  <td className="px-3 py-1.5">{item.name}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{item.sku}</td>
                  <td className="px-3 py-1.5 text-right text-slate-500">
                    {item.oldPrice} ₺
                  </td>
                  <td className="px-3 py-1.5 text-right font-medium">
                    {item.newPrice} ₺
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {result.count > result.items.length ? (
        <p className="text-slate-500">
          İlk {result.items.length} ürün gösteriliyor.
        </p>
      ) : null}
    </>
  );
}
