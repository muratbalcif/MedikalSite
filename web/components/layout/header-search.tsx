"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { SafeImage } from "@/components/ui/safe-image";
import { clientApiFetch } from "@/lib/api/client";
import { flattenCategories } from "@/lib/categories";
import { formatMoney } from "@/lib/money";
import { resolveProductImageSrc } from "@/lib/product-image";
import type { CategoryNode, Paginated, ProductListItem } from "@/types/api";

type Brand = { id: string; name: string; slug: string };

const lower = (value: string) => value.toLocaleLowerCase("tr-TR");

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-b border-border py-2 last:border-0">
      <p className="px-4 pb-1 text-xs font-bold uppercase tracking-wide text-muted">
        {title}
      </p>
      <ul>{children}</ul>
    </div>
  );
}

const row =
  "flex items-center gap-3 px-4 py-2 text-sm text-foreground hover:bg-primary-soft focus:bg-primary-soft focus:outline-none";

/** Site search with product, category and brand suggestions. */
export function HeaderSearch({ categories }: { categories: CategoryNode[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);
  useEffect(() => setOpen(false), [pathname]);

  const ready = term.length >= 2;
  const products = useQuery({
    queryKey: ["search-suggestions", term],
    queryFn: () =>
      clientApiFetch<Paginated<ProductListItem>>(
        `/products/search?q=${encodeURIComponent(term)}&limit=6`,
      ),
    enabled: ready,
    retry: false,
  });
  const brands = useQuery({
    queryKey: ["brands"],
    queryFn: () => clientApiFetch<Brand[]>("/brands"),
    enabled: ready,
    retry: false,
    staleTime: 5 * 60_000,
  });

  const matches = <T extends { name: string }>(items: T[]) =>
    items.filter((item) => lower(item.name).includes(lower(term))).slice(0, 4);
  const categoryHits = ready ? matches(flattenCategories(categories)) : [];
  const brandHits = ready ? matches(brands.data ?? []) : [];
  const productHits = products.data?.items ?? [];
  const searchHref = `/search?q=${encodeURIComponent(q.trim())}`;
  const nothing =
    !productHits.length && !categoryHits.length && !brandHits.length;

  return (
    <div
      className="relative w-full"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <form
        role="search"
        className="flex h-11 overflow-hidden rounded-full border-2 border-primary bg-white focus-within:ring-2 focus-within:ring-primary/25"
        onSubmit={(event) => {
          event.preventDefault();
          if (!q.trim()) return;
          setOpen(false);
          router.push(searchHref);
        }}
      >
        <label className="sr-only" htmlFor={id}>
          Ürün ara
        </label>
        <input
          id={id}
          type="search"
          name="q"
          value={q}
          autoComplete="off"
          placeholder="Ürün, kategori veya marka ara"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQ(event.target.value);
            setOpen(true);
          }}
          className="min-w-0 flex-1 bg-transparent px-5 text-base text-foreground placeholder:text-muted focus:outline-none md:text-sm"
        />
        <button
          type="submit"
          aria-label="Ara"
          className="flex w-14 items-center justify-center bg-primary text-white transition hover:bg-primary-dark"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
            className="h-5 w-5"
          >
            <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4" />
          </svg>
        </button>
      </form>

      {open && ready ? (
        <div className="absolute inset-x-0 top-full z-[60] mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-border bg-white shadow-xl">
          <p role="status" className="sr-only">
            {products.isFetching
              ? "Aranıyor"
              : `${productHits.length + categoryHits.length + brandHits.length} öneri`}
          </p>
          {categoryHits.length ? (
            <Group title="Kategoriler">
              {categoryHits.map((category) => (
                <li key={category.id}>
                  <Link href={`/categories/${category.slug}`} className={row}>
                    <Icon
                      name={category.icon ?? "tag"}
                      className="h-5 w-5 text-primary"
                    />
                    {category.name}
                  </Link>
                </li>
              ))}
            </Group>
          ) : null}
          {brandHits.length ? (
            <Group title="Markalar">
              {brandHits.map((brand) => (
                <li key={brand.id}>
                  <Link
                    href={`/products?brand=${encodeURIComponent(brand.slug)}`}
                    onClick={() => setOpen(false)}
                    className={row}
                  >
                    <Icon name="shield" className="h-5 w-5 text-primary" />
                    {brand.name}
                  </Link>
                </li>
              ))}
            </Group>
          ) : null}
          {productHits.length ? (
            <Group title="Ürünler">
              {productHits.map((product) => {
                const image =
                  product.images.find((entry) => entry.isPrimary) ??
                  product.images[0];
                return (
                  <li key={product.id}>
                    <Link href={`/products/${product.slug}`} className={row}>
                      <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface-secondary">
                        {image ? (
                          <SafeImage
                            src={resolveProductImageSrc(image.url)}
                            alt=""
                            fill
                            sizes="48px"
                            className="object-contain p-1"
                          />
                        ) : null}
                      </span>
                      <span className="line-clamp-2 min-w-0 flex-1">
                        {product.name}
                      </span>
                      {product.price ? (
                        <span className="shrink-0 font-bold text-primary-dark">
                          {formatMoney(
                            product.price.amount,
                            product.price.currency,
                          )}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </Group>
          ) : null}
          {products.isFetching ? (
            <p className="px-4 py-3 text-sm text-text-secondary">Aranıyor…</p>
          ) : products.isError ? (
            <p className="px-4 py-3 text-sm text-error">
              Öneriler yüklenemedi. Aramak için Enter’a basın.
            </p>
          ) : nothing ? (
            <p className="px-4 py-3 text-sm text-text-secondary">
              “{term}” için öneri bulunamadı.
            </p>
          ) : null}
          <Link
            href={searchHref}
            onClick={() => setOpen(false)}
            className="block bg-surface-secondary px-4 py-3 text-center text-sm font-bold text-primary hover:underline"
          >
            Tüm sonuçları gör
          </Link>
        </div>
      ) : null}
    </div>
  );
}
