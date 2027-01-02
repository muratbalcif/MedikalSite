"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog, fieldClass } from "@/components/stock/stock-ui";
import { warehouseService, type Warehouse } from "@/services/stock.service";

const FIELDS = [
  ["name", "Depo adı", 120],
  ["code", "Kod (örn. SUBE)", 40],
  ["address", "Adres", 500],
  ["description", "Açıklama", 500],
] as const;

export function WarehouseFormDialog({
  warehouse,
  onClose,
}: {
  warehouse: Warehouse | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: warehouse?.name ?? "",
    code: warehouse?.code ?? "",
    address: warehouse?.address ?? "",
    description: warehouse?.description ?? "",
  });
  return (
    <ConfirmDialog
      title={warehouse ? "Depoyu düzenle" : "Yeni depo"}
      confirmLabel="Kaydet"
      onClose={onClose}
      onConfirm={async () => {
        if (!form.name.trim() || !form.code.trim()) {
          throw new Error("Depo adı ve kodu zorunlu");
        }
        await (warehouse
          ? warehouseService.update(warehouse.id, form)
          : warehouseService.create(form));
        await queryClient.invalidateQueries({ queryKey: ["stock"] });
      }}
    >
      {FIELDS.map(([key, label, max]) => (
        <label key={key} className="block">
          {label}
          <input
            className={`${fieldClass} mt-1 ${key === "code" ? "uppercase" : ""}`}
            maxLength={max}
            value={form[key]}
            onChange={(e) =>
              setForm((old) => ({ ...old, [key]: e.target.value }))
            }
          />
        </label>
      ))}
    </ConfirmDialog>
  );
}
