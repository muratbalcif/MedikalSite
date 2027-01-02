import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "../api/http";
import { createReturn, getSaleByNumber } from "../api/pos";
import { createIdempotencyKey } from "../utils/idempotency";
import { formatTry, money } from "../utils/money";

export function ReturnModal({
  initialSaleNumber = "",
  onClose,
  onDone,
}: {
  initialSaleNumber?: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [saleNumber, setSaleNumber] = useState(initialSaleNumber);
  const [query, setQuery] = useState(initialSaleNumber);
  const [qtyByItem, setQtyByItem] = useState<Record<string, number>>({});
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  // The same return keeps its key, so a retry after a lost answer adds none.
  const attempt = useRef({ request: "", key: "" });

  const saleQuery = useQuery({
    queryKey: ["pos-sale-by-number", query],
    queryFn: () => getSaleByNumber(query),
    enabled: query.length >= 8,
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    if (saleQuery.data) {
      const init: Record<string, number> = {};
      for (const item of saleQuery.data.items) {
        init[item.id] = 0;
      }
      setQtyByItem(init);
      setDamaged({});
      setError(null);
    }
  }, [saleQuery.data]);

  const estimated = useMemo(() => {
    const sale = saleQuery.data;
    if (!sale) return money(0);
    return sale.items.reduce((acc, item) => {
      const qty = qtyByItem[item.id] ?? 0;
      if (qty <= 0) return acc;
      const unit = money(item.lineTotal).div(item.quantity);
      return acc.add(unit.mul(qty));
    }, money(0));
  }, [saleQuery.data, qtyByItem]);

  const mutation = useMutation({
    mutationFn: async () => {
      const sale = saleQuery.data;
      if (!sale) throw new Error("Satış seçilmedi");
      const items = Object.entries(qtyByItem)
        .filter(([, q]) => q > 0)
        .map(([saleItemId, quantity]) => ({
          saleItemId,
          quantity,
          ...(damaged[saleItemId] ? { restock: false as const } : {}),
        }));
      if (items.length === 0) throw new Error("İade miktarı girin");
      const request = JSON.stringify([sale.id, items]);
      if (attempt.current.request !== request) {
        attempt.current = { request, key: createIdempotencyKey() };
      }
      return createReturn(sale.id, { items }, attempt.current.key);
    },
    onSuccess: (res) => {
      onDone(`İade tamamlandı · ${formatTry(res.totalAmount)}`);
      onClose();
    },
    onError: (err) => setError(friendlyErrorMessage(err)),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-xl bg-white p-4 shadow-xl">
        <h2 className="text-lg font-semibold text-slate-900">İade (F9)</h2>
        <p className="mb-3 text-sm text-slate-500">
          Satış numarası ile ara (ör. POS-20260923-000123)
        </p>
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(saleNumber.trim().toUpperCase());
          }}
        >
          <input
            autoFocus
            className="flex-1 rounded border px-3 py-2 font-mono text-sm"
            placeholder="POS-…"
            value={saleNumber}
            onChange={(e) => setSaleNumber(e.target.value)}
          />
          <button
            type="submit"
            className="rounded bg-[#16324f] px-3 py-2 text-sm text-white"
          >
            Getir
          </button>
        </form>

        {saleQuery.isFetching ? (
          <p className="text-sm text-slate-500">Aranıyor…</p>
        ) : saleQuery.error ? (
          <p role="alert" className="text-sm text-red-600">
            {friendlyErrorMessage(saleQuery.error)}
          </p>
        ) : saleQuery.data ? (
          <>
            <p className="mb-2 font-mono text-sm text-slate-700">
              {saleQuery.data.saleNumber} · {saleQuery.data.status}
            </p>
            <table className="mb-3 w-full text-left text-sm">
              <thead>
                <tr className="text-slate-500">
                  <th className="py-1">Ürün</th>
                  <th>Satılan</th>
                  <th>İade</th>
                  <th>Kalan</th>
                  <th>Adet</th>
                  <th>Hasarlı</th>
                </tr>
              </thead>
              <tbody>
                {saleQuery.data.items.map((item) => {
                  const returnable =
                    item.returnableQuantity ??
                    item.quantity - (item.returnedQuantity ?? 0);
                  return (
                    <tr key={item.id} className="border-t">
                      <td className="py-2 pr-2">{item.productName}</td>
                      <td>{item.quantity}</td>
                      <td>{item.returnedQuantity ?? 0}</td>
                      <td>{returnable}</td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={returnable}
                          aria-label={`${item.productName} iade adedi`}
                          className="w-16 rounded border px-2 py-1 pointer-coarse:min-h-11"
                          disabled={returnable <= 0}
                          value={qtyByItem[item.id] ?? 0}
                          onChange={(e) => {
                            const v = Math.max(
                              0,
                              Math.min(
                                returnable,
                                Math.floor(Number(e.target.value)) || 0,
                              ),
                            );
                            setQtyByItem((prev) => ({
                              ...prev,
                              [item.id]: v,
                            }));
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${item.productName} hasarlı, stoğa ekleme`}
                          title="Hasarlı ürün stoğa geri eklenmez"
                          className="h-5 w-5 pointer-coarse:h-7 pointer-coarse:w-7"
                          disabled={returnable <= 0}
                          checked={damaged[item.id] ?? false}
                          onChange={(e) =>
                            setDamaged((prev) => ({
                              ...prev,
                              [item.id]: e.target.checked,
                            }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mb-3 text-sm font-medium">
              Toplam iade: {formatTry(estimated)}
            </p>
            {Object.values(damaged).some(Boolean) ? (
              <p className="mb-3 text-sm text-slate-600">
                Hasarlı işaretlenen ürünlerin parası iade edilir, stoğa eklenmez.
              </p>
            ) : null}
          </>
        ) : null}

        {error ? <p className="mb-2 text-sm text-red-600">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded border px-3 py-2 text-sm"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Vazgeç
          </button>
          <button
            type="button"
            className="rounded bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={
              mutation.isPending ||
              !saleQuery.data ||
              !Object.values(qtyByItem).some((q) => q > 0)
            }
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
          >
            {mutation.isPending ? "İade işleniyor…" : "İadeyi onayla"}
          </button>
        </div>
      </div>
    </div>
  );
}
