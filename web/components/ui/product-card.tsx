import Link from "next/link";
import { AddToCartButton } from "@/components/product/add-to-cart-button";
import { FavoriteButton } from "@/components/product/favorite-button";
import { Badge } from "@/components/ui/badge";
import { Price } from "@/components/ui/price";
import { SafeImage } from "@/components/ui/safe-image";
import { resolveProductImageSrc } from "@/lib/product-image";
import type { ProductListItem } from "@/types/api";

export function ProductCard({
  product,
  showPrice = true,
  showAddToCart = true,
  showFavorite = true,
}: {
  product: ProductListItem;
  showPrice?: boolean;
  showAddToCart?: boolean;
  showFavorite?: boolean;
}) {
  // Rounded for display only; the percentage itself comes from the pricing API.
  const discount = Math.round(Number(product.price?.discountPercentage ?? 0));
  const image = product.images.find((i) => i.isPrimary) ?? product.images[0];
  const inStock = Boolean(product.stock?.available);
  const imageSrc = resolveProductImageSrc(image?.url);
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface transition hover:border-primary/40 hover:shadow-[0_8px_24px_rgba(15,23,42,0.10)]">
      <Link
        href={`/products/${product.slug}`}
        className="relative block aspect-square bg-surface-secondary"
      >
        {image ? (
          <SafeImage
            src={imageSrc}
            alt={image.alt ?? product.name}
            fill
            sizes="(max-width:768px) 50vw, (max-width:1024px) 33vw, 20vw"
            className="object-contain p-5 transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted">
            Görsel yok
          </div>
        )}
        <span className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {showPrice && discount > 0 ? (
            <span className="rounded-full bg-badge-red px-2.5 py-0.5 text-xs font-bold text-white">
              %{discount} indirim
            </span>
          ) : null}
          {product.onCampaign ? <Badge tone="accent">Kampanya</Badge> : null}
          {product.isNew ? <Badge tone="success">Yeni</Badge> : null}
        </span>
      </Link>
      {showFavorite ? (
        <FavoriteButton productId={product.id} productSlug={product.slug} />
      ) : null}
      <div className="flex flex-1 flex-col gap-1.5 p-3 md:p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          {product.brand.name}
        </p>
        <Link
          href={`/products/${product.slug}`}
          className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold text-foreground hover:text-primary"
        >
          {product.name}
        </Link>
        {!showPrice ? null : product.price ? (
          <Price
            amount={product.price.amount}
            currency={product.price.currency}
            compareAt={product.compareAtPrice?.amount}
          />
        ) : (
          <p className="text-sm text-text-secondary">Fiyat için giriş yapın</p>
        )}
        <p
          className={
            inStock
              ? "text-xs font-medium text-success"
              : "text-xs font-medium text-error"
          }
        >
          {inStock ? `Stokta (${product.stock?.quantity})` : "Stokta yok"}
        </p>
        {showAddToCart ? (
          <AddToCartButton
            className="mt-auto pt-1"
            productId={product.id}
            productSlug={product.slug}
            available={inStock}
          />
        ) : null}
      </div>
    </article>
  );
}

export function ProductGrid({ products }: { products: ProductListItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 md:gap-5">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}
