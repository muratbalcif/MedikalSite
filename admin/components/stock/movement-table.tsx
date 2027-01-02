import {
  Badge,
  formatDate,
  formatMoney,
  signed,
  Table,
} from "@/components/stock/stock-ui";
import { INVENTORY_TX_TYPE_LABEL, labelOrFallback } from "@/lib/enum-labels";
import type { StockMovement } from "@/services/stock.service";

/** These change what is set aside for orders, not the stock itself. */
const RESERVING = ["RESERVATION", "RELEASE"];

export function MovementTable({ rows }: { rows: StockMovement[] }) {
  return (
    <Table
      head={[
        "Tarih",
        "Ürün",
        "Depo",
        "İşlem",
        "Değişim",
        "Önce → Sonra",
        "Maliyet",
        "Belge / Açıklama",
        "Kullanıcı",
      ]}
    >
      {rows.map((row) => {
        const change = row.newQuantity - row.previousQuantity;
        const reserving = RESERVING.includes(row.type);
        return (
          <tr key={row.id}>
            <td className="whitespace-nowrap">{formatDate(row.createdAt)}</td>
            <td className="min-w-48">
              {row.product.name}
              <span className="block text-xs text-slate-500">
                {row.product.sku}
              </span>
            </td>
            <td>{row.warehouse.name}</td>
            <td>
              <Badge tone={reserving ? "muted" : change < 0 ? "warn" : "good"}>
                {labelOrFallback(INVENTORY_TX_TYPE_LABEL, row.type)}
              </Badge>
            </td>
            <td className="tabular-nums">{signed(change)}</td>
            <td className="whitespace-nowrap tabular-nums">
              {row.previousQuantity} → {row.newQuantity}
              {reserving ? (
                <span className="block text-xs text-slate-500">ayrılan</span>
              ) : null}
            </td>
            <td>{row.unitCost ? formatMoney(row.unitCost) : "—"}</td>
            <td>
              {[row.documentNumber, row.note].filter(Boolean).join(" · ") || "—"}
            </td>
            <td>{row.createdByName ?? "—"}</td>
          </tr>
        );
      })}
    </Table>
  );
}
