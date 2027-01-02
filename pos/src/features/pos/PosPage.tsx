import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { canCollect, canDiscount, canRefund } from "../../api/permissions";
import { getSelectedCustomer } from "../../api/customers";
import { friendlyErrorMessage } from "../../api/http";
import {
  createSale,
  findSaleByKey,
  getProducts,
  saleOutcomeUnknown,
} from "../../api/pos";
import { AccountModal } from "../../components/AccountModal";
import { BarcodeInput } from "../../components/BarcodeInput";
import { CartPanel, quantityInputId } from "../../components/CartPanel";
import { CatalogStatus } from "../../components/CatalogStatus";
import { CustomerModal, ModalShell } from "../../components/CustomerModal";
import { DiscountModal } from "../../components/DiscountModal";
import { PaymentModal } from "../../components/PaymentModal";
import { PendingSaleModal } from "../../components/PendingSaleModal";
import { ProductCatalog } from "../../components/ProductCatalog";
import { ProductPickModal } from "../../components/ProductPickModal";
import { ReturnModal } from "../../components/ReturnModal";
import { SaleHistoryModal } from "../../components/SaleHistoryModal";
import { SalePanel } from "../../components/SalePanel";
import { SaleSuccessModal } from "../../components/SaleSuccessModal";
import { Toast } from "../../components/Toast";
import { cartSaved, closeCart, openCart } from "../../store/cart-session";
import { searchProducts, useCatalogStore } from "../../store/catalog-store";
import { useFavoritesStore } from "../../store/favorites-store";
import { usePosStore, type SaleAttempt } from "../../store/pos-store";
import type {
  AuthUser,
  CreatePosPayment,
  PosPaymentMethod,
  PosProductLookup,
  PosSale,
} from "../../types/api";
import { priceCart } from "../../utils/cart";
import { createIdempotencyKey } from "../../utils/idempotency";
import { money } from "../../utils/money";

type Dialog =
  | { type: "customer" }
  | { type: "account" }
  | { type: "discount"; productId?: string }
  | { type: "payment" }
  | { type: "return"; saleNumber?: string }
  | { type: "history" }
  | { type: "clear" }
  | { type: "pick"; products: PosProductLookup[] }
  | { type: "success"; sale: PosSale };

