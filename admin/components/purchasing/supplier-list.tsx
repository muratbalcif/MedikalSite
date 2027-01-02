"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AdjustDialog,
  PaymentDialog,
  SupplierDialog,
} from "@/components/purchasing/purchasing-dialogs";
import {
  Choice,
  ExportButtons,
  textLink,
} from "@/components/purchasing/purchasing-ui";
import {
  Badge,
  Button,
  formatMoney,
  Pager,
  QueryState,
  SearchField,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { supplierService, type Supplier } from "@/services/purchasing.service";

const SORTS: [string, string][] = [
  ["name:asc", "Ada göre"],
  ["number:desc", "En yeni"],
  ["balance:desc", "Borcu en yüksek"],
  ["purchased:desc", "Alışı en yüksek"],
];

/** Contacts of the suppliers, or with `accounts` what is owed to them. */
export function SupplierList({ accounts = false }: { accounts?: boolean }) {
  const { can } = usePermissions();
  const [filter, setFilter] = useState({
    page: 1,
    q: "",
    state: accounts ? "" : "active",
    sort: accounts ? "balance:desc" : "name:asc",
  });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const [dialog, setDialog] = useState<{
    kind: "new" | "pay" | "adjust";
    supplier?: Supplier;
  } | null>(null);
  const [sort, order] = filter.sort.split(":");
  const list = useQuery({
    queryKey: ["purchasing", "suppliers", filter],
    queryFn: () => supplierService.list({ ...filter, sort, order }),
  });
  return (
    <StockPage
      title={accounts ? "Cari Hesaplar" : "Tedarikçiler"}
      description={
        accounts
          ? "Her tedarikçiyle alış, iade, ödeme ve kalan borç."
          : "Ürün aldığınız firmalar."
      }
      permission="supplier.read"
      actions={
        <>
          <ExportButtons kind="debts" params={{ q: filter.q, state: filter.state }} />
          {!accounts && can("supplier.write") ? (
            <Button tone="primary" onClick={() => setDialog({ kind: "new" })}>
              Yeni tedarikçi
            </Button>
          ) : null}
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchField
          label="Tedarikçi ara"
          placeholder="Ad, kod, vergi no, telefon"
          onSearch={(q) => change({ q })}
        />
        <Choice
          label="Durum"
          value={filter.state}
          all="Tümü"
          options={{ active: "Aktif", passive: "Pasif", debt: "Borcumuz olanlar" }}
          onChange={(state) => change({ state })}
        />
        <Choice
          label="Sıralama"
          value={filter.sort}
          options={SORTS}
          onChange={(value) => change({ sort: value })}
        />
      </div>
      <QueryState
        query={list}
        empty={!list.data?.items.length}
        emptyText="Tedarikçi bulunamadı."
      >
        <Table
          head={
            accounts
              ? ["Kod", "Tedarikçi", "Alış", "İade", "Ödenen", "Bakiye", ""]
              : ["Kod", "Tedarikçi", "Yetkili", "Telefon", "Vergi no", "Bakiye", "Durum"]
          }
        >
          {(list.data?.items ?? []).map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap">{row.code}</td>
              <td>
                <Link href={`/purchasing/suppliers/${row.id}`} className={textLink}>
                  {row.name}
                </Link>
              </td>
              {accounts ? (
                <>
                  <td className="tabular-nums">{formatMoney(row.purchased)}</td>
                  <td className="tabular-nums">{formatMoney(row.returned)}</td>
                  <td className="tabular-nums">{formatMoney(row.paid)}</td>
                  <td className="font-medium tabular-nums">
                    {formatMoney(row.balance)}
                  </td>
                  <td>
                    {can("supplier.payment") ? (
                      <span className="flex gap-2">
                        <Button onClick={() => setDialog({ kind: "pay", supplier: row })}>
                          Ödeme
                        </Button>
                        <Button
                          onClick={() => setDialog({ kind: "adjust", supplier: row })}
                        >
                          Düzeltme
                        </Button>
                      </span>
                    ) : null}
                  </td>
                </>
              ) : (
                <>
                  <td>{row.contactName ?? "—"}</td>
                  <td className="whitespace-nowrap">{row.phone ?? "—"}</td>
                  <td>{row.taxNumber ?? "—"}</td>
                  <td className="tabular-nums">{formatMoney(row.balance)}</td>
                  <td>
                    <Badge tone={row.isActive ? "good" : "muted"}>
                      {row.isActive ? "Aktif" : "Pasif"}
                    </Badge>
                  </td>
                </>
              )}
            </tr>
          ))}
        </Table>
      </QueryState>
      <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
      {dialog?.kind === "new" ? (
        <SupplierDialog supplier={null} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "pay" ? (
        <PaymentDialog supplier={dialog.supplier} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "adjust" && dialog.supplier ? (
        <AdjustDialog supplier={dialog.supplier} onClose={() => setDialog(null)} />
      ) : null}
    </StockPage>
  );
}
