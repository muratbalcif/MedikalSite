import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, configurePosHttp } from "../api/http";
import type { PosProductLookup } from "../types/api";
import { CatalogStatus } from "../components/CatalogStatus";
import { usePosStore } from "./pos-store";
import { searchCatalog, searchProducts, useCatalogStore } from "./catalog-store";

const product = (
  id: string,
  name: string,
  extra: Partial<PosProductLookup> = {},
): PosProductLookup => ({
  id,
  name,
  sku: `SKU-${id}`,
  barcode: null,
  vatRate: "20.00",
  unitPrice: "10.00",
  availableStock: 5,
  category: { id: "c1", name: "Maskeler" },
  ...extra,
});

const http = vi.fn();
configurePosHttp(http as never);
const offline = new ApiError(0, "API'ye ulaşılamadı", null);

beforeEach(() => {
  http.mockReset();
  useCatalogStore.setState({ items: [], syncedAt: null, offline: false, error: null });
});

describe("searchCatalog", () => {
  const items = [
    product("1", "İğne Ucu 869"),
    product("2", "Maske", { barcode: "869" }),
    product("3", "Eldiven", { category: { id: "c2", name: "Eldivenler" } }),
  ];

  it("puts the exact barcode first and matches Turkish letters", () => {
    expect(searchCatalog(items, "869").map((p) => p.id)).toEqual(["2", "1"]);
    expect(searchCatalog(items, "iğne").map((p) => p.id)).toEqual(["1"]);
    expect(searchCatalog(items, "sku-3").map((p) => p.id)).toEqual(["3"]);
  });

  it("finds every word in name, brand or model, in any order and case", () => {
    const list = [
      product("1", "IŞIKLI Büyüteç", { brand: "Ömron", model: "M2 Basic" }),
      product("2", "Büyüteç", { brand: "Beurer" }),
    ];
    const ids = (q: string) => searchCatalog(list, q).map((p) => p.id);
    expect(ids("ışıklı")).toEqual(["1"]);
    expect(ids("isikli BUYUTEC")).toEqual(["1"]);
    expect(ids("omron m2")).toEqual(["1"]);
    expect(ids("beurer büyüteç")).toEqual(["2"]);
    expect(ids("beurer m2")).toEqual([]);
  });

  it("a top category holds the products of its sub categories", () => {
    const sub = product("4", "Cerrahi Eldiven", {
      category: {
        id: "c3",
        name: "Cerrahi",
        path: [
          { id: "c2", name: "Eldivenler" },
          { id: "c3", name: "Cerrahi" },
        ],
      },
    });
    const ids = (c: string) =>
      searchCatalog([...items, sub], "", c).map((p) => p.id);
    expect(ids("c2")).toEqual(["4", "3"]);
    expect(ids("c3")).toEqual(["4"]);
  });

  it("filters by category without a search text", () => {
    expect(searchCatalog(items, "", "c2").map((p) => p.id)).toEqual(["3"]);
  });
});

describe("offline catalog", () => {
  it("reads every page and replaces the previous list", async () => {
    useCatalogStore.setState({ items: [product("old", "Kapatılan")], syncedAt: 1 });
    http
      .mockResolvedValueOnce({ items: [product("1", "Maske")], nextCursor: "1" })
      .mockResolvedValueOnce({ items: [product("2", "Eldiven")], nextCursor: null });
    await useCatalogStore.getState().sync();
    expect(http.mock.calls.map(([path]) => path as string)).toEqual([
      "/pos/products/catalog",
      "/pos/products/catalog?cursor=1",
    ]);
    expect(useCatalogStore.getState().items.map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("keeps the old list when a later page fails", async () => {
    useCatalogStore.setState({ items: [product("old", "Maske")], syncedAt: 1 });
    http
      .mockResolvedValueOnce({ items: [product("1", "Yeni")], nextCursor: "1" })
      .mockRejectedValueOnce(offline);
    await useCatalogStore.getState().sync();
    expect(useCatalogStore.getState()).toMatchObject({ offline: true, syncing: false });
    expect(useCatalogStore.getState().items[0].id).toBe("old");
  });

  it("answers from the saved list only while the API is unreachable", async () => {
    useCatalogStore.setState({ items: [product("1", "Maske")], syncedAt: 1 });
    http.mockRejectedValueOnce(offline);
    expect((await searchProducts("maske")).map((p) => p.id)).toEqual(["1"]);
    expect(useCatalogStore.getState().offline).toBe(true);

    http
      .mockResolvedValueOnce([product("1", "Maske", { unitPrice: "12.00" })])
      .mockResolvedValueOnce({ items: [product("1", "Maske")], nextCursor: null });
    expect((await searchProducts("maske"))[0].unitPrice).toBe("12.00");
    expect(useCatalogStore.getState().offline).toBe(false);

    const denied = new ApiError(403, "Yetki yok", null);
    http.mockRejectedValueOnce(denied);
    await expect(searchProducts("maske")).rejects.toBe(denied);
  });
});

describe("back online", () => {
  it("syncs again after the first live answer", async () => {
    useCatalogStore.setState({ items: [], syncedAt: 1, offline: true });
    http
      .mockResolvedValueOnce([product("1", "Maske")])
      .mockResolvedValueOnce({ items: [product("2", "Yeni")], nextCursor: null });
    await searchProducts("maske");
    await vi.waitFor(() =>
      expect(useCatalogStore.getState().items.map((p) => p.id)).toEqual(["2"]),
    );
    expect(useCatalogStore.getState().offline).toBe(false);
  });

  it("retries a failed sync by itself", async () => {
    vi.useFakeTimers();
    http
      .mockRejectedValueOnce(offline)
      .mockResolvedValue({ items: [product("1", "Maske")], nextCursor: null });
    const view = render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(CatalogStatus),
      ),
    );
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(useCatalogStore.getState().offline).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(useCatalogStore.getState()).toMatchObject({ offline: false });
    expect(useCatalogStore.getState().items).toHaveLength(1);
    view.unmount();
    vi.useRealTimers();
  });
});

describe("cart prices", () => {
  it("follow the current price and keep quantity", () => {
    const store = usePosStore.getState();
    store.addProduct(product("1", "Maske"));
    store.increment("1");
    expect(store.reprice([product("1", "Maske")])).toBe(false);
    expect(
      store.reprice([product("1", "Maske", { unitPrice: "8.00", availableStock: 2 })]),
    ).toBe(true);
    expect(usePosStore.getState().cart).toMatchObject([
      { quantity: 2, unitPrice: "8.00", availableStock: 2 },
    ]);
    store.resetSale();
  });
});
