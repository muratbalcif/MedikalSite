"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PaymentList } from "@/components/purchasing/payment-list";
import { PurchaseTable } from "@/components/purchasing/purchase-list";
import {
  AdjustDialog,
  PaymentDialog,
  SupplierDialog,
} from "@/components/purchasing/purchasing-dialogs";
import { formatDay, useRefresh } from "@/components/purchasing/purchasing-ui";
import { SupplierStatement } from "@/components/purchasing/supplier-statement";
import {
  Badge,
  Button,
  ConfirmDialog,
  formatMoney,
  Pager,
  QueryState,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { StatCard } from "@/components/ui/stat-card";
import { usePermissions } from "@/hooks/use-permissions";
import {
  purchasingService,
  supplierService,
} from "@/services/purchasing.service";

const TABS = {
  statement: "Cari ekstre",
  invoices: "Faturalar",
  payments: "Ödemeler",
  products: "Ürünler",
};
type Tab = keyof typeof TABS;

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = usePermissions();
  const refresh = useRefresh();
  const [tab, setTab] = useState<Tab>("statement");
  const [dialog, setDialog] = useState<"edit" | "pay" | "adjust" | "state" | null>(
    null,
  );
  const detail = useQuery({
    queryKey: ["purchasing", "supplier", id],
    queryFn: () => supplierService.get(id),
  });
  const data = detail.data;
  const close = () => setDialog(null);
  const facts: [string, string | null][] = data
    ? [
        ["Yetkili kişi", data.contactName],
        ["Telefon", data.phone],
        ["E-posta", data.email],
        ["Vergi dairesi", data.taxOffice],
        ["Vergi no", data.taxNumber],
        ["Adres", data.address],
        ["Notlar", data.notes],
      ]
    : [];
  return (
    <StockPage
      title={data?.name ?? "Tedarikçi"}
      description={data?.code}
      permission="supplier.read"
      actions={
        data ? (
          <>
            {can("supplier.write") ? (
              <>
                <Button onClick={() => setDialog("edit")}>Düzenle</Button>
                <Button onClick={() => setDialog("state")}>
                  {data.isActive ? "Pasife al" : "Aktif yap"}
                </Button>
              </>
            ) : null}
            {can("supplier.payment") ? (
              <>
                <Button onClick={() => setDialog("adjust")}>Cari düzeltme</Button>
                <Button tone="primary" onClick={() => setDialog("pay")}>
                  Ödeme kaydet
                </Button>
              </>
            ) : null}
          </>
        ) : null
      }
    >
      <QueryState query={detail} empty={!data}>
        {data ? (
          <div className="space-y-4">
            {data.isActive ? null : <Badge tone="muted">Pasif tedarikçi</Badge>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Toplam alış" value={formatMoney(data.purchased)} />
              <StatCard label="İade" value={formatMoney(data.returned)} />
              <StatCard label="Ödenen" value={formatMoney(data.paid)} />
              <StatCard
                label="Bakiye"
                value={formatMoney(data.balance)}
                hint={Number(data.balance) < 0 ? "Tedarikçiden alacağımız" : "Borcumuz"}
              />
            </div>
            <dl className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="whitespace-pre-line break-words">{value ?? "—"}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(TABS) as Tab[])
                .filter((key) => key !== "invoices" || can("purchasing.read"))
                .map((key) => (
                  <Button
                    key={key}
                    tone={tab === key ? "primary" : "plain"}
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                  >
                    {TABS[key]}
                  </Button>
                ))}
            </div>
            {tab === "statement" ? <SupplierStatement supplierId={id} /> : null}
            {tab === "invoices" ? <Invoices supplierId={id} /> : null}
            {tab === "payments" ? <PaymentList supplier={data} /> : null}
            {tab === "products" ? <Products supplierId={id} /> : null}
          </div>
        ) : null}
      </QueryState>
      {data && dialog === "edit" ? (
        <SupplierDialog supplier={data} onClose={close} />
      ) : null}
      {data && dialog === "pay" ? (
        <PaymentDialog supplier={data} onClose={close} />
      ) : null}
      {data && dialog === "adjust" ? (
        <AdjustDialog supplier={data} onClose={close} />
      ) : null}
      {data && dialog === "state" ? (
        <ConfirmDialog
          title={data.isActive ? "Pasife alınsın mı?" : "Aktif yapılsın mı?"}
          confirmLabel={data.isActive ? "Pasife al" : "Aktif yap"}
          onConfirm={async () => {
            await supplierService.save(id, { isActive: !data.isActive });
            await refresh();
          }}
          onClose={close}
        >
          <p>
            {data.isActive
              ? "Pasif tedarikçiye yeni fatura girilemez. Geçmişi, borcu ve ödemeleri kalır."
              : "Tedarikçiye yeniden fatura girilebilir."}
          </p>
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}

function Invoices({ supplierId }: { supplierId: string }) {
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["purchasing", "list", supplierId, page],
    queryFn: () => purchasingService.list({ supplierId, page }),
  });
  return (
    <QueryState
      query={list}
      empty={!list.data?.items.length}
      emptyText="Bu tedarikçinin faturası yok."
    >
      <PurchaseTable rows={list.data?.items ?? []} />
      <Pager meta={list.data?.meta} onPage={setPage} />
    </QueryState>
  );
}

function Products({ supplierId }: { supplierId: string }) {
  const list = useQuery({
    queryKey: ["purchasing", "supplier-products", supplierId],
    queryFn: () => supplierService.products(supplierId),
  });
  return (
    <QueryState
      query={list}
      empty={!list.data?.length}
      emptyText="Bu tedarikçiden onaylı alış yok."
    >
      <Table head={["Ürün", "Net alınan", "Net tutar", "Son maliyet (KDV hariç)", "Son alış"]}>
        {(list.data ?? []).map((row) => (
          <tr key={row.productId}>
            <td>
              {row.name}
              <span className="block text-xs text-slate-500">{row.sku}</span>
            </td>
            <td className="tabular-nums">{row.quantity}</td>
            <td className="tabular-nums">{formatMoney(row.total)}</td>
            <td className="tabular-nums">{formatMoney(row.lastCost)}</td>
            <td>{formatDay(row.lastDate)}</td>
          </tr>
        ))}
      </Table>
    </QueryState>
  );
}
