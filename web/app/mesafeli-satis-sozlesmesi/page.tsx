import { LegalDocument } from "@/components/legal/legal-document";
import { legalService } from "@/services/legal.service";

export default async function DistanceSalesPage() {
  const page = await legalService.get("distance-sales");
  return <LegalDocument page={page} />;
}
