import { create } from "zustand";
import type {
  CreatePosSaleRequest,
  PosProductLookup,
  PosWarehouse,
} from "../types/api";
import type { Discount } from "../utils/cart";
import { money } from "../utils/money";

export interface CartLine {
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  unitPrice: string;
  quantity: number;
  vatRate: string;
  imageUrl: string | null;
  discount: Discount | null;
  availableStock: number;
}

export interface SelectedCustomer {
  id: string;
  name: string;
  phone: string | null;
  /** Null until the details are loaded. */
  balance: string | null;
  creditLimit: string | null;
  allowCredit: boolean;
}

/** A sale that was sent, kept until the API says what became of it. */
export interface SaleAttempt {
  key: string;
  body: CreatePosSaleRequest;
  /** An earlier try with this key got no answer. */
  uncertain: boolean;
}

export interface PosState {
  registerId: string | null;
  registerLabel: string | null;
  warehouses: PosWarehouse[];
  /** Null while the API is older: it then uses its only stock. */
  warehouseId: string | null;
  cart: CartLine[];
  selectedLineId: string | null;
  customer: SelectedCustomer | null;
  cartDiscount: Discount | null;
  attempt: SaleAttempt | null;
  addProduct: (product: PosProductLookup) => void;
  /** Brings cart lines to current prices; true when one changed. */
  reprice: (products: PosProductLookup[]) => boolean;
  setQuantity: (productId: string, quantity: number) => void;
  increment: (productId: string) => void;
  decrement: (productId: string) => void;
  removeLine: (productId: string) => void;
  selectLine: (productId: string | null) => void;
  setCustomer: (customer: SelectedCustomer | null) => void;
  setRegister: (id: string, label: string, warehouses?: PosWarehouse[]) => void;
  setLineDiscount: (productId: string, discount: Discount | null) => void;
  setCartDiscount: (discount: Discount | null) => void;
  setAttempt: (attempt: SaleAttempt | null) => void;
  resetSale: () => void;
}

export const usePosStore = create<PosState>((set, get) => ({
  registerId: null,
  registerLabel: null,
  warehouses: [],
  warehouseId: null,
  cart: [],
  selectedLineId: null,
  customer: null,
  cartDiscount: null,
  attempt: null,

  addProduct: (product) => {
    if (!product.unitPrice) return;
    set((state) => {
      const existing = state.cart.find((c) => c.productId === product.id);
      if (existing) {
        return {
          cart: state.cart.map((c) =>
            c.productId === product.id
              ? {
                  ...c,
                  quantity: c.quantity + 1,
                  availableStock: product.availableStock,
                }
              : c,
          ),
          selectedLineId: product.id,
        };
      }
      return {
        cart: [
          ...state.cart,
          {
            productId: product.id,
            name: product.name,
            sku: product.sku,
            barcode: product.barcode,
            unitPrice: product.unitPrice!,
            quantity: 1,
            vatRate: product.vatRate,
            imageUrl: product.imageUrl ?? null,
            discount: null,
            availableStock: product.availableStock,
          },
        ],
        selectedLineId: product.id,
      };
    });
  },

  reprice: (products) => {
    const byId = new Map(products.map((p) => [p.id, p]));
    let changed = false;
    const cart = get().cart.map((line) => {
      const product = byId.get(line.productId);
      if (!product?.unitPrice) return line;
      if (!money(product.unitPrice).equals(money(line.unitPrice))) {
        changed = true;
      }
      return {
        ...line,
        unitPrice: product.unitPrice,
        vatRate: product.vatRate,
        availableStock: product.availableStock,
      };
    });
    set({ cart });
    return changed;
  },

  setQuantity: (productId, quantity) => {
    const q = Math.max(1, Math.floor(quantity));
    set((state) => ({
      cart: state.cart.map((c) =>
        c.productId === productId ? { ...c, quantity: q } : c,
      ),
    }));
  },

  increment: (productId) => {
    set((state) => ({
      cart: state.cart.map((c) =>
        c.productId === productId ? { ...c, quantity: c.quantity + 1 } : c,
      ),
    }));
  },

  decrement: (productId) => {
    set((state) => ({
      cart: state.cart.map((c) =>
        c.productId === productId
          ? { ...c, quantity: Math.max(1, c.quantity - 1) }
          : c,
      ),
    }));
  },

  removeLine: (productId) => {
    set((state) => ({
      cart: state.cart.filter((c) => c.productId !== productId),
      selectedLineId:
        state.selectedLineId === productId ? null : state.selectedLineId,
    }));
  },

  selectLine: (productId) => set({ selectedLineId: productId }),

  setCustomer: (customer) => set({ customer }),

  setRegister: (id, label, warehouses = []) =>
    set({
      registerId: id,
      registerLabel: label,
      warehouses,
      warehouseId: warehouses[0]?.id ?? null,
    }),

  setLineDiscount: (productId, discount) =>
    set((state) => ({
      cart: state.cart.map((c) =>
        c.productId === productId ? { ...c, discount } : c,
      ),
    })),

  setCartDiscount: (cartDiscount) => set({ cartDiscount }),

  setAttempt: (attempt) => set({ attempt }),

  resetSale: () =>
    set({
      cart: [],
      selectedLineId: null,
      customer: null,
      cartDiscount: null,
      attempt: null,
    }),
}));
