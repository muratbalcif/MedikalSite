"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MovementTable } from "@/components/stock/movement-table";
import { StockList } from "@/components/stock/stock-list";
import {
  Badge,
  Button,
  ConfirmDialog,
  QueryState,
  StockPage,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import {
  stockService,
  warehouseService,
  type WarehouseDetail,
} from "@/services/stock.service";

export default function WarehouseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = usePermissions();
  const [editing, setEditing] = useState(false);
  const detail = useQuery({
    queryKey: ["stock", "warehouse", id],
    queryFn: () => warehouseService.get(id),
  });
  const movements = useQuery({
    queryKey: ["stock", "movements", "warehouse", id],
    queryFn: () => stockService.movements({ page: 1, warehouseId: id }),
  });
  const data = detail.data;
  return (
    <StockPage
      title={data?.name ?? "Depo"}
      permission="stock.read"
      actions={
        <Link
          href="/inventory/warehouses"
          className="inline-flex min-h-11 items-center text-sm text-[#1b6b8f] underline"
        >
          Tüm depolar
        </Link>
      }
    >
      <QueryState query={detail} empty={!data}>
        {data ? (
          <>
            <dl className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Info label="Kod">{data.code}</Info>
              <Info label="Durum">
                <span className="flex gap-1">
                  {data.isDefault ? <Badge tone="info">Varsayılan</Badge> : null}
                  <Badge tone={data.isActive ? "good" : "muted"}>
                    {data.isActive ? "Aktif" : "Pasif"}
                  </Badge>
                </span>
              </Info>
              <Info label="Stok">
                {data.productCount} çeşit · {data.totalQuantity} adet
              </Info>
              <Info label="Kasalar">
                {data.registers.map((r) => r.name).join(", ") ||
                  (data.isDefault ? "Deposu seçilmemiş kasalar" : "—")}
              </Info>
              <Info label="Adres">{data.address || "—"}</Info>
              <Info label="Açıklama">{data.description || "—"}</Info>
              <Info label="Yetkili kullanıcılar">
                {data.users
                  .map((u) => `${u.firstName} ${u.lastName}`)
                  .join(", ") ||
                  (data.isDefault
                    ? "Depo ataması olmayan stok kullanıcıları"
                    : "Yalnız depo yöneticileri")}
                {can("warehouse.manage") ? (
                  <button
                    type="button"
                    className="block min-h-9 text-[#1b6b8f] underline"
                    onClick={() => setEditing(true)}
                  >
                    Değiştir
                  </button>
                ) : null}
              </Info>
            </dl>
            <h2 className="text-lg font-semibold">Depodaki ürünler</h2>
            <StockList key={id} warehouseId={id} />
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Son hareketler</h2>
              <Link
                href={`/inventory/movements?warehouseId=${id}`}
                className="inline-flex min-h-11 items-center text-sm text-[#1b6b8f] underline"
              >
                Tüm hareketler
              </Link>
            </div>
            <QueryState query={movements} empty={!movements.data?.items.length}>
              <MovementTable rows={movements.data?.items.slice(0, 10) ?? []} />
            </QueryState>
            {editing ? (
              <UsersDialog warehouse={data} onClose={() => setEditing(false)} />
            ) : null}
          </>
        ) : null}
      </QueryState>
    </StockPage>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

function UsersDialog({
  warehouse,
  onClose,
}: {
  warehouse: WarehouseDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const staff = useQuery({
    queryKey: ["stock", "staff"],
    queryFn: warehouseService.staff,
  });
  const [chosen, setChosen] = useState(warehouse.users.map((user) => user.id));
  return (
    <ConfirmDialog
      title={`${warehouse.name} kullanıcıları`}
      confirmLabel="Kaydet"
      onClose={onClose}
      onConfirm={async () => {
        await warehouseService.setUsers(warehouse.id, chosen);
        await queryClient.invalidateQueries({ queryKey: ["stock"] });
      }}
    >
      <p>
        Bir depoya atanan kullanıcı yalnız atandığı depolarda işlem yapar. Hiç
        ataması olmayan kullanıcı varsayılan depoda çalışır.
      </p>
      <QueryState query={staff} empty={!staff.data?.length}>
        <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200">
          {(staff.data ?? []).map((user) => (
            <li key={user.id}>
              <label className="flex min-h-11 items-center gap-3 px-3 py-2">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={chosen.includes(user.id)}
                  onChange={(e) =>
                    setChosen((ids) =>
                      e.target.checked
                        ? [...ids, user.id]
                        : ids.filter((id) => id !== user.id),
                    )
                  }
                />
                <span>
                  {user.firstName} {user.lastName}
                  <span className="block text-xs text-slate-500">
                    {user.email}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </QueryState>
      {chosen.length > 0 ? (
        <Button onClick={() => setChosen([])}>Seçimi temizle</Button>
      ) : null}
    </ConfirmDialog>
  );
}
