import { RecordTable } from "@/components/storefront/record-table";
import { SectionWorkspace } from "@/components/storefront/section-workspace";
import { StorefrontPage } from "@/components/storefront/storefront-page";

export default function BrandShowcasePage() {
  return (
    <StorefrontPage
      title="Marka Vitrini"
      description="Ana sayfadaki marka bölümü ile markaların logosu ve sırası."
    >
      <SectionWorkspace types={["BRAND_CAROUSEL"]} />
      <h3 className="pt-4 text-lg font-semibold">Markalar</h3>
      <RecordTable kind="brand" />
    </StorefrontPage>
  );
}
