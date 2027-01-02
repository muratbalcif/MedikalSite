import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { configurePosHttp } from "../../api/http";
import { usePosStore } from "../../store/pos-store";
import type { AuthUser, PosProductLookup } from "../../types/api";
import { PosPage } from "./PosPage";

const product: PosProductLookup = {
  id: "p1",
  name: "Maske",
  sku: "M1",
  barcode: null,
  vatRate: "20.00",
  unitPrice: "100.00",
  availableStock: 5,
  category: { id: "c1", name: "Maskeler" },
};

it("moves the cart to the prices of the chosen customer", async () => {
  const http = vi.fn((path: string) =>
    Promise.resolve(
      path.startsWith("/pos/products/catalog")
        ? { items: [product], nextCursor: null }
        : [
            {
              ...product,
              unitPrice: path.includes("customerId=c9") ? "70.00" : "100.00",
            },
          ],
    ),
  );
  configurePosHttp(http as never);
  usePosStore.getState().addProduct(product);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PosPage
        user={{ firstName: "A", lastName: "B", roles: [], permissions: [] } as unknown as AuthUser}
        onLogout={() => undefined}
      />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(http).toHaveBeenCalled());
  act(() =>
    usePosStore.getState().setCustomer({
      id: "c9",
      name: "Firma",
      phone: null,
      balance: "0",
      creditLimit: null,
      allowCredit: false,
    }),
  );
  await waitFor(() =>
    expect(usePosStore.getState().cart[0].unitPrice).toBe("70.00"),
  );
  expect(await screen.findByText("Sepetteki fiyatlar güncellendi")).toBeTruthy();
});
