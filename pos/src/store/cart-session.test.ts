import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PosProductLookup } from "../types/api";

const disk = new Map<string, unknown>();
vi.mock("./idb", () => ({
  idbGet: (key: string) => Promise.resolve(structuredClone(disk.get(key))),
  idbPut: (key: string, value: unknown) =>
    Promise.resolve(disk.set(key, structuredClone(value))),
  idbDelete: (key: string) => Promise.resolve(disk.delete(key)),
}));
const { cartSaved, closeCart, openCart } = await import("./cart-session");
const { usePosStore } = await import("./pos-store");

const product: PosProductLookup = {
  id: "p1",
  name: "Maske",
  sku: "M1",
  barcode: null,
  vatRate: "20.00",
  unitPrice: "100.00",
  availableStock: 5,
};
const state = () => usePosStore.getState();
const names = () => state().cart.map((c) => `${c.name}×${c.quantity}`);

beforeEach(async () => {
  closeCart();
  await cartSaved();
  disk.clear();
});

describe("saved cart", () => {
  it("is there after the app was closed, with discounts and customer id only", async () => {
    await openCart("u1", "r1");
    state().addProduct(product);
    state().setQuantity("p1", 3);
    state().setLineDiscount("p1", { type: "percent", value: "10" });
    state().setCartDiscount({ type: "amount", value: "5" });
    state().setCustomer({
      id: "c1",
      name: "Ayşe Gizli",
      phone: "05550000000",
      balance: "123.45",
      creditLimit: null,
      allowCredit: true,
    });
    await cartSaved();
    const stored = JSON.stringify([...disk]);
    for (const secret of ["Ayşe", "0555", "123.45"]) {
      expect(stored).not.toContain(secret);
    }

    closeCart();
    expect(state().cart).toEqual([]);
    await openCart("u1", "r1");
    expect(names()).toEqual(["Maske×3"]);
    expect(state().cart[0]!.discount).toEqual({ type: "percent", value: "10" });
    expect(state().cartDiscount).toEqual({ type: "amount", value: "5" });
    expect(state().customer?.id).toBe("c1");
  });

  it("belongs to one user at one register", async () => {
    await openCart("u1", "r1");
    state().addProduct(product);
    await openCart("u2", "r1");
    expect(names()).toEqual([]);
    await openCart("u1", "r2");
    expect(names()).toEqual([]);
    state().addProduct({ ...product, id: "p2", name: "Eldiven" });
    await openCart("u1", "r1");
    expect(names()).toEqual(["Maske×1"]);
    await openCart("u1", "r2");
    expect(names()).toEqual(["Eldiven×1"]);
  });

  it("a slow load does not overwrite the cart opened after it", async () => {
    await openCart("u1", "r1");
    state().addProduct(product);
    await cartSaved();
    const slow = openCart("u1", "r1");
    await openCart("u2", "r1");
    await slow;
    expect(names()).toEqual([]);
  });

  it("is removed when the sale is reset", async () => {
    await openCart("u1", "r1");
    state().addProduct(product);
    await cartSaved();
    expect(disk.size).toBe(1);
    state().resetSale();
    await cartSaved();
    expect(disk.size).toBe(0);
  });

  it("a sale without an answer comes back as uncertain, with its key", async () => {
    await openCart("u1", "r1");
    state().addProduct(product);
    const body = { registerId: "r1", items: [], payments: [] };
    state().setAttempt({ key: "k1", body, uncertain: false });
    await cartSaved();
    closeCart();
    await openCart("u1", "r1");
    expect(state().attempt).toEqual({ key: "k1", body, uncertain: true });
  });
});
