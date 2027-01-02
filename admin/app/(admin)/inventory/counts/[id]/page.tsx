"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  ConfirmDialog,
  errorText,
  fieldClass,
  formatDate,
  Notice,
  Pager,
  ProductPicker,
  QueryState,
  SearchField,
  signed,
  StockPage,
  Table,
} from "@/components/stock/stock-ui";
import { StatCard } from "@/components/ui/stat-card";
import { COUNT_STATUS_LABEL } from "@/lib/enum-labels";
import { stockService, type StockProduct } from "@/services/stock.service";

export default function CountPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState({ page: 1, q: "", state: "" });
  const change = (next: Partial<typeof filter>) =>
    setFilter((old) => ({ ...old, page: 1, ...next }));
  const [picked, setPicked] = useState<StockProduct | null>(null);
  const [ask, setAsk] = useState<"complete" | "cancel" | null>(null);
  const detail = useQuery({
    queryKey: ["stock", "count", id, filter],
    queryFn: () => stockService.count(id, filter),
    placeholderData: (previous) => previous,
  });
  const data = detail.data;
  const open = data?.status === "IN_PROGRESS";
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["stock", "count", id] });
  const save = (productId: string, counted: number) =>
    stockService.saveCount(id, productId, counted);
  const summary = data?.summary;
  return (
    <StockPage
      title={data ? `Sayım ${data.countNumber}` : "Sayım"}
      description={
        data
          ? `${data.warehouse.name} · ${COUNT_STATUS_LABEL[data.status]} · ${formatDate(data.createdAt)}${data.createdBy ? ` · ${data.createdBy}` : ""}`
          : undefined
      }
      permission="stock.count"
      actions={
        <>
          <Link
            href="/inventory/counts"
            className="inline-flex min-h-11 items-center px-2 text-sm text-[#1b6b8f] underline"
          >
            Tüm sayımlar
          </Link>
          {open ? (
            <>
              <Button onClick={() => setAsk("cancel")}>Sayımı iptal et</Button>
              <Button
                tone="primary"
                disabled={!summary?.counted}
                onClick={() => setAsk("complete")}
              >
                Sayımı tamamla
              </Button>
            </>
          ) : null}
        </>
      }
    >
      <QueryState query={detail} empty={!data}>
        {data && summary ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Tamamlanma"
                value={`%${summary.percent}`}
                hint={`${summary.counted} / ${summary.total} ürün`}
              />
              <StatCard
                label="Eksik (adet)"
                value={summary.missingQuantity}
                hint={`${summary.missingProducts} ürün`}
              />
              <StatCard
                label="Fazla (adet)"
                value={summary.surplusQuantity}
                hint={`${summary.surplusProducts} ürün`}
              />
              <StatCard label="Net fark" value={signed(summary.difference)} />
            </div>
            {open ? (
              <ProductPicker
                warehouseId={data.warehouse.id}
                onPick={setPicked}
              />
            ) : null}
            {picked && open ? (
              <ScannedCount
                key={picked.id}
                product={picked}
                save={save}
                onDone={() => {
                  setPicked(null);
                  void refresh();
                }}
              />
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <SearchField
                label="Listede ara"
                onSearch={(q) => q !== filter.q && change({ q })}
              />
              <label className="block text-sm text-slate-700">
                Göster
                <select
                  className={`${fieldClass} mt-1`}
                  value={filter.state}
                  onChange={(e) => change({ state: e.target.value })}
                >
                  <option value="">Tüm ürünler</option>
                  <option value="waiting">Sayılmayanlar</option>
                  <option value="counted">Sayılanlar</option>
                  <option value="different">Farklı çıkanlar</option>
                </select>
              </label>
            </div>
            {data.items.items.length ? (
              <Table head={["Ürün", "Sistem stoğu", "Sayılan", "Fark"]}>
                {data.items.items.map((item) => (
                  <tr key={item.productId}>
                    <td>
                      {item.product.name}
                      <span className="block text-xs text-slate-500">
                        {[item.product.sku, item.product.barcode]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    <td className="tabular-nums">{item.systemQuantity}</td>
                    <td>
                      {open ? (
                        <CountCell
                          // A count saved elsewhere replaces what is shown.
                          key={item.countedQuantity ?? "none"}
                          name={item.product.name}
                          counted={item.countedQuantity}
                          save={(value) => save(item.productId, value)}
                          onSaved={() => void refresh()}
                        />
                      ) : (
                        (item.countedQuantity ?? "Sayılmadı")
                      )}
                    </td>
                    <td
                      className={
                        item.difference
                          ? "font-semibold text-red-700"
                          : undefined
                      }
                    >
                      {item.difference === null ? "—" : signed(item.difference)}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="py-6 text-center text-slate-600">Ürün bulunamadı.</p>
            )}
            <Pager
              meta={data.items.meta}
              onPage={(page) => change({ page })}
            />
          </>
        ) : null}
      </QueryState>
      {ask && summary ? (
        <ConfirmDialog
          title={
            ask === "complete"
              ? "Sayım tamamlansın mı?"
              : "Sayım iptal edilsin mi?"
          }
          confirmLabel={ask === "complete" ? "Farkları stoğa işle" : "İptal et"}
          danger={ask === "cancel"}
          onClose={() => setAsk(null)}
          onConfirm={async () => {
            await stockService.closeCount(id, ask);
            await queryClient.invalidateQueries({ queryKey: ["stock"] });
          }}
        >
          {ask === "complete" ? (
            <>
              <p>
                {summary.missingProducts} üründen toplam{" "}
                <b>{summary.missingQuantity} adet düşülecek</b>,{" "}
                {summary.surplusProducts} ürüne toplam{" "}
                <b>{summary.surplusQuantity} adet eklenecek</b>.
              </p>
              <p>
                Farklar şu anki stoğa uygulanır; sayımdan sonra yapılan satışlar
                korunur. Tamamlanan sayım değiştirilemez.
              </p>
              {summary.total > summary.counted ? (
                <Notice tone="warning">
                  {summary.total - summary.counted} ürün sayılmadı. Onların stoğu
                  değişmez.
                </Notice>
              ) : null}
            </>
          ) : (
            <p>Sayılan miktarlar stoğa işlenmez.</p>
          )}
        </ConfirmDialog>
      ) : null}
    </StockPage>
  );
}

/** Asks the number right after a scan, then the next code can be scanned. */
function ScannedCount({
  product,
  save,
  onDone,
}: {
  product: StockProduct;
  save: (productId: string, counted: number) => Promise<unknown>;
  onDone: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const run = useMutation({
    mutationFn: () => save(product.id, Number(text)),
    onSuccess: onDone,
  });
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className="space-y-3 rounded-xl border border-[#1b6b8f] bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (text && !run.isPending) run.mutate();
      }}
    >
      <p className="font-medium">
        {product.name}{" "}
        <span className="text-sm font-normal text-slate-500">
          sistemde {product.quantity} adet
        </span>
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          Sayılan adet
          <input
            ref={input}
            inputMode="numeric"
            className={`${fieldClass} mt-1`}
            value={text}
            onChange={(e) =>
              setText(e.target.value.replace(/\D/g, "").slice(0, 7))
            }
          />
        </label>
        <Button type="submit" tone="primary" disabled={!text || run.isPending}>
          {run.isPending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
        <Button onClick={onDone}>Vazgeç</Button>
      </div>
      {run.error ? <Notice tone="error">{errorText(run.error)}</Notice> : null}
    </form>
  );
}

function CountCell({
  name,
  counted,
  save,
  onSaved,
}: {
  name: string;
  counted: number | null;
  save: (counted: number) => Promise<unknown>;
  onSaved: () => void;
}) {
  const saved = counted === null ? "" : String(counted);
  const [text, setText] = useState(saved);
  const run = useMutation({
    mutationFn: () => save(Number(text)),
    onSuccess: onSaved,
  });
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text && text !== saved && !run.isPending) run.mutate();
      }}
    >
      <input
        inputMode="numeric"
        className={`${fieldClass} max-w-24`}
        aria-label={`${name} sayılan adet`}
        placeholder="—"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 7))}
      />
      {text && text !== saved ? (
        <Button type="submit" disabled={run.isPending}>
          {run.isPending ? "…" : "Kaydet"}
        </Button>
      ) : null}
      {run.error ? (
        <span role="alert" className="text-xs text-red-700">
          {errorText(run.error)}
        </span>
      ) : null}
    </form>
  );
}
