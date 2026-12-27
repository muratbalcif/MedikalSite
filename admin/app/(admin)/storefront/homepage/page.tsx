import { SectionWorkspace } from "@/components/storefront/section-workspace";
import { StorefrontPage } from "@/components/storefront/storefront-page";

export default function HomepageBuilderPage() {
  return (
    <StorefrontPage
      title="Ana Sayfa Yönetimi"
      description="Bölümleri ekleyin, sıralayın ve düzenleyin. Mağaza, siz “Yayınla”ya basana kadar değişmez."
    >
      <SectionWorkspace />
    </StorefrontPage>
  );
}
