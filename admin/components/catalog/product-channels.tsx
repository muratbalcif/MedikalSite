"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/use-permissions";
import { WEB_STATUS_LABELS } from "@/lib/enum-labels";
import { catalogService, type AdminProduct } from "@/services/admin-api.service";

/** Where the product is sold: POS switch and web store publishing. */
export function ProductChannels({
  product,
  dirty,
}: {
  product: AdminProduct;
  /** Unsaved form changes: publishing would check the old values. */
  dirty: boolean;
}) {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["admin-product", product.id] });
  const pos = useMutation({
    mutationFn: (posEnabled: boolean) =>
      catalogService.bulkEdit({ productIds: [product.id], posEnabled }),
    onSuccess: refresh,
  });
  const web = useMutation({
    mutationFn: (enabled: boolean) =>
      catalogService.bulkWeb([product.id], enabled),
    onSuccess: refresh,
  });
  const missing = product.webMissing ?? [];
  const error = pos.error ?? web.error;
  const mayEdit = can("product.update");

  return (
    <div className="space-y-3 border-t border-slate-200 pt-3 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={product.posEnabled}
          disabled={!mayEdit || dirty || pos.isPending}
          onChange={(e) => pos.mutate(e.target.checked)}
        />
        POS’ta satılır
      </label>
      <p>
        Web mağazası:{" "}
        <strong className={product.webEnabled ? "text-emerald-700" : ""}>
          {WEB_STATUS_LABELS[product.webStatus ?? "DRAFT"]}
        </strong>
        {product.webEnabled && missing.length ? (
          <span className="block text-amber-900">
            Eksik bilgi tamamlanana kadar mağazada görünmez.
          </span>
        ) : null}
        {product.webEnabled && product.publishedAt ? (
          <span className="block text-xs text-slate-500">
            {new Date(product.publishedAt).toLocaleString("tr-TR")}
          </span>
        ) : null}
      </p>
      {missing.length ? (
        <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          <p className="font-medium">Web için eksik bilgiler</p>
          <ul className="list-disc pl-4">
            {missing.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {mayEdit ? (
        <button
          type="button"
          disabled={
            web.isPending ||
            dirty ||
            (!product.webEnabled && missing.length > 0)
          }
          onClick={() => web.mutate(!product.webEnabled)}
          className="w-full rounded-md border border-[#16324f] px-3 py-2 text-[#16324f] disabled:opacity-40"
        >
          {product.webEnabled ? "Yayından kaldır" : "Web’de yayınla"}
        </button>
      ) : null}
      {dirty ? (
        <p className="text-xs text-slate-500">Önce değişiklikleri kaydedin.</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-red-700">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
