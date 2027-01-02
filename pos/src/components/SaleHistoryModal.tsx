import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "../api/http";
import { getSale, listSales } from "../api/pos";
import { formatTry } from "../utils/money";
import { ModalShell } from "./CustomerModal";
import { paymentLabel } from "./PaymentModal";

const STATUS = {
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal",
  REFUNDED: "İade edildi",
};
const time = (value: string) =>
  new Date(value).toLocaleString("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
  });
const buttonClass =
  "min-h-11 rounded-lg border border-[var(--border)] px-4 text-sm font-semibold";

export function SaleHistoryModal({
  onClose,
  onReturn,
}: {
  onClose: () => void;
  onReturn: (saleNumber: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["pos-sales", page, search],
    queryFn: () => listSales(page, search),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const detail = useQuery({
    queryKey: ["pos-sale", openId],
    queryFn: () => getSale(openId!),
    enabled: !!openId,
    staleTime: 0,
  });
  const error = openId ? detail.error : list.error;
  const sale = openId ? detail.data : undefined;

  return (
    <ModalShell title="Satış geçmişi" onClose={onClose} wide>
      {error ? (
        <p role="alert" className="mb-3 text-sm text-[var(--error)]">
          {friendlyErrorMessage(error)}
        </p>
      ) : null}
      {openId ? (
        <>
          <button
            type="button"
            className={buttonClass}
            onClick={() => setOpenId(null)}
          >
            ← Listeye dön
          </button>
          {sale ? (
            <div className="mt-3 text-sm">
              <p className="font-mono font-bold">{sale.saleNumber}</p>
              <p className="text-slate-600">
                {time(sale.createdAt)} · {STATUS[sale.status]}
                {sale.cashier
                  ? ` · ${sale.cashier.firstName} ${sale.cashier.lastName}`
                  : ""}
              </p>
              <ul className="my-3 divide-y divide-slate-100 border-y border-slate-100">
                {sale.items.map((item) => (
                  <li key={item.id} className="flex justify-between gap-3 py-2">
                    <span>
                      {item.productName}
                      <span className="block text-xs text-slate-600">
                        {item.quantity} × {formatTry(item.unitPrice)}
                        {item.returnedQuantity
                          ? ` · ${item.returnedQuantity} adet iade`
                          : ""}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {formatTry(item.lineTotal)}
                    </span>
                  </li>
                ))}
              </ul>
              {sale.payments.map((p) => (
                <p key={p.id} className="flex justify-between">
                  <span>{paymentLabel(p.method)}</span>
                  <span className="tabular-nums">{formatTry(p.amount)}</span>
                </p>
              ))}
              <p className="mt-2 flex justify-between text-lg font-bold">
                <span>Toplam</span>
                <span className="tabular-nums">
                  {formatTry(sale.grandTotal)}
                </span>
              </p>
              {sale.status === "COMPLETED" ? (
                <button
                  type="button"
                  className={`${buttonClass} mt-3`}
                  onClick={() => onReturn(sale.saleNumber)}
                >
                  Bu satıştan iade al
                </button>
              ) : null}
            </div>
          ) : detail.isLoading ? (
            <p className="mt-3 text-sm">Yükleniyor…</p>
          ) : null}
        </>
      ) : (
        <>
          <form
            className="mb-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setSearch(text.trim());
            }}
          >
            <input
              autoFocus
              aria-label="Satış numarası"
              placeholder="Satış numarası"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="min-h-11 flex-1 rounded-lg border border-[var(--border)] px-3"
            />
            <button type="submit" className={buttonClass}>
              Ara
            </button>
          </form>
          {list.isLoading ? <p className="text-sm">Yükleniyor…</p> : null}
          {list.data?.items.length === 0 ? (
            <p className="text-sm text-slate-600">Satış bulunamadı.</p>
          ) : null}
          <ul className="divide-y divide-slate-100">
            {(list.data?.items ?? []).map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(row.id)}
                  className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-4 px-2 py-2 text-left text-sm hover:bg-[var(--primary-light)]"
                >
                  <span>
                    <span className="font-mono font-semibold">
                      {row.saleNumber}
                    </span>
                    <span className="block text-xs text-slate-600">
                      {time(row.createdAt)} · {row.customerName ?? "Misafir"} ·{" "}
                      {row.paymentMethods.map(paymentLabel).join(", ")}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="font-bold tabular-nums">
                      {formatTry(row.grandTotal)}
                    </span>
                    <span className="block text-xs text-slate-600">
                      {STATUS[row.status]}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {list.data && list.data.meta.totalPages > 1 ? (
            <div className="mt-3 flex items-center justify-between text-sm">
              <button
                type="button"
                className={buttonClass}
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Önceki
              </button>
              {page} / {list.data.meta.totalPages}
              <button
                type="button"
                className={buttonClass}
                disabled={page >= list.data.meta.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Sonraki
              </button>
            </div>
          ) : null}
        </>
      )}
    </ModalShell>
  );
}
