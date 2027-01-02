"use client";

import Link from "next/link";
import { ModulePage } from "@/components/auth/module-page";
import { ImportFlow } from "@/components/catalog/import-flow";
import { importsService } from "@/services/admin-api.service";

export default function AttributeImportPage() {
  return (
    <ModulePage permission="import.create">
      <div className="space-y-4">
        <Link href="/imports" className="text-sm text-[#1b6b8f] underline">
          ← Toplu işlemler
        </Link>
        <ImportFlow
          kind="attributes"
          title="Toplu Teknik Özellik Aktarımı"
          previewFn={(file) => importsService.previewAttributes(file)}
        />
      </div>
    </ModulePage>
  );
}
