import { idbDelete, idbGet, idbPut } from "./idb";
import { usePosStore, type PosState } from "./pos-store";

/** The customer is kept by id only; name, phone and balance are read again. */
type CartSnapshot = Pick<PosState, "cart" | "cartDiscount" | "attempt"> & {
  customerId: string | null;
};

let openKey: string | null = null;
let generation = 0;
let writes: Promise<unknown> = Promise.resolve();

function save(key: string, state: PosState): void {
  const { cart, cartDiscount, attempt, customer } = state;
  const snapshot: CartSnapshot = {
    cart,
    cartDiscount,
    attempt,
    customerId: customer?.id ?? null,
  };
  const empty = cart.length === 0 && !attempt && !customer;
  // One after the other, so an older cart can never overwrite a newer one.
  writes = writes
    .then(() => (empty ? idbDelete(key) : idbPut(key, snapshot)))
    .catch((error: unknown) => console.error("Sepet kaydedilemedi", error));
}

usePosStore.subscribe((state, before) => {
  if (!openKey) return;
  if (
    state.cart !== before.cart ||
    state.cartDiscount !== before.cartDiscount ||
    state.attempt !== before.attempt ||
    state.customer?.id !== before.customer?.id
  ) {
    save(openKey, state);
  }
});

/** Resolves once every change so far is on disk. */
export const cartSaved = () => writes;

/** Shows the saved cart of this user at this register. */
export async function openCart(
  userId: string,
  registerId: string,
): Promise<void> {
  closeCart();
  const mine = generation;
  const key = `cart:${userId}:${registerId}`;
  await writes;
  const saved = await idbGet<CartSnapshot>(key).catch((error: unknown) => {
    console.error("Kayıtlı sepet okunamadı", error);
    return undefined;
  });
  if (mine !== generation) return;
  usePosStore.setState({
    cart: saved?.cart ?? [],
    cartDiscount: saved?.cartDiscount ?? null,
    // The app closed before the answer came: the sale may have been recorded.
    attempt: saved?.attempt ? { ...saved.attempt, uncertain: true } : null,
    customer: saved?.customerId
      ? {
          id: saved.customerId,
          name: "Seçili müşteri",
          phone: null,
          balance: null,
          creditLimit: null,
          allowCredit: false,
        }
      : null,
  });
  openKey = key;
}

/** Takes the cart off the screen; the saved copy stays for its owner. */
export function closeCart(): void {
  generation += 1;
  openKey = null;
  usePosStore.getState().resetSale();
}
