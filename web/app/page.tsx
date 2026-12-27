import type { Metadata } from "next";
import { HomepageRenderer } from "@/components/homepage/homepage-renderer";
import { EmptyState } from "@/components/ui/empty-state";
import { getHomepage } from "@/services/homepage.service";

// Prices depend on the visitor, so the page is never prerendered at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getHomepage()
    .then((homepage) => homepage.seo)
    .catch(() => null);
  const title = seo?.title || "Ana Sayfa";
  const description = seo?.description || undefined;
  return {
    title: seo?.title ? { absolute: seo.title } : title,
    description,
    alternates: { canonical: seo?.canonicalUrl || "/" },
    openGraph: {
      type: "website",
      locale: "tr_TR",
      url: "/",
      title: seo?.ogTitle || title,
      description: seo?.ogDescription || description,
      images: seo?.ogImage ? [seo.ogImage] : undefined,
    },
  };
}

export default async function HomePage() {
  const homepage = await getHomepage().catch((error: unknown) => {
    console.error("Homepage could not be loaded", error);
    return null;
  });

  if (!homepage) {
    return (
      <EmptyState
        title="ANAMUR ACİL MEDİKAL vitrini şu anda yüklenemiyor"
        description="Lütfen birazdan tekrar deneyin. Bu sırada ürün kataloğuna göz atabilirsiniz."
        actionHref="/products"
        actionLabel="Ürünlere git"
      />
    );
  }
  return <HomepageRenderer homepage={homepage} />;
}
