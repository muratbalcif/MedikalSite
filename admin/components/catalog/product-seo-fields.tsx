"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { SITE_URL } from "@/lib/site-url";
import { catalogService } from "@/services/admin-api.service";

type Seo = { slug: string; metaTitle: string; metaDescription: string };

const input = "mt-1 w-full rounded-md border px-3 py-2";

/** Web address, search title and description, with a preview of the address. */
export function ProductSeoFields({
  productId,
  name,
  savedSlug,
  published,
  value,
  onChange,
}: {
  productId: string;
  name: string;
  savedSlug: string;
  published: boolean;
  value: Seo;
  onChange: (change: Partial<Seo>) => void;
}) {
  const changed = value.slug !== savedSlug;
  const check = useQuery({
    queryKey: ["product-slug", productId, value.slug],
    // Waits for a pause in typing; a newer key cancels this one.
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      signal.throwIfAborted();
      return catalogService.checkSlug(value.slug, productId);
    },
    enabled: changed && value.slug.trim() !== "",
  });
  const generate = useMutation({
    mutationFn: () => catalogService.checkSlug(name, productId),
    onSuccess: ({ slug }) => onChange({ slug }),
  });
  const error = check.error ?? generate.error;

  return (
    <div className="space-y-3 text-sm">
      <div>
        <label className="block">
          Ürün adresi (slug)
          <input
            className={input}
            maxLength={220}
            value={value.slug}
            aria-describedby="slug-info"
            onChange={(e) => onChange({ slug: e.target.value })}
          />
        </label>
        <div id="slug-info" aria-live="polite" className="mt-1 space-y-1">
          <p className="break-all text-slate-500">
            {SITE_URL}/products/{value.slug}
          </p>
          {changed && check.data ? (
            check.data.available ? (
              <p className="text-emerald-700">Bu adres kullanılabilir.</p>
            ) : (
              <p className="text-amber-900">
                Bu adres geçersiz veya başka bir üründe kullanılıyor.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => onChange({ slug: check.data.slug })}
                >
                  {check.data.slug} kullan
                </button>
              </p>
            )
          ) : null}
          {changed && published ? (
            <p className="text-amber-900">
              Ürün yayında: kaydedince eski adres çalışmaz.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-red-700">
              {error.message}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={!name.trim() || generate.isPending}
          onClick={() => generate.mutate()}
          className="mt-1 text-[#1b6b8f] underline disabled:opacity-40"
        >
          Ürün adından oluştur
        </button>
      </div>
      <label className="block">
        SEO başlığı
        <input
          className={input}
          maxLength={200}
          value={value.metaTitle}
          onChange={(e) => onChange({ metaTitle: e.target.value })}
        />
        <span className="text-xs text-slate-500">
          {value.metaTitle.length} karakter (önerilen en çok 60)
        </span>
      </label>
      <label className="block">
        SEO açıklaması
        <textarea
          className={input}
          rows={3}
          maxLength={500}
          value={value.metaDescription}
          onChange={(e) => onChange({ metaDescription: e.target.value })}
        />
        <span className="text-xs text-slate-500">
          {value.metaDescription.length} karakter (önerilen en çok 160)
        </span>
      </label>
    </div>
  );
}
