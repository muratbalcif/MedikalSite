"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  ConfirmDialog,
  formatDate,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { TransferBadge, TransferForm } from "@/components/stock/transfer-form";
import { usePermissions } from "@/hooks/use-permissions";
import { stockService } from "@/services/stock.service";

type Action = "approve" | "complete" | "cancel";
const TEXT: Record<Action, [string, string, string]> = {
  approve: [
    "Transfer onaylansın mı?",
    "Onayla",
    "Onay stoğu değiştirmez. Ürünler ulaşınca transferi tamamlayın.",
  ],
  complete: [
    "Transfer tamamlansın mı?",
    "Tamamla",
    "Ürünler kaynak depodan düşülür ve hedef depoya eklenir. Bu işlem geri alınamaz.",
  ],
  cancel: [
    "Transfer iptal edilsin mi?",
    "Transferi iptal et",
    "Stokta bir değişiklik olmaz. İptal edilen transfer yeniden açılamaz.",
  ],
};

export default function TransferPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [ask, setAsk] = useState<Action | null>(null);
  const [editing, setEditing] = useState(false);
  const detail = useQuery({
    queryKey: ["stock", "transfer", id],
    queryFn: () => stockService.transfer(id),
  });
  const data = detail.data;
  const act = can("stock.transfer");
  const waiting = data?.status === "DRAFT" || data?.status === "PENDING";
  const open = waiting || data?.status === "APPROVED";
  const steps = data
    ? [
        ["Oluşturuldu", data.createdAt, data.createdBy],
        ["Onaylandı", data.approvedAt, data.approvedBy],
        ["Tamamlandı", data.completedAt, data.completedBy],
        ["İptal edildi", data.cancelledAt, data.cancelledBy],
      ]
    : [];
  return (
    <StockPage
      title={data ? `Transfer ${data.referenceNumber}` : "Transfer"}
      permission="stock.read"
      actions={
        <>
          <Link
            href="/inventory/transfers"
            className="inline-flex min-h-11 items-center px-2 text-sm text-[#1b6b8f] underline"
          >
            Tüm transferler
          </Link>
          {act && !editing ? (
            <>
              {data?.status === "DRAFT" ? (
                <Button onClick={() => setEditing(true)}>Düzenle</Button>
              ) : null}
              {open ? (
                <Button onClick={() => setAsk("cancel")}>İptal et</Button>
              ) : null}
              {waiting ? (
                <Button tone="primary" onClick={() => setAsk("approve")}>
                  Onayla
                </Button>
              ) : null}
              {data?.status === "APPROVED" ? (
                <Button tone="primary" onClick={() => setAsk("complete")}>
                  Tamamla
                </Button>
              ) : null}
            </>
          ) : null}
        </>
      }
    >
      <QueryState query={detail} empty={!data}>
        {data && editing ? (
          <TransferForm
            transfer={data}
            onSaved={(saved) => {
              queryClient.setQueryData(["stock", "transfer", id], saved);
              void queryClient.invalidateQueries({ queryKey: ["stock"] });
              setEditing(false);
            }}
          />
        ) : data ? (
          <>
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
              <p className="flex flex-wrap items-center gap-2 text-base font-medium">
                {data.sourceWarehouse.name} → {data.targetWarehouse.name}
                <TransferBadge status={data.status} />
              </p>
              {data.description ? <p>{data.description}</p> : null}
              <ul className="text-slate-600">
                {steps.map(([label, at, by]) =>
                  at ? (
                    <li key={label}>
                      {label}: {formatDate(at)}
                      {by ? ` · ${by}` : ""}
                    </li>
                  ) : null,
                )}
              </ul>
            </div>
            <Table head={["Ürün", "Miktar", ...(open ? ["Kaynakta"] : [])]}>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    {item.product.name}
                    <span className="block text-xs text-slate-500">
                      {item.product.sku}
                    </span>
                  </td>
                  <td className="tabular-nums">{item.quantity}</td>
                  {open ? (
                    <td
                      className={
                        item.availableAtSource < item.quantity
                          ? "font-semibold text-red-700"
                          : undefined
                      }
                    >
                      {item.availableAtSource}
                      {item.availableAtSource < item.quantity
                        ? " · yetersiz"
                        : ""}
                    </td>
                  ) : null}
                </tr>
              ))}
            </Table>
          </>
        ) : null}
      </QueryState>
      {ask && data ? (
        <ConfirmDialog
          title={TEXT[ask][0]}
          confirmLabel={TEXT[ask][1]}
          danger={ask === "cancel"}
          onClose={() => setAsk(null)}
          onConfirm={async () => {
            await stockService.moveTransfer(id, ask);
            await queryClient.invalidateQueries({ queryKey: ["stock"] });
          }}
        >
          <p>{TEXT[ask][2]}</p>
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}
