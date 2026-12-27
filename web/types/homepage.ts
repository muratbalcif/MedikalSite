import type { ProductListItem } from "@/types/api";

export type HomepageBanner = {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  mobileImageUrl: string | null;
  imageAlt: string | null;
  buttonText: string | null;
  href: string | null;
};

export type HomepagePromoItem = {
  title: string;
  description: string;
  image: string | null;
  icon: string | null;
  href: string | null;
};

export type HomepageCategory = {
  id: string;
  name: string;
  slug: string;
  image: string | null;
  icon: string | null;
  productCount?: number;
};

export type HomepageBrand = {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
};

type Columns = {
  columnsDesktop?: number;
  columnsTablet?: number;
  columnsMobile?: number;
};

/** Per-type config and data; the API validates and fills these (section-registry.ts there). */
export type SectionShapes = {
  HERO_BANNER: {
    config: {
      desktopImage?: string;
      mobileImage?: string;
      imageAlt?: string;
      buttonText?: string;
      buttonUrl?: string;
      showText?: boolean;
      autoplaySeconds?: number;
    };
    data: { banners?: HomepageBanner[] };
  };
  PROMO_BANNER: { config: Columns; data: { items?: HomepagePromoItem[] } };
  CATEGORY: { config: Columns; data: { categories?: HomepageCategory[] } };
  BRAND: {
    config: Columns & { showName?: boolean };
    data: { brands?: HomepageBrand[] };
  };
  PRODUCT: {
    config: Columns & {
      showPrice?: boolean;
      showAddToCart?: boolean;
      showFavorite?: boolean;
      viewAllText?: string;
    };
    data: {
      products?: ProductListItem[];
      href?: string | null;
      image?: string | null;
    };
  };
  EDITORIAL: {
    config: {
      html?: string;
      image?: string;
      imageAlt?: string;
      imagePosition?: "LEFT" | "RIGHT";
      buttonText?: string;
      buttonUrl?: string;
    };
    data: Record<string, never>;
  };
  TRUST: {
    config: Columns & {
      items?: { icon: string; title: string; description: string }[];
    };
    data: Record<string, never>;
  };
};

export type HomepageSection<
  K extends keyof SectionShapes = keyof SectionShapes,
> = {
  id: string;
  type: string;
  title: string | null;
  subtitle: string | null;
  showOnDesktop: boolean;
  showOnMobile: boolean;
  config: SectionShapes[K]["config"] & {
    background?: "NONE" | "SOFT" | "TINT";
  };
  data: SectionShapes[K]["data"];
};

export type HomepageSeo = {
  title: string;
  description: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
};

export type Homepage = { seo: HomepageSeo; sections: HomepageSection[] };

export type StorefrontSettings = {
  announcement: {
    isActive: boolean;
    items: { text: string; url: string; icon: string }[];
  };
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  footerText: string;
  instagram: string;
  facebook: string;
  youtube: string;
  x: string;
  legalPages: { slug: string; title: string }[];
};
