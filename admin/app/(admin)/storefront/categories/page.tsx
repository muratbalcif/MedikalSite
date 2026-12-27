import { RecordTable } from "@/components/storefront/record-table";
import { SectionWorkspace } from "@/components/storefront/section-workspace";
import { StorefrontPage } from "@/components/storefront/storefront-page";

export default function CategoryShowcasePage() {
  return (
    <StorefrontPage
      title="Kategori Vitrini"
      description="Ana sayfadaki kategori bölümleri ile kategorilerin görseli, ikonu ve sırası."
    >
      <SectionWorkspace types={["CATEGORY_GRID", "CATEGORY_CAROUSEL"]} />
      <h3 className="pt-4 text-lg font-semibold">Ana kategoriler</h3>
      <RecordTable kind="category" />
    </StorefrontPage>
  );
}
