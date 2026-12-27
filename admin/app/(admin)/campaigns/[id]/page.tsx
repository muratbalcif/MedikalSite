"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { campaignTypeLabel } from "@/lib/enum-labels";
import { ModulePage } from "@/components/auth/module-page";
import { usePermissions } from "@/hooks/use-permissions";
import { CampaignForm } from "@/components/storefront/campaign-form";
import { EntityPicker } from "@/components/storefront/entity-picker";
import { TextField } from "@/components/storefront/section-fields";
import { campaignsService } from "@/services/admin-api.service";

const DISCOUNT: Record<string, { field: string; label: string }> = {
  PERCENTAGE: { field: "discountPercentage", label: "İndirim (%)" },
  FIXED_AMOUNT: { field: "discountAmount", label: "İndirim tutarı (₺)" },
  SPECIAL_PRICE: { field: "specialPrice", label: "Özel fiyat (₺)" },
};

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can("campaign.update");
  const [productIds, setProductIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [discount, setDiscount] = useState("10");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const campaign = useQuery({
    queryKey: ["admin-campaign", id],
    queryFn: () => campaignsService.get(id),
  });
  const products = useQuery({
    queryKey: ["admin-campaign-products", id],
    queryFn: () => campaignsService.listProducts(id),
  });

  const toggle = useMutation({
    mutationFn: (active: boolean) => campaignsService.update(id, { active }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-campaign", id] }),
  });

  const add = useMutation({
    mutationFn: async () => {
      const type = campaign.data?.type ?? "PERCENTAGE";
      const offer = {
        [DISCOUNT[type]!.field]: discount.trim().replace(",", "."),
      };
      let added = 0;
      for (const categoryId of categoryIds) {
        added += (
          await campaignsService.addCategory(id, { categoryId, ...offer })
        ).added;
      }
      const existing = new Set(products.data?.map((row) => row.productId));
      for (const productId of productIds) {
        if (existing.has(productId)) continue;
        await campaignsService.addProduct(id, { productId, ...offer });
        added += 1;
      }
      return added;
    },
    onMutate: () => setMessage(null),
    onSuccess: (added) => {
      setProductIds([]);
      setCategoryIds([]);
      setMessage(`${added} ürün kampanyaya eklendi.`);
    },
    // Part of the list may have been stored before an error.
    onSettled: () =>
      void queryClient.invalidateQueries({
        queryKey: ["admin-campaign-products", id],
      }),
  });

  const removeProduct = useMutation({
    mutationFn: (pid: string) => campaignsService.removeProduct(id, pid),
    onSuccess: () =>
      void queryClient.invalidateQueries({
        queryKey: ["admin-campaign-products", id],
      }),
  });

  if (campaign.isLoading || !campaign.data) {
    return (
      <ModulePage permission="campaign.read">
        <p>Yükleniyor…</p>
      </ModulePage>
    );
  }

  const c = campaign.data;

  return (
    <ModulePage permission="campaign.read">
      <div className="space-y-6">
        <Link href="/campaigns" className="text-sm text-[#1b6b8f] underline">
          ← Kampanyalar
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold">
              {c.name}
            </h2>
            <p className="text-sm text-slate-500">
              {campaignTypeLabel(c.type)} · öncelik {c.priority} · {c.slug}
            </p>
          </div>
          {canEdit ? (
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-md border px-3 py-2 text-sm"
                onClick={() => setEditing((value) => !value)}
              >
                {editing ? "Düzenlemeyi kapat" : "Bilgileri düzenle"}
              </button>
              <button
                type="button"
                className="rounded-md border px-3 py-2 text-sm"
                disabled={toggle.isPending}
                onClick={() => toggle.mutate(!c.active)}
              >
                {c.active ? "Pasifleştir" : "Aktifleştir"}
              </button>
            </div>
          ) : null}
        </div>

        {editing ? (
          <CampaignForm
            campaign={c}
            onSaved={() => {
              setEditing(false);
              void queryClient.invalidateQueries({
                queryKey: ["admin-campaign", id],
              });
            }}
          />
        ) : (
          <p className="text-sm text-slate-600">{c.description}</p>
        )}

        <section className="space-y-3 rounded-xl border bg-white p-4">
          <h3 className="font-semibold">Ürünler</h3>
          {canEdit ? (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <EntityPicker
                kind="product"
                label="Eklenecek ürünler"
                value={productIds}
                onChange={setProductIds}
              />
              <EntityPicker
                kind="category"
                label="Eklenecek kategoriler"
                help="Kategorideki ve alt kategorilerindeki aktif ürünler şimdi eklenir. Sonradan açılan ürünler kendiliğinden eklenmez."
                value={categoryIds}
                onChange={setCategoryIds}
              />
              <TextField
                label={DISCOUNT[c.type]?.label ?? "Değer"}
                value={discount}
                onChange={setDiscount}
              />
              <button
                type="button"
                className="self-end rounded-md bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50"
                disabled={
                  add.isPending || !(productIds.length || categoryIds.length)
                }
                onClick={() => add.mutate()}
              >
                {add.isPending ? "Ekleniyor…" : "Kampanyaya ekle"}
              </button>
            </div>
          ) : null}
          {message ? (
            <p role="status" className="text-sm text-emerald-700">
              {message}
            </p>
          ) : null}
          {add.error || removeProduct.error || toggle.error ? (
            <p role="alert" className="text-sm text-red-700">
              {(add.error ?? removeProduct.error ?? toggle.error)?.message}
            </p>
          ) : null}
          <ul className="divide-y text-sm">
            {(products.data ?? []).map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between py-2"
              >
                <span>
                  {row.product?.sku} — {row.product?.name}
                  {row.discountPercentage
                    ? ` (%${row.discountPercentage})`
                    : row.discountAmount
                      ? ` (−${row.discountAmount} ₺)`
                      : row.specialPrice
                        ? ` (${row.specialPrice} ₺)`
                        : ""}
                </span>
                {canEdit ? (
                  <button
                    type="button"
                    className="text-red-700 underline"
                    onClick={() => removeProduct.mutate(row.productId)}
                  >
                    Çıkar
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ModulePage>
  );
}
