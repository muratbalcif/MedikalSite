import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, configurePosHttp } from "../../api/http";
import type { AuthUser, PosProductLookup } from "../../types/api";

const disk = new Map<string, unknown>();
vi.mock("../../store/idb", () => ({
  idbGet: (key: string) => Promise.resolve(structuredClone(disk.get(key))),
  idbPut: (key: string, value: unknown) =>
    Promise.resolve(disk.set(key, structuredClone(value))),
  idbDelete: (key: string) => Promise.resolve(disk.delete(key)),
}));
const { usePosStore } = await import("../../store/pos-store");
const { useCatalogStore } = await import("../../store/catalog-store");
const { PosPage } = await import("./PosPage");

const product: PosProductLookup = {
  id: "p1",
  name: "Maske",
  sku: "M1",
  barcode: "869",
  vatRate: "20.00",
  unitPrice: "100.00",
  availableStock: 2,
  category: { id: "c1", name: "Maskeler" },
};
const glove = { ...product, id: "p2", name: "Eldiven", sku: "E1", barcode: "870" };
const sale = {
  id: "s1",
  saleNumber: "POS-1",
  status: "COMPLETED",
  grandTotal: "100.00",
  items: [],
  payments: [],
};
type Options = { method?: string; body?: string; headers?: Record<string, string> };
type Sent = { key: string; body: Record<string, unknown> };
let sent: Sent[];
let answers: (() => Promise<unknown>)[];
let byKey: () => Promise<unknown>;
let customerPrice: string;

const http = vi.fn((path: string, options: Options = {}): Promise<unknown> => {
  if (path === "/pos/sales") {
    sent.push({
      key: options.headers!["Idempotency-Key"]!,
      body: (typeof options.body === "string"
        ? JSON.parse(options.body)
        : options.body) as Sent["body"],
    });
    return answers.shift()!();
  }
  if (path.startsWith("/pos/sales/by-key/")) return byKey();
  if (path.startsWith("/pos/products/catalog")) {
    return Promise.resolve({ items: [product, glove], nextCursor: null });
  }
  if (path.startsWith("/pos/products/lookup")) {
    const q = new URLSearchParams(path.split("?")[1]).get("q");
    return Promise.resolve([product, glove].filter((p) => p.barcode === q));
  }
  if (path.startsWith("/pos/products?")) {
    return Promise.resolve([
      {
        ...product,
        unitPrice: path.includes("customerId=c9") ? customerPrice : "100.00",
      },
    ]);
  }
  return Promise.resolve([]);
});

const user = (extra: Partial<AuthUser> = {}) =>
  ({
    id: "u1",
    firstName: "A",
    lastName: "B",
    roles: ["SUPER_ADMIN"],
    permissions: [],
    ...extra,
  }) as unknown as AuthUser;
async function open(who = user()) {
  usePosStore.setState({ registerId: "r1", registerLabel: "Kasa 1" });
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PosPage user={who} onLogout={() => undefined} />
    </QueryClientProvider>,
  );
  const input = await screen.findByPlaceholderText(/Barkod okutun/);
  await waitFor(() => expect(input).toHaveFocus());
  return view;
}
const state = () => usePosStore.getState();
const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const refuse = (status: number, message: string) => () =>
  Promise.reject(new ApiError(status, message, null));
const scan = async (...codes: string[]) => {
  for (const code of codes) await userEvent.keyboard(`${code}{Enter}`);
};
const payCash = async () => {
  await userEvent.click(screen.getByRole("button", { name: "NAKİT" }));
  await userEvent.keyboard("{F12}");
};

beforeEach(() => {
  configurePosHttp(http as never);
  http.mockClear();
  disk.clear();
  localStorage.clear();
  sent = [];
  answers = [];
  byKey = () => Promise.resolve(sale);
  customerPrice = "70.00";
  useCatalogStore.setState({ items: [], syncedAt: null, offline: false, error: null });
  usePosStore.setState({ warehouses: [], warehouseId: null });
});

it("moves the cart to the prices of the chosen customer", async () => {
  await open();
  await scan("869");
  await waitFor(() => expect(state().cart).toHaveLength(1));
  act(() =>
    state().setCustomer({
      id: "c9",
      name: "Firma",
      phone: null,
      balance: "0",
      creditLimit: null,
      allowCredit: false,
    }),
  );
  await waitFor(() => expect(state().cart[0]!.unitPrice).toBe("70.00"));
  expect(await screen.findByText("Sepetteki fiyatlar güncellendi")).toBeTruthy();
});

