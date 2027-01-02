"use client";

import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  ConfirmDialog,
  QueryState,
  StockPage,
  Table,
  useWarehouses,
} from "@/components/stock/stock-ui";
import { WarehouseFormDialog } from "@/components/stock/warehouse-form";
import { usePermissions } from "@/hooks/use-permissions";
import { warehouseService, type Warehouse } from "@/services/stock.service";

type Action = "default" | "toggle" | "delete";
const QUESTIONS: Record<Action, (w: Warehouse) => [string, string]> = {
  default: (w) => [
    `${w.name} varsayılan depo yapılsın mı?`,
    "Web siparişleri ve deposu seçilmemiş kasalar bundan sonra bu deponun stoğunu kullanır. Bu depoda stoğu olmayan ürünler web sitesinde tükenmiş görünür.",
  ],
  toggle: (w) =>
    w.isActive
      ? [
          `${w.name} pasife alınsın mı?`,
          `Depoya giriş, transfer ve satış yapılamaz. İçindeki ${w.totalQuantity} adet stok kayıtlı kalır.`,
        ]
      : [`${w.name} yeniden açılsın mı?`, "Depo tekrar kullanılabilir."],
  delete: (w) => [
    `${w.name} silinsin mi?`,
    "Yalnız hiç kullanılmamış depo silinebilir. Bu işlem geri alınamaz.",
  ],
};

export default function WarehousesPage() {
  const { can } = usePermissions();
  const manage = can("warehouse.manage");
  const queryClient = useQueryClient();
  const list = useWarehouses();
  const [form, setForm] = useState<Warehouse | "new" | null>(null);
  const [ask, setAsk] = useState<{ action: Action; row: Warehouse } | null>(
    null,
  );

  async function run() {
    if (!ask) return;
    const { action, row } = ask;
    if (action === "default") await warehouseService.setDefault(row.id);
    else if (action === "delete") await warehouseService.remove(row.id);
    else await warehouseService.update(row.id, { isActive: !row.isActive });
    await queryClient.invalidateQueries({ queryKey: ["stock"] });
  }

  const link = "min-h-9 text-[#1b6b8f] underline";
  return (
    <StockPage
      title="Depolar"
      permission="stock.read"
      actions={
        manage ? (
          <Button tone="primary" onClick={() => setForm("new")}>
            Yeni depo
          </Button>
        ) : null
      }
    >
      <QueryState query={list} empty={!list.data?.length}>
        <Table head={["Depo", "Kod", "Durum", "Ürün çeşidi", "Toplam adet", "İşlem"]}>
          {(list.data ?? []).map((row) => (
            <tr key={row.id}>
              <td>
                <Link
                  href={`/inventory/warehouses/${row.id}`}
                  className="font-medium text-[#1b6b8f] underline"
                >
                  {row.name}
                </Link>
                {row.address ? (
                  <span className="block text-xs text-slate-500">
                    {row.address}
                  </span>
                ) : null}
              </td>
              <td className="font-mono text-xs">{row.code}</td>
              <td>
                <div className="flex gap-1">
                  {row.isDefault ? <Badge tone="info">Varsayılan</Badge> : null}
                  {row.isActive ? (
                    <Badge tone="good">Aktif</Badge>
                  ) : (
                    <Badge tone="muted">Pasif</Badge>
                  )}
                </div>
              </td>
              <td className="tabular-nums">{row.productCount}</td>
              <td className="tabular-nums">{row.totalQuantity}</td>
              <td>
                {manage ? (
                  <div className="flex flex-wrap gap-x-3">
                    <button
                      type="button"
                      className={link}
                      onClick={() => setForm(row)}
                    >
                      Düzenle
                    </button>
                    {row.isDefault ? null : (
                      <>
                        {row.isActive ? (
                          <button
                            type="button"
                            className={link}
                            onClick={() => setAsk({ action: "default", row })}
                          >
                            Varsayılan yap
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={link}
                          onClick={() => setAsk({ action: "toggle", row })}
                        >
                          {row.isActive ? "Pasife al" : "Aktifleştir"}
                        </button>
                        {row.totalQuantity === 0 ? (
                          <button
                            type="button"
                            className="min-h-9 text-red-700 underline"
                            onClick={() => setAsk({ action: "delete", row })}
                          >
                            Sil
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      {form ? (
        <WarehouseFormDialog
          warehouse={form === "new" ? null : form}
          onClose={() => setForm(null)}
        />
      ) : null}
      {ask ? (
        <ConfirmDialog
          title={QUESTIONS[ask.action](ask.row)[0]}
          confirmLabel={ask.action === "delete" ? "Sil" : "Onayla"}
          danger={ask.action === "delete"}
          onConfirm={run}
          onClose={() => setAsk(null)}
        >
          <p>{QUESTIONS[ask.action](ask.row)[1]}</p>
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}
