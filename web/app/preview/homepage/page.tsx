import type { Metadata } from "next";
import { HomepageRenderer } from "@/components/homepage/homepage-renderer";
import { EmptyState } from "@/components/ui/empty-state";
import { getHomepagePreview } from "@/services/homepage.service";

export const metadata: Metadata = {
  title: "Taslak önizleme",
  robots: { index: false, follow: false },
};

export default async function HomepagePreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const homepage =
    typeof token === "string"
      ? await getHomepagePreview(token).catch(() => null)
      : null;

  if (!homepage) {
    return (
      <EmptyState
        title="Önizleme açılamadı"
        description="Bağlantının süresi dolmuş olabilir. Yönetim panelinden önizlemeyi yeniden açın."
      />
    );
  }
  return <HomepageRenderer homepage={homepage} preview />;
}