describe("selling with the keyboard", () => {
  it("scans, warns about stock, and completes with F12", async () => {
    answers = [() => Promise.resolve(sale)];
    await open();
    await scan("869", "869", "869");
    await waitFor(() => expect(state().cart[0]!.quantity).toBe(3));
    expect(screen.getByText("Stok yetersiz: 2 adet var")).toBeTruthy();
    expect(screen.getByTestId("grand-total")).toHaveTextContent("₺300,00");

    await userEvent.keyboard("{F10}2{Enter}");
    expect(state().cart[0]!.quantity).toBe(2);
    await payCash();
    expect(await screen.findByText("POS-1")).toBeTruthy();
    expect(sent[0]!.body).toMatchObject({
      registerId: "r1",
      items: [{ productId: "p1", quantity: 2, discountAmount: 0 }],
      payments: [{ method: "CASH", amount: 200 }],
    });
    expect(state().cart).toEqual([]);
    expect(state().attempt).toBeNull();
    await waitFor(() => expect([...disk.keys()]).toEqual(["products"]));
  });

  it("sends line and cart discounts", async () => {
    answers = [() => Promise.resolve(sale)];
    await open();
    await scan("869", "869");
    await waitFor(() => expect(state().cart[0]?.quantity).toBe(2));
    await userEvent.click(screen.getByRole("button", { name: "İndirim ekle" }));
    await userEvent.keyboard("10{Enter}");
    await userEvent.keyboard("{F6}");
    await userEvent.click(screen.getByRole("button", { name: "Tutar (₺)" }));
    await userEvent.type(screen.getByLabelText("İndirim değeri"), "5,50{Enter}");
    expect(screen.getByTestId("grand-total")).toHaveTextContent("₺174,50");
    await payCash();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({
      items: [{ productId: "p1", quantity: 2, discountAmount: 20 }],
      cartDiscountAmount: 5.5,
      payments: [{ method: "CASH", amount: 174.5 }],
    });
  });

  it("without pos.discount no discount can be opened", async () => {
    await open(user({ roles: ["POS_CASHIER"], permissions: ["pos.sell"] }));
    await scan("869");
    await waitFor(() => expect(state().cart).toHaveLength(1));
    await userEvent.keyboard("{F6}");
    expect(screen.queryByLabelText("İndirim değeri")).toBeNull();
    expect(screen.getByText(/İndirim yetkisi yok/)).toBeTruthy();
  });
});

describe("one sale only", () => {
  const fill = async () => {
    await scan("869");
    await waitFor(() => expect(state().cart).toHaveLength(1));
  };

  it("a double click sends one request", async () => {
    let done: (value: unknown) => void = () => undefined;
    answers = [() => new Promise((resolve) => (done = resolve))];
    await open();
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "NAKİT" }));
    const button = screen.getByRole("button", { name: /SATIŞI TAMAMLA/ });
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    await userEvent.keyboard("{F12}");
    await act(async () => done(sale));
    expect(await screen.findByText("POS-1")).toBeTruthy();
    expect(sent).toHaveLength(1);
  });

  it("a lost answer locks the cart and is retried with the same key and body", async () => {
    answers = [lost, refuse(401, "Oturum"), () => Promise.resolve(sale)];
    await open();
    await fill();
    await payCash();
    const title = "Satışın sonucu alınamadı";
    const retry = async () =>
      userEvent.click(await screen.findByRole("button", { name: "Tekrar dene" }));
    await screen.findByRole("dialog", { name: title });
    await userEvent.keyboard("{Escape}");
    await retry();
    // 401 says nothing about the first try.
    await waitFor(() => expect(sent).toHaveLength(2));
    await retry();
    expect(await screen.findByText("POS-1")).toBeTruthy();
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[2]).toEqual(sent[0]);
  });

  it("after a restart the question is still there and the check finds the sale", async () => {
    answers = [lost];
    const view = await open();
    await fill();
    await payCash();
    await screen.findByRole("button", { name: "Tekrar dene" });
    view.unmount();
    expect(state().cart).toEqual([]);

    usePosStore.setState({ registerId: "r1" });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PosPage user={user()} onLogout={() => undefined} />
      </QueryClientProvider>,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /kontrol et/ }),
    );
    expect(await screen.findByText("POS-1")).toBeTruthy();
    expect(state().cart).toEqual([]);
  });

  it("when the API has no such sale the cart opens again and gets a new key", async () => {
    answers = [lost, () => Promise.resolve(sale)];
    byKey = refuse(404, "POS satış bulunamadı");
    await open();
    await fill();
    await payCash();
    await userEvent.click(
      await screen.findByRole("button", { name: /kontrol et/ }),
    );
    await waitFor(() => expect(state().attempt).toBeNull());
    expect(state().cart).toHaveLength(1);
    await userEvent.keyboard("{F12}");
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });

  it("a 404 of an API without the address keeps the sale locked", async () => {
    answers = [lost];
    byKey = refuse(404, "Cannot GET /pos/sales/by-key/x");
    await open();
    await fill();
    await payCash();
    await userEvent.click(
      await screen.findByRole("button", { name: /kontrol et/ }),
    );
    await screen.findByRole("alert");
    expect(state().attempt?.uncertain).toBe(true);
  });

  it("a refusal keeps the cart; the changed cart gets a new key", async () => {
    answers = [refuse(409, "Insufficient stock"), () => Promise.resolve(sale)];
    await open();
    await fill();
    await payCash();
    await waitFor(() => expect(state().attempt).toBeNull());
    expect(state().cart).toHaveLength(1);
    await scan("870");
    await waitFor(() => expect(state().cart).toHaveLength(2));
    await userEvent.keyboard("{F12}");
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });
});

