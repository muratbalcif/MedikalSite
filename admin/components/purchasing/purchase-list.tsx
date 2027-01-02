"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Choice,
  DateRange,
  ExportButtons,
  formatDay,
  linkButton,
  PurchaseBadge,
  PurchaseWarehouse,
  textLink,
} from "@/components/purchasing/purchasing-ui";
import {
  formatMoney,
  Notice,
  Pager,
  QueryState,
  SearchField,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { usePermissions } from "@/hooks/use-permissions";
import { PURCHASE_STATUS_LABEL } from "@/lib/enum-labels";
import {
  purchasingService,
  type PurchaseListItem,
  type PurchaseType,
} from "@/services/purchasing.service";

const SORTS: [string, string][] = [
  ["invoiceDate:desc", "Tarih, yeni önce"],
  ["invoiceDate:asc", "Tarih, eski önce"],
  ["grandTotal:desc", "Tutar, yüksek önce"],
  ["grandTotal:asc", "Tutar, düşük önce"],
  ["number:desc", "Son kaydedilen"],
];

export function PurchaseTable({ rows }: { rows: PurchaseListItem[] }) {
  return (
    <Table
      head={["Kayıt no", "Fatura no", "Tarih", "Vade", "Tedarikçi", "Depo", "Tutar", "Durum"]}
    >
      {rows.map((row) => (
        <tr key={row.id}>
          <td>
            <Link
              href={`/purchasing/invoices/${row.id}`}
              className={`${textLink} whitespace-nowrap`}
            >
              {row.code}
            </Link>
          </td>
          <td>{row.invoiceNumber ?? "—"}</td>
          <td className="whitespace-nowrap">{formatDay(row.invoiceDate)}</td>
          <td className="whitespace-nowrap">{formatDay(row.dueDate)}</td>
          <td>{row.supplier.name}</td>
          <td>{row.warehouse.name}</td>
          <td className="whitespace-nowrap tabular-nums">
            {formatMoney(row.grandTotal)}
          </td>
          <td>
            <PurchaseBadge status={row.status} />
          </td>
        </tr>
      ))}
    </Table>
  );
}

export function PurchaseList({ type }: { type: PurchaseType }) {
  const { can } = usePermissions();
  const isReturn = type === "RETURN";
  const [filter, setFilter] = useState({
    page: 1,
    q: "",
    status: "",
    warehouseId: "",
    from: "",
    to: "",
    sort: SORTS[0]![0],
  });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const [sort, order] = filter.sort.split(":");
  const list = useQuery({
    queryKey: ["purchasing", "list", type, filter],
    queryFn: () => purchasingService.list({ ...filter, type, sort, order }),
  });
  const exported = { ...filter, page: undefined, sort: undefined };
  return (
    <StockPage
      title={isReturn ? "Alış İadeleri" : "Alış Faturaları"}
      permission="purchasing.read"
      actions={
        <>
          <ExportButtons kind={isReturn ? "returns" : "invoices"} params={exported} />
          {!isReturn && can("purchasing.write") ? (
            <Link href="/purchasing/invoices/new" className={linkButton}>
              Yeni alış faturası
            </Link>
          ) : null}
        </>
      }
    >
      {isReturn ? (
        <Notice tone="success">
          Yeni iade için ilgili alış faturasını açıp “İade et” düğmesini
          kullanın; ürünler ve fiyatlar faturadan gelir.{" "}
          <Link href="/purchasing/invoices" className="font-medium underline">
            Alış faturalarına git
          </Link>
        </Notice>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SearchField
          label="Ara"
          placeholder="Fatura no, tedarikçi, ürün veya barkod"
          onSearch={(q) => change({ q })}
        />
        <Choice
          label="Durum"
          value={filter.status}
          all="Tümü"
          options={PURCHASE_STATUS_LABEL}
          onChange={(status) => change({ status })}
        />
        <PurchaseWarehouse
          all
          value={filter.warehouseId}
          onChange={(warehouseId) => change({ warehouseId })}
        />
        <DateRange from={filter.from} to={filter.to} onChange={change} />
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
        emptyText={isReturn ? "Alış iadesi bulunamadı." : "Alış faturası bulunamadı."}
      >
        <PurchaseTable rows={list.data?.items ?? []} />
      </QueryState>
      <Pager meta={list.data?.meta} onPage={(page) => change({ page })} />
    </StockPage>
  );
}
