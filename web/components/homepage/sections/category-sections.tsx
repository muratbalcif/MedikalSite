import Link from "next/link";
import {
  columnStyle,
  SectionHeading,
} from "@/components/homepage/section-shell";
import { Carousel } from "@/components/ui/carousel";
import { Icon } from "@/components/ui/icon";
import { SafeImage } from "@/components/ui/safe-image";
import type { HomepageCategory, HomepageSection } from "@/types/homepage";

type Props = { section: HomepageSection<"CATEGORY"> };

function CategoryCard({ category }: { category: HomepageCategory }) {
  return (
    <Link
      href={`/categories/${category.slug}`}
      className="group flex h-full flex-col items-center gap-3 rounded-xl border border-border bg-white p-3 text-center transition hover:border-primary hover:shadow-md"
    >
      <span className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg bg-primary-soft text-primary">
        {category.image ? (
          <SafeImage
            src={category.image}
            alt=""
            fill
            sizes="(max-width:768px) 50vw, (max-width:1024px) 33vw, 20vw"
            className="object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <Icon name={category.icon} className="h-12 w-12" />
        )}
      </span>
      <span className="line-clamp-2 text-sm font-semibold text-foreground group-hover:text-primary">
        {category.name}
        {category.productCount !== undefined ? (
          <span className="block text-xs font-normal text-text-secondary">
            {category.productCount} ürün
          </span>
        ) : null}
      </span>
    </Link>
  );
}

export function CategoryGridSection({ section }: Props) {
  return (
    <>
      <SectionHeading section={section} href="/categories" />
      <ul className="cms-grid" style={columnStyle(section.config)}>
        {(section.data.categories ?? []).map((category) => (
          <li key={category.id}>
            <CategoryCard category={category} />
          </li>
        ))}
      </ul>
    </>
  );
}

export function CategoryCarouselSection({ section }: Props) {
  return (
    <>
      <SectionHeading section={section} href="/categories" />
      <Carousel
        label={section.title || "Kategoriler"}
        style={columnStyle(section.config, [6, 3, 2])}
      >
        {(section.data.categories ?? []).map((category) => (
          <li key={category.id}>
            <CategoryCard category={category} />
          </li>
        ))}
      </Carousel>
    </>
  );
}