export function PosPage({
  user,
  onLogout,
  onChangeRegister,
  onOpenLabels,
}: {
  user: AuthUser;
  onLogout: () => void;
  onChangeRegister?: () => void;
  /** Set only in the desktop app, which can reach the label printer. */
  onOpenLabels?: () => void;
}) {
  const queryClient = useQueryClient();
  const barcodeRef = useRef<HTMLInputElement>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState<PosPaymentMethod | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingError, setPendingError] = useState<string | null>(null);
  // State changes only with the next render; a second click can be faster.
  const busy = useRef(false);

  const registerId = usePosStore((s) => s.registerId);
  const registerLabel = usePosStore((s) => s.registerLabel);
  const warehouses = usePosStore((s) => s.warehouses);
  const warehouseId = usePosStore((s) => s.warehouseId);
  const cart = usePosStore((s) => s.cart);
  const cartDiscount = usePosStore((s) => s.cartDiscount);
  const customer = usePosStore((s) => s.customer);
  const attempt = usePosStore((s) => s.attempt);
  const setCustomer = usePosStore((s) => s.setCustomer);
  const setAttempt = usePosStore((s) => s.setAttempt);
  const resetSale = usePosStore((s) => s.resetSale);
  const priced = useMemo(
    () => priceCart(cart, cartDiscount),
    [cart, cartDiscount],
  );
  const total = priced.grandTotal.toFixed(2);

  const userId = user.id;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const session = registerId ? `${userId}:${registerId}` : null;
  const ready = openedFor === session;
  useEffect(() => {
    if (!registerId) return;
    let current = true;
    void openCart(userId, registerId).then(() => {
      if (current) setOpenedFor(`${userId}:${registerId}`);
    });
    void useFavoritesStore.getState().load(registerId);
    return () => {
      current = false;
      setOpenedFor(null);
      closeCart();
    };
  }, [userId, registerId]);

  const focusBarcode = useCallback(() => {
    barcodeRef.current?.focus();
    barcodeRef.current?.select();
  }, []);
  const close = useCallback(() => {
    setDialog(null);
    focusBarcode();
  }, [focusBarcode]);

  useEffect(() => {
    if (ready) focusBarcode();
  }, [ready, focusBarcode]);

  const customerId = customer?.id;
  // A saved cart holds only the id of its customer.
  const unnamed = customer !== null && customer.balance === null;
  const creditClosed = customer !== null && !unnamed && !customer.allowCredit;
  useEffect(() => {
    if (!customerId || !unnamed) return;
    getSelectedCustomer(customerId).then(
      (found) => {
        if (usePosStore.getState().customer?.id === customerId) {
          setCustomer(found);
        }
      },
      (error: unknown) =>
        setToast(`Müşteri bilgisi alınamadı: ${friendlyErrorMessage(error)}`),
    );
  }, [customerId, unnamed, setCustomer]);

  const syncedAt = useCatalogStore((s) => s.syncedAt);
  const refreshCart = useCallback(async () => {
    const lines = usePosStore.getState().cart;
    if (lines.length === 0) return;
    try {
      const found = await getProducts(
        lines.map((line) => line.productId),
        customerId,
      );
      // Another customer was picked meanwhile: these prices are not theirs.
      if (usePosStore.getState().customer?.id !== customerId) return;
      // A sent sale must stay as it was sent.
      if (usePosStore.getState().attempt) return;
      const ids = new Set(found.map((p) => p.id));
      const closed = lines.filter((line) => !ids.has(line.productId));
      if (usePosStore.getState().reprice(found)) {
        setToast("Sepetteki fiyatlar güncellendi");
      } else if (closed.length > 0) {
        setToast(`Satışa kapalı: ${closed.map((c) => c.name).join(", ")}`);
      }
    } catch {
      // The API checks every price again when the sale is completed.
    }
  }, [customerId]);

  const changeWarehouse = useCallback(
    (id: string | null) => {
      usePosStore.setState({ warehouseId: id });
      // The saved list of that warehouse first, then a fresh one.
      const { load, sync } = useCatalogStore.getState();
      void load().then(sync);
      void queryClient.invalidateQueries({ queryKey: ["pos-lookup"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-recent"] });
    },
    [queryClient],
  );

  /** Warns and reads the stock again, in case goods have come in since. */
  const stockIsShort = useCallback(() => {
    const short = usePosStore
      .getState()
      .cart.filter((line) => line.quantity > line.availableStock);
    if (short.length === 0) return false;
    setToast(
      `Stok yetersiz, satış yapılamaz: ${short
        .map((line) => `${line.name} (${line.availableStock} adet var)`)
        .join(", ")}`,
    );
    void refreshCart();
    return true;
  }, [refreshCart]);

  // A customer has their own prices, and a sync may have brought new ones.
  useEffect(() => {
    if (ready) void refreshCart();
  }, [ready, refreshCart, syncedAt]);

  const pick = useCallback(
    (product: PosProductLookup) => {
      if (!product.unitPrice) {
        setToast(`Fiyatı yok: ${product.name}`);
        return;
      }
      usePosStore.getState().addProduct(product);
      const line = usePosStore
        .getState()
        .cart.find((c) => c.productId === product.id);
      if (line && line.quantity > line.availableStock) {
        setToast(
          `Stok yetersiz: ${product.name} (${line.availableStock} adet var)`,
        );
      }
      focusBarcode();
    },
    [focusBarcode],
  );

  const lookupMutation = useMutation({
    mutationFn: (q: string) => searchProducts(q, customerId),
    // Must also run without a connection: it falls back to the saved list.
    networkMode: "always",
    onSuccess: (results, q) => {
      if (results.length === 0) {
        setToast(`Ürün bulunamadı: ${q}`);
        focusBarcode();
        return;
      }
      const code = q.trim().toLowerCase();
      const exact = results.filter(
        (p) => p.barcode?.toLowerCase() === code || p.sku.toLowerCase() === code,
      );
      if (exact.length === 1) pick(exact[0]!);
      else if (results.length === 1) pick(results[0]!);
      else setDialog({ type: "pick", products: results });
    },
    onError: (err) => setToast(friendlyErrorMessage(err)),
  });

  const pending = attempt !== null && !submitting;
  const modalOpen = dialog !== null || attempt !== null || !ready;

  const openDiscount = useCallback(
    (productId?: string) => {
      if (!canDiscount(user)) setToast("İndirim yetkisi yok (pos.discount)");
      else if (usePosStore.getState().cart.length === 0) setToast("Sepet boş");
      else setDialog({ type: "discount", productId });
    },
    [user],
  );

  const openPayment = useCallback(() => {
    if (cart.length === 0) setToast("Sepet boş");
    else if (!stockIsShort()) setDialog({ type: "payment" });
  }, [cart.length, stockIsShort]);

  const openReturn = useCallback(
    (saleNumber?: string) => {
      if (!canRefund(user)) setToast("İade yetkisi yok (pos.refund)");
      else setDialog({ type: "return", saleNumber });
    },
    [user],
  );

  function chooseMethod(next: PosPaymentMethod) {
    if (next === "ON_ACCOUNT" && !customer) {
      setToast("Veresiye için müşteri seçimi zorunlu");
      return;
    }
    if (next === "ON_ACCOUNT" && creditClosed) {
      setToast("Bu müşteriye veresiye satış kapalı");
      return;
    }
    setMethod(next);
  }

  function finish(sale: PosSale) {
    resetSale();
    setMethod(null);
    setPendingError(null);
    setDialog({ type: "success", sale });
    // Stock has changed.
    void queryClient.invalidateQueries({ queryKey: ["pos-lookup"] });
    void queryClient.invalidateQueries({ queryKey: ["pos-recent"] });
  }

  /** Sends the sale; the same attempt can be sent again without a second sale. */
  async function send(next: SaleAttempt) {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setPendingError(null);
    try {
      setAttempt(next);
      // The key must survive a crash between here and the answer.
      await cartSaved();
      finish(await createSale(next.body, next.key));
    } catch (error) {
      if (saleOutcomeUnknown(error, next.uncertain)) {
        setAttempt({ ...next, uncertain: true });
        setPendingError(friendlyErrorMessage(error));
        setDialog(null);
      } else {
        // Refused: nothing was recorded, the cart may be changed.
        setAttempt(null);
        setToast(friendlyErrorMessage(error));
        void refreshCart();
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  async function checkPending() {
    if (!attempt || busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setPendingError(null);
    try {
      const sale = await findSaleByKey(attempt.key);
      if (sale) finish(sale);
      else {
        setAttempt(null);
        setToast("Satış kaydedilmemiş. Sepet duruyor.");
      }
    } catch (error) {
      setPendingError(friendlyErrorMessage(error));
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  function completeSale(payments: CreatePosPayment[], dueDate?: string) {
    if (!registerId || busy.current || attempt) return;
    if (cart.length === 0) {
      setToast("Sepet boş");
      return;
    }
    if (stockIsShort()) return;
    if (payments.some((p) => p.method === "ON_ACCOUNT") && !customer) {
      setToast("Veresiye için müşteri seçimi zorunlu");
      return;
    }
    void send({
      key: createIdempotencyKey(),
      uncertain: false,
      body: {
        registerId,
        ...(warehouseId ? { warehouseId } : {}),
        customerId: customer?.id ?? null,
        items: cart.map((c, index) => ({
          productId: c.productId,
          quantity: c.quantity,
          discountAmount: priced.lines[index]!.lineDiscount.toNumber(),
        })),
        payments,
        ...(dueDate ? { dueDate } : {}),
        ...(cartDiscount
          ? {
              [cartDiscount.type === "percent"
                ? "cartDiscountPercent"
                : "cartDiscountAmount"]: money(cartDiscount.value).toNumber(),
            }
          : {}),
      },
    });
  }

  function completeWithMethod() {
    if (method && cart.length > 0) {
      completeSale([{ method, amount: money(total).toNumber() }]);
    } else {
      openPayment();
    }
  }

  function onKey(e: KeyboardEvent) {
    if (modalOpen) {
      // Without this F3, F7 or F12 would reach the browser behind the dialog.
      if (/^F([2-9]|1[02])$/.test(e.key)) e.preventDefault();
      if (e.key === "Escape" && dialog && !submitting) {
        e.preventDefault();
        close();
      }
      return;
    }
    const store = usePosStore.getState();
    const { selectedLineId } = store;
    const actions: Record<string, () => void> = {
      F2: focusBarcode,
      F3: () => setDialog({ type: "customer" }),
      F4: () => setDialog({ type: "customer" }),
      F6: () => openDiscount(),
      F7: () => setDialog({ type: "history" }),
      F8: openPayment,
      F9: () => openReturn(),
      F10: () => {
        const id = selectedLineId ?? cart[cart.length - 1]?.productId;
        if (id) document.getElementById(quantityInputId(id))?.focus();
      },
      F12: completeWithMethod,
    };
    const action = actions[e.key];
    if (action) {
      e.preventDefault();
      if (!e.repeat) action();
      return;
    }

    // The barcode field is nearly always focused; empty, it types nothing.
    const target = e.target as HTMLElement | null;
    const typing =
      !!target &&
      (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
        target.isContentEditable) &&
      !(target === barcodeRef.current && barcodeRef.current.value === "");
    if (typing) return;
    // A scan must not get lost when a button was clicked before it: the focus
    // moves first, so this character already lands in the barcode field.
    if (/^[^\s+=-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      barcodeRef.current?.focus();
      return;
    }
    if (cart.length === 0) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const index = cart.findIndex((c) => c.productId === selectedLineId);
      const next = Math.min(Math.max(index + step, 0), cart.length - 1);
      store.selectLine(cart[next]!.productId);
      return;
    }
    if (!selectedLineId) return;
    const edits: Record<string, (id: string) => void> = {
      Delete: store.removeLine,
      Backspace: store.removeLine,
      "+": store.increment,
      "=": store.increment,
      "-": store.decrement,
    };
    const edit = edits[e.key];
    if (edit) {
      e.preventDefault();
      edit(selectedLineId);
    }
  }
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const headerButton =
    "min-h-11 rounded-lg bg-white/15 px-3 text-sm font-medium hover:bg-white/25";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[var(--bg)]">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-[var(--primary-dark)] px-4 py-2 text-white">
        <div>
          <p className="font-bold tracking-tight">ANAMUR MEDİKAL POS</p>
          <p className="text-sm text-[#f0f5f8]">
            Kasa: {registerLabel ?? "—"} · {user.firstName} {user.lastName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {warehouses.length > 1 ? (
            <label className="flex items-center gap-2 text-sm">
              Depo
              <select
                className="min-h-11 rounded-lg bg-white px-2 font-medium text-slate-900"
                value={warehouseId ?? ""}
                disabled={submitting || attempt !== null}
                onChange={(e) => {
                  changeWarehouse(e.target.value);
                  focusBarcode();
                }}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <CatalogStatus />
          {onOpenLabels ? (
            <button type="button" className={headerButton} onClick={onOpenLabels}>
              Etiket Yönetimi
            </button>
          ) : null}
          {onChangeRegister ? (
            <button
              type="button"
              className={headerButton}
              onClick={onChangeRegister}
            >
              Kasa değiştir
            </button>
          ) : null}
          <button type="button" className={headerButton} onClick={onLogout}>
            Çıkış
          </button>
        </div>
      </header>

      {ready ? (
        // An upright tablet stacks the three areas, products on top.
        <main className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(340px,1fr)_minmax(320px,1.2fr)_250px] lg:grid-rows-1 xl:grid-cols-[minmax(400px,1fr)_minmax(420px,1.35fr)_290px]">
          <div className="order-2 grid min-h-0 lg:order-1">
            <CartPanel
              priced={priced}
              onLineDiscount={openDiscount}
              onQuantityDone={focusBarcode}
            />
          </div>
          <section
            aria-label="Ürünler"
            className="order-1 flex min-h-0 flex-col bg-white p-3 lg:order-2"
          >
            <BarcodeInput
              ref={barcodeRef}
              onChange={setSearch}
              onSubmit={(q) => lookupMutation.mutate(q)}
            />
            <ProductCatalog
              search={search}
              registerId={registerId}
              customerId={customerId}
              onPick={pick}
            />
          </section>
          <div className="order-3 grid min-h-0">
            <SalePanel
              customer={customer}
              total={total}
              empty={cart.length === 0}
              submitting={submitting}
              method={method}
              onMethod={chooseMethod}
              onCustomer={() => setDialog({ type: "customer" })}
              onAccount={() => setDialog({ type: "account" })}
              onClearCustomer={() => {
                setCustomer(null);
                if (method === "ON_ACCOUNT") setMethod(null);
              }}
              onPay={openPayment}
              onComplete={completeWithMethod}
              onDiscount={() => openDiscount()}
              onReturn={() => openReturn()}
              onHistory={() => setDialog({ type: "history" })}
              onClear={() => setDialog({ type: "clear" })}
            />
          </div>
        </main>
      ) : (
        <p className="p-8 text-center text-slate-600">Sepet yükleniyor…</p>
      )}

      {toast ? <Toast message={toast} onClose={() => setToast(null)} /> : null}

      {pending ? (
        <PendingSaleModal
          busy={submitting}
          error={pendingError}
          onRetry={() => void send(attempt)}
          onCheck={() => void checkPending()}
        />
      ) : null}
      {dialog?.type === "customer" ? <CustomerModal onClose={close} /> : null}
      {dialog?.type === "account" && customer ? (
        <AccountModal
          customer={customer}
          canCollect={canCollect(user)}
          onClose={close}
        />
      ) : null}
      {dialog?.type === "discount" ? (
        <DiscountModal productId={dialog.productId} onClose={close} />
      ) : null}
      {dialog?.type === "payment" ? (
        <PaymentModal
          total={total}
          method={method ?? undefined}
          submitting={submitting}
          hasCustomer={!!customer}
          allowCredit={!creditClosed}
          onClose={() => {
            if (!submitting) close();
          }}
          onConfirm={completeSale}
        />
      ) : null}
      {dialog?.type === "return" ? (
        <ReturnModal
          initialSaleNumber={dialog.saleNumber}
          onClose={close}
          onDone={(message) => {
            setToast(message);
            void queryClient.invalidateQueries({ queryKey: ["pos-lookup"] });
          }}
        />
      ) : null}
      {dialog?.type === "history" ? (
        <SaleHistoryModal onClose={close} onReturn={openReturn} />
      ) : null}
      {dialog?.type === "clear" ? (
        <ModalShell title="Sepet temizlensin mi?" onClose={close}>
          <p className="text-sm">
            {cart.length} çeşit ürün, indirimler ve müşteri seçimi kaldırılır.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="min-h-12 rounded-xl border border-[var(--border)] font-semibold"
              onClick={close}
            >
              Vazgeç
            </button>
            <button
              type="button"
              autoFocus
              className="min-h-12 rounded-xl bg-[var(--error)] font-semibold text-white"
              onClick={() => {
                resetSale();
                setMethod(null);
                close();
              }}
            >
              Temizle
            </button>
          </div>
        </ModalShell>
      ) : null}
      {dialog?.type === "pick" ? (
        <ProductPickModal
          products={dialog.products}
          onPick={(p) => {
            pick(p);
            close();
          }}
          onClose={close}
        />
      ) : null}
      {dialog?.type === "success" ? (
        <SaleSuccessModal sale={dialog.sale} onNewSale={close} />
      ) : null}
    </div>
  );
}
