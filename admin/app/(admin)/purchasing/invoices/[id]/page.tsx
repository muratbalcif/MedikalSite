"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PurchaseForm, PurchaseTotals } from "@/components/purchasing/purchase-form";
import {
  PaymentDialog,
  ReasonDialog,
} from "@/components/purchasing/purchasing-dialogs";
import {
  formatDay,
  PurchaseBadge,
  textLink,
  useRefresh,
} from "@/components/purchasing/purchasing-ui";
import { ReturnDialog } from "@/components/purchasing/return-dialog";
import {
  Badge,
  Button,
  ConfirmDialog,
  formatDate,
  formatMoney,
  Notice,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { INVENTORY_TX_TYPE_LABEL, SUPPLIER_PAYMENT_LABEL } from "@/lib/enum-labels";
import { purchasingService } from "@/services/purchasing.service";

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { can } = usePermissions();
  const refresh = useRefresh();
  const [ask, setAsk] = useState<"approve" | "cancel" | "return" | "pay" | null>(null);
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ["purchasing", "invoice", id],
    queryFn: () => purchasingService.get(id),
  });
  const data = detail.data;
  const isReturn = data?.type === "RETURN";
  const draft = data?.status === "DRAFT";
  const approved = data?.status === "APPROVED";
  const returnable =
    approved &&
    !isReturn &&
    data.items.some((item) => item.returnedQuantity < item.quantity);
  const names = new Map(data?.items.map((item) => [item.product.id, item.product.name]));
  const close = () => setAsk(null);
  const facts: [string, React.ReactNode][] = data
    ? [
        [
          "Tedarikçi",
          can("supplier.read") ? (
            <Link
              key="s"
              href={`/purchasing/suppliers/${data.supplier.id}`}
              className={textLink}
            >
              {data.supplier.name}
            </Link>
          ) : (
            data.supplier.name
          ),
        ],
        ["Fatura no", data.invoiceNumber ?? "—"],
        ["Depo", data.warehouse.name],
        ["Fatura tarihi", formatDay(data.invoiceDate)],
        ...(isReturn
          ? ([
              ["İade nedeni", data.returnReason],
              [
                "Asıl fatura",
                <Link
                  key="o"
                  href={`/purchasing/invoices/${data.original?.id}`}
                  className={textLink}
                >
                  {data.original?.code}
                </Link>,
              ],
            ] as [string, React.ReactNode][])
          : ([["Vade", formatDay(data.dueDate)]] as [string, React.ReactNode][])),
        ["Açıklama", data.description ?? "—"],
        ["Kaydeden", `${data.createdBy ?? "—"} · ${formatDate(data.createdAt)}`],
        ...(data.approvedAt
          ? ([
              ["Onaylayan", `${data.approvedBy ?? "—"} · ${formatDate(data.approvedAt)}`],
            ] as [string, React.ReactNode][])
          : []),
        ...(data.cancelledAt
          ? ([
              [
                "İptal eden",
                `${data.cancelledBy ?? "—"} · ${formatDate(data.cancelledAt)} · ${data.cancelReason ?? ""}`,
              ],
            ] as [string, React.ReactNode][])
          : []),
      ]
    : [];
  return (
    <StockPage
      title={data ? `${isReturn ? "Alış iadesi" : "Alış faturası"} ${data.code}` : "Alış faturası"}
      permission="purchasing.read"
      actions={
        data && !editing ? (
          <>
            {draft && can("purchasing.write") ? (
              <Button onClick={() => setEditing(true)}>Düzenle</Button>
            ) : null}
            {data.status !== "CANCELLED" && can("purchasing.cancel") ? (
              <Button tone="danger" onClick={() => setAsk("cancel")}>
                İptal et
              </Button>
            ) : null}
            {returnable && can("purchasing.return") ? (
              <Button onClick={() => setAsk("return")}>İade et</Button>
            ) : null}
            {Number(data.remaining) > 0 && can("supplier.payment") ? (
              <Button tone="primary" onClick={() => setAsk("pay")}>
                Ödeme kaydet
              </Button>
            ) : null}
            {draft && can("purchasing.approve") ? (
              <Button tone="primary" onClick={() => setAsk("approve")}>
                Onayla
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {done ? <Notice tone="success">{done}</Notice> : null}
      <QueryState query={detail} empty={!data}>
        {data && editing ? (
          <PurchaseForm
            invoice={data}
            onSaved={() => {
              setEditing(false);
              setDone("Taslak kaydedildi.");
            }}
            onCancel={() => setEditing(false)}
          />
        ) : data ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <PurchaseBadge status={data.status} />
              {draft ? (
                <span className="text-sm text-slate-600">
                  Stok ve borç onaydan sonra değişir.
                </span>
              ) : null}
            </div>
            <dl className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
            </dl>
            <Table
              head={["Ürün", "Miktar", "Birim fiyat", "İskonto", "KDV", "Toplam", "Birim maliyet"]}
            >
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td className="min-w-48">
                    {item.product.name}
                    <span className="block text-xs text-slate-500">
                      {[item.product.sku, item.product.barcode]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </td>
                  <td className="tabular-nums">
                    {item.quantity}
                    {item.returnedQuantity ? (
                      <span className="block text-xs text-slate-500">
                        {item.returnedQuantity} iade edildi
                      </span>
                    ) : null}
                  </td>
                  <td className="tabular-nums">{formatMoney(item.unitPrice)}</td>
                  <td className="tabular-nums">%{Number(item.discountRate)}</td>
                  <td className="tabular-nums">%{Number(item.taxRate)}</td>
                  <td className="tabular-nums">{formatMoney(item.total)}</td>
                  <td className="tabular-nums">{formatMoney(item.unitCost)}</td>
                </tr>
              ))}
            </Table>
            <PurchaseTotals
              subtotal={data.subtotal}
              discount={data.discountTotal}
              tax={data.taxTotal}
              total={data.grandTotal}
            />
            {approved && !isReturn ? (
              <p className="text-right text-sm">
                Ödenen {formatMoney(data.paid)} · İade {formatMoney(data.returned)} ·{" "}
                <strong>Kalan {formatMoney(data.remaining)}</strong>
              </p>
            ) : null}
            {data.payments.length ? (
              <section className="space-y-2">
                <h2 className="text-lg font-semibold">Ödemeler</h2>
                <Table head={["Ödeme no", "Tarih", "Yöntem", "Tutar", ""]}>
                  {data.payments.map((row) => (
                    <tr key={row.id}>
                      <td>{row.code}</td>
                      <td>{formatDay(row.paymentDate)}</td>
                      <td>{SUPPLIER_PAYMENT_LABEL[row.method]}</td>
                      <td className="tabular-nums">{formatMoney(row.amount)}</td>
                      <td>
                        {row.isReversed ? <Badge tone="muted">Geri alındı</Badge> : null}
                      </td>
                    </tr>
                  ))}
                </Table>
              </section>
            ) : null}
            {data.returns.length ? (
              <section className="space-y-2">
                <h2 className="text-lg font-semibold">İadeler</h2>
                <Table head={["Kayıt no", "Tarih", "Tutar", "Durum"]}>
                  {data.returns.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link
                          href={`/purchasing/invoices/${row.id}`}
                          className={textLink}
                        >
                          {row.code}
                        </Link>
                      </td>
                      <td>{formatDay(row.invoiceDate)}</td>
                      <td className="tabular-nums">{formatMoney(row.grandTotal)}</td>
                      <td>
                        <PurchaseBadge status={row.status} />
                      </td>
                    </tr>
                  ))}
                </Table>
              </section>
            ) : null}
            {data.movements.length ? (
              <section className="space-y-2">
                <h2 className="text-lg font-semibold">Stok hareketleri</h2>
                <Table head={["Tarih", "Hareket", "Ürün", "Önce", "Sonra"]}>
                  {data.movements.map((row) => (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap">{formatDate(row.createdAt)}</td>
                      <td>{INVENTORY_TX_TYPE_LABEL[row.type] ?? row.type}</td>
                      <td>{names.get(row.productId)}</td>
                      <td className="tabular-nums">{row.previousQuantity}</td>
                      <td className="tabular-nums">{row.newQuantity}</td>
                    </tr>
                  ))}
                </Table>
              </section>
            ) : null}
          </div>
        ) : null}
      </QueryState>
      {data && ask === "approve" ? (
        <ConfirmDialog
          title="Fatura onaylansın mı?"
          confirmLabel="Onayla"
          onConfirm={async () => {
            await purchasingService.approve(id);
            await refresh();
            setDone("Fatura onaylandı; stok ve borç güncellendi.");
          }}
          onClose={close}
        >
          <p>
            {data.items.reduce((sum, item) => sum + item.quantity, 0)} adet ürün{" "}
            {data.warehouse.name} deposuna eklenir ve {data.supplier.name} için{" "}
            {formatMoney(data.grandTotal)} borç oluşur. Onaylı fatura
            düzenlenemez.
          </p>
        </ConfirmDialog>
      ) : null}
      {data && ask === "cancel" ? (
        <ReasonDialog
          title={`${data.code} iptal edilsin mi?`}
          submitLabel="İptal et"
          onSubmit={async (reason) => {
            await purchasingService.cancel(id, reason);
            setDone("Belge iptal edildi.");
          }}
          onClose={close}
        >
          <p>
            {draft
              ? "Taslak kapatılır; stok ve borç değişmez."
              : isReturn
                ? "İade edilen ürünler stoğa, tutar borca geri eklenir."
                : "Ürünler stoktan, tutar borçtan ters kayıtla düşülür. Stokta yeterli ürün yoksa iptal yapılmaz."}
          </p>
        </ReasonDialog>
      ) : null}
      {data && ask === "return" ? (
        <ReturnDialog
          invoice={data}
          onDone={(saved) => router.push(`/purchasing/invoices/${saved}`)}
          onClose={close}
        />
      ) : null}
      {data && ask === "pay" ? (
        <PaymentDialog supplier={data.supplier} invoice={data} onClose={close} />
      ) : null}
    </StockPage>
  );
}
