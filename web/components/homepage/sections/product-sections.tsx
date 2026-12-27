import Link from "next/link";
import type { ReactNode } from "react";
import {
  columnStyle,
  SectionHeading,
} from "@/components/homepage/section-shell";
import { Carousel } from "@/components/ui/carousel";
import { ProductCard } from "@/components/ui/product-card";
import { SafeImage } from "@/components/ui/safe-image";
import type { HomepageSection } from "@/types/homepage";

type Props = { section: HomepageSection<"PRODUCT"> };

function cards({ config, data }: Props["section"]) {
  return (data.products ?? []).map((product) => (
    <li key={product.id}>
      <ProductCard
        product={product}
        showPrice={config.showPrice}
        showAddToCart={config.showAddToCart}
        showFavorite={config.showFavorite}
      />
    </li>
  ));
}

/** Heading plus an optional tall image tile that takes one desktop column. */
function ProductShelf({
  section,
  children,
}: Props & { children: (style: React.CSSProperties) => ReactNode }) {
  const { config, data } = section;
  const columns = config.columnsDesktop ?? 5;
  const heading = (
    <SectionHeading
      section={section}
      href={data.href}
      action={config.viewAllText || undefined}
    />
  );
  if (!data.image) {
    return (
      <>
        {heading}
        {children(columnStyle(config))}
      </>
    );
  }
  return (
    <>
      {heading}
      <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,4fr)]">
        <Link
          href={data.href || "/products"}
          aria-label={section.title || "Ürünleri gör"}
          className="group relative hidden overflow-hidden rounded-xl bg-primary-soft lg:block"
        >
          <SafeImage
            src={data.image}
            alt=""
            fill
            sizes="20vw"
            className="object-cover transition duration-300 group-hover:scale-105"
          />
        </Link>
        <div className="min-w-0">
          {children(
            columnStyle({
              ...config,
              columnsDesktop: Math.max(1, columns - 1),
            }),
          )}
        </div>
      </div>
    </>
  );
}

export function ProductCarouselSection({ section }: Props) {
  return (
    <ProductShelf section={section}>
      {(style) => (
        <Carousel label={section.title || "Ürünler"} style={style}>
          {cards(section)}
        </Carousel>
      )}
    </ProductShelf>
  );
}

export function ProductGridSection({ section }: Props) {
  return (
    <ProductShelf section={section}>
      {(style) => (
        <ul className="cms-grid" style={style}>
          {cards(section)}
        </ul>
      )}
    </ProductShelf>
  );
}
