"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ModulePage } from "@/components/auth/module-page";
import { CampaignForm } from "@/components/storefront/campaign-form";
import { CAMPAIGN_TYPE_LABEL } from "@/lib/enum-labels";
import { usePermissions } from "@/hooks/use-permissions";
import { campaignsService } from "@/services/admin-api.service";

export default function CampaignsPage() {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);

  const list = useQuery({
    queryKey: ["admin-campaigns"],
    queryFn: () => campaignsService.list(),
  });

  return (
    <ModulePage permission="campaign.read">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold">
              Kampanya Yönetimi
            </h2>
            <p className="text-sm text-slate-500">
              Kampanya fiyatları sepete ve siparişe mevcut fiyat hesabıyla
              yansır.
            </p>
          </div>
          {can("campaign.create") && (
            <button
              type="button"
              className="rounded-md bg-[#16324f] px-3 py-2 text-sm text-white"
              onClick={() => setShowForm((v) => !v)}
            >
              {showForm ? "Kapat" : "Yeni kampanya"}
            </button>
          )}
        </div>

        {showForm && (
          <CampaignForm
            onSaved={() => {
              setShowForm(false);
              void queryClient.invalidateQueries({
                queryKey: ["admin-campaigns"],
              });
            }}
          />
        )}

        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Kampanya</th>
                <th className="px-4 py-3">Başlangıç</th>
                <th className="px-4 py-3">Bitiş</th>
                <th className="px-4 py-3">Öncelik</th>
                <th className="px-4 py-3">Durum</th>
                <th className="px-4 py-3">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {(list.data ?? []).map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="px-4 py-3">
                    <div className="font-medium">{row.name}</div>
                    <div className="text-xs text-slate-500">
                      {CAMPAIGN_TYPE_LABEL[row.type] ?? row.type} · {row.slug}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {new Date(row.startsAt).toLocaleString("tr-TR")}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {new Date(row.endsAt).toLocaleString("tr-TR")}
                  </td>
                  <td className="px-4 py-3">{row.priority}</td>
                  <td className="px-4 py-3">
                    {row.active ? "Aktif" : "Pasif"}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/campaigns/${row.id}`}
                      className="text-[#1b6b8f] underline"
                    >
                      Düzenle
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </ModulePage>
  );
}
