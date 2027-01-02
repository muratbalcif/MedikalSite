"use client";

import { useMutation } from "@tanstack/react-query";
import {
  externalProductsService,
  type ExternalProduct,
} from "@/services/external-products.service";

const input =
  "block w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm";

/** Corrects a waiting candidate, or prices and publishes an imported one. */
export function ExternalRowForm({
  row,
  onDone,
}: {
  row: ExternalProduct;
  onDone: () => void;
}) {
  const product = row.importStatus === "IMPORTED" ? row.importedProduct : null;
  const hidden = product
    ? [
        product.category.active ? null : `${product.category.name} kategorisi`,
        product.brand.active ? null : `${product.brand.name} markası`,
      ].filter(Boolean)
    : [];
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const text = (name: string) => String(form.get(name) ?? "").trim();
      return product
        ? externalProductsService.approve(row.id, {
            price: text("price").replace(",", "."),
            stock: Number(text("stock")),
            publishCatalog: form.has("publishCatalog"),
          })
        : externalProductsService.update(row.id, {
            name: text("name"),
            brand: text("brand"),
            category: text("category"),
            sku: text("sku"),
          });
    },
    onSuccess: onDone,
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      <div className="grid gap-3 md:grid-cols-4">
        {product ? (
          <>
            <label className="text-sm">
              Satış fiyatı (TL, KDV dahil)
              <input
                name="price"
                required
                inputMode="decimal"
                pattern="\d{1,10}([.,]\d{1,2})?"
                title="Örn. 149,90"
                className={input}
              />
            </label>
            <label className="text-sm">
              Stok
              <input
                name="stock"
                type="number"
                required
                min={0}
                max={1000000}
                defaultValue={0}
                className={input}
              />
            </label>
          </>
        ) : (
          (
            [
              ["name", "Ürün adı", row.name, 200],
              ["brand", "Marka", row.brand, 120],
              ["category", "Kategori (Ana > Alt)", row.category, 300],
              ["sku", "Ürün kodu", row.sku, 64],
            ] as const
          ).map(([name, label, value, maxLength]) => (
            <label key={name} className="text-sm">
              {label}
              <input
                name={name}
                required={name !== "sku"}
                maxLength={maxLength}
                defaultValue={value ?? ""}
                className={input}
              />
            </label>
          ))
        )}
      </div>
      {hidden.length ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="publishCatalog" required />
          {hidden.join(" ve ")} şu an gizli; ürünle birlikte görünür yap
        </label>
      ) : null}
      {save.error ? (
        <p role="alert" className="text-sm text-red-700">
          {save.error.message}
        </p>
      ) : null}
      <button
        className="rounded bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50"
        disabled={save.isPending}
      >
        {save.isPending
          ? "Kaydediliyor…"
          : product
            ? "Onayla ve satışa aç"
            : "Kaydet"}
      </button>
    </form>
  );
}
