import { LegalDocument } from "@/components/legal/legal-document";
import { legalService } from "@/services/legal.service";

export default async function ReturnsPage() {
  const page = await legalService.get("returns");
  return <LegalDocument page={page} />;
}