it("filters the catalog while typing and keeps favourites per register", async () => {
  await open();
  const products = screen.getByRole("region", { name: "Ürünler" });
  await within(products).findByText("Maske");
  await userEvent.keyboard("eldi");
  await waitFor(() => expect(within(products).queryByText("Maske")).toBeNull());
  await userEvent.click(screen.getByRole("button", { name: "Eldiven: favori" }));
  expect(disk.get("favorites:r1")).toEqual(["p2"]);
});

it("does not send a sale that is larger than the stock", async () => {
  await open();
  await scan("869", "869", "869");
  await waitFor(() => expect(state().cart[0]?.quantity).toBe(3));
  await payCash();
  await screen.findByText(/satış yapılamaz: Maske \(2 adet var\)/);
  expect(sent).toHaveLength(0);
});

it("sells from the chosen warehouse and shows its stock", async () => {
  usePosStore.setState({
    warehouses: [
      { id: "w1", name: "Ana Depo" },
      { id: "w2", name: "Şube" },
    ],
    warehouseId: "w1",
  });
  answers = [() => Promise.resolve(sale)];
  await open();
  await scan("869");
  await waitFor(() => expect(state().cart).toHaveLength(1));
  await userEvent.selectOptions(screen.getByLabelText("Depo"), "Şube");
  await waitFor(() =>
    expect(http.mock.calls.map(([path]) => path)).toContain(
      "/pos/products/catalog?warehouseId=w2",
    ),
  );
  await waitFor(() => expect(disk.has("products:w2")).toBe(true));
  await payCash();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]!.body.warehouseId).toBe("w2");
});

it("refunds damaged goods without putting them back into stock", async () => {
  const item = {
    id: "i1",
    productName: "Maske",
    quantity: 1,
    lineTotal: "100.00",
  };
  const normal = http.getMockImplementation()!;
  const returned: unknown[] = [];
  http.mockImplementation((path: string, options: Options = {}) => {
    if (path.startsWith("/pos/sales/by-number/")) {
      return Promise.resolve({ ...sale, items: [item] });
    }
    if (path === "/pos/sales/s1/returns") {
      returned.push(options.body);
      return Promise.resolve({ totalAmount: "100.00" });
    }
    return normal(path, options);
  });
  await open();
  await userEvent.keyboard("{F9}");
  await userEvent.type(screen.getByPlaceholderText("POS-…"), "POS-0001{Enter}");
  const count = await screen.findByLabelText("Maske iade adedi");
  await userEvent.clear(count);
  await userEvent.type(count, "1");
  await userEvent.click(screen.getByLabelText(/Maske hasarlı/));
  await userEvent.click(screen.getByRole("button", { name: "İadeyi onayla" }));
  await waitFor(() => expect(returned).toHaveLength(1));
  expect(returned[0]).toEqual({
    items: [{ saleItemId: "i1", quantity: 1, restock: false }],
  });
  http.mockImplementation(normal);
});
