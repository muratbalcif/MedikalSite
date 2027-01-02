import Link from "next/link";
import type { WebPublishResult } from "@/services/admin-api.service";

export function WebPublishResultList({
  result,
  published,
}: {
  result: WebPublishResult;
  published: boolean;
}) {
  return (
    <div role="status" className="space-y-2 text-sm">
      <p>
        <strong>{result.updated}</strong> ürün{" "}
        {published ? "web mağazasında yayınlandı" : "web mağazasından kaldırıldı"}
        {result.skipped.length
          ? `, ${result.skipped.length} ürün eksik bilgi yüzünden yayınlanmadı:`
          : "."}
      </p>
      {result.skipped.length ? (
        <ul className="max-h-64 divide-y overflow-auto rounded border border-amber-200 bg-amber-50">
          {result.skipped.map((item) => (
            <li key={item.id} className="px-3 py-1.5">
              <Link href={`/products/${item.id}`} className="underline">
                {item.name}
              </Link>{" "}
              <span className="text-amber-900">
                eksik: {item.missing.join(", ")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
