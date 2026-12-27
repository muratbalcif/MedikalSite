import { SectionWorkspace } from "@/components/storefront/section-workspace";
import { StorefrontPage } from "@/components/storefront/storefront-page";
import { PRODUCT_SECTION_TYPES } from "@/lib/homepage-sections";

export default function ShowcasesPage() {
  return (
    <StorefrontPage
      title="Vitrin Yönetimi"
      description="Ana sayfadaki ürün vitrinleri. Ürünleri elle seçmek için “Ürün Carousel” ekleyip kaynağı “Elle seçilen ürünler” yapın."
    >
      <SectionWorkspace types={PRODUCT_SECTION_TYPES} />
    </StorefrontPage>
  );
}
