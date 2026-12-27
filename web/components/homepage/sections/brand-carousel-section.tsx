import Link from "next/link";
import {
  columnStyle,
  SectionHeading,
} from "@/components/homepage/section-shell";
import { Carousel } from "@/components/ui/carousel";
import { SafeImage } from "@/components/ui/safe-image";
import type { HomepageSection } from "@/types/homepage";

export function BrandCarouselSection({
  section,
}: {
  section: HomepageSection<"BRAND">;
}) {
  const showName = section.config.showName ?? true;
  return (
    <>
      <SectionHeading section={section} href="/brands" />
      <Carousel
        label={section.title || "Markalar"}
        style={columnStyle(section.config, [8, 5, 3])}
      >
        {(section.data.brands ?? []).map((brand) => (
          <li key={brand.id}>
            <Link
              href={`/products?brand=${encodeURIComponent(brand.slug)}`}
              aria-label={`${brand.name} ürünleri`}
              className="group flex h-full flex-col items-center gap-2 text-center"
            >
              <span className="relative flex aspect-square w-full max-w-28 items-center justify-center overflow-hidden rounded-full border border-border bg-white p-3 text-sm font-bold text-primary-dark transition group-hover:border-primary group-hover:shadow-md">
                {brand.logo ? (
                  <SafeImage
                    src={brand.logo}
                    alt=""
                    fill
                    sizes="112px"
                    className="object-contain p-4"
                  />
                ) : (
                  <span className="line-clamp-2 break-words">{brand.name}</span>
                )}
              </span>
              {showName && brand.logo ? (
                <span className="line-clamp-1 text-xs font-medium text-text-secondary">
                  {brand.name}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </Carousel>
    </>
  );
}
