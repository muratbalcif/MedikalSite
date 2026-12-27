import type { ComponentType } from "react";
import { BrandCarouselSection } from "@/components/homepage/sections/brand-carousel-section";
import {
  CategoryCarouselSection,
  CategoryGridSection,
} from "@/components/homepage/sections/category-sections";
import {
  EditorialContentSection,
  TrustFeaturesSection,
} from "@/components/homepage/sections/content-sections";
import { HeroBannerSection } from "@/components/homepage/sections/hero-banner-section";
import {
  ProductCarouselSection,
  ProductGridSection,
} from "@/components/homepage/sections/product-sections";
import { PromoBannerSection } from "@/components/homepage/sections/promo-banner-section";
import type { HomepageSection, SectionShapes } from "@/types/homepage";

type Definition = {
  Component: ComponentType<{ section: HomepageSection }>;
  /** Nothing to show: visitors skip the section, the admin preview says why. */
  isEmpty: (section: HomepageSection) => boolean;
};

/** The section type decides its shape, so each entry narrows it exactly once here. */
function define<K extends keyof SectionShapes>(
  Component: ComponentType<{ section: HomepageSection<K> }>,
  isEmpty: (section: HomepageSection<K>) => boolean,
): Definition {
  return { Component, isEmpty } as unknown as Definition;
}

const productCarousel = define<"PRODUCT">(
  ProductCarouselSection,
  ({ data }) => !data.products?.length,
);

const REGISTRY: Record<string, Definition> = {
  HERO_BANNER: define<"HERO_BANNER">(
    HeroBannerSection,
    ({ title, config, data }) =>
      !data.banners?.length && !title && !config.desktopImage,
  ),
  PROMO_BANNER: define<"PROMO_BANNER">(
    PromoBannerSection,
    ({ data }) => !data.items?.length,
  ),
  CATEGORY_GRID: define<"CATEGORY">(
    CategoryGridSection,
    ({ data }) => !data.categories?.length,
  ),
  CATEGORY_CAROUSEL: define<"CATEGORY">(
    CategoryCarouselSection,
    ({ data }) => !data.categories?.length,
  ),
  BRAND_CAROUSEL: define<"BRAND">(
    BrandCarouselSection,
    ({ data }) => !data.brands?.length,
  ),
  PRODUCT_CAROUSEL: productCarousel,
  PRODUCT_GRID: define<"PRODUCT">(
    ProductGridSection,
    ({ data }) => !data.products?.length,
  ),
  FEATURED_PRODUCTS: productCarousel,
  NEW_ARRIVALS: productCarousel,
  BEST_SELLERS: productCarousel,
  CAMPAIGN_PRODUCTS: productCarousel,
  EDITORIAL_CONTENT: define<"EDITORIAL">(
    EditorialContentSection,
    ({ title, config }) => !title && !config.html && !config.image,
  ),
  TRUST_FEATURES: define<"TRUST">(
    TrustFeaturesSection,
    ({ config }) => !config.items?.length,
  ),
  HTML_CONTENT: define<"EDITORIAL">(
    EditorialContentSection,
    ({ title, config }) => !title && !config.html,
  ),
};

export function getSectionDefinition(type: string): Definition | undefined {
  return Object.hasOwn(REGISTRY, type) ? REGISTRY[type] : undefined;
}
