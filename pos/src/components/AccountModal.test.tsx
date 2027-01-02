import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { collectPayment, getCustomerAccount } from "../api/customers";
import { ApiError } from "../api/http";
import { usePosStore, type SelectedCustomer } from "../store/pos-store";
import { AccountModal } from "./AccountModal";

vi.mock("../api/customers");

const customer: SelectedCustomer = {
  id: "c1",
  name: "Ayşe Yılmaz",
  phone: null,
  balance: "300.00",
  creditLimit: null,
  allowCredit: true,
};

function open(canCollect: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountModal
        customer={customer}
        canCollect={canCollect}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
}

describe("AccountModal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    usePosStore.setState({ customer, registerId: "r1" });
    vi.mocked(getCustomerAccount).mockResolvedValue({
      balance: "300.00",
      overdue: "300.00",
      allowCredit: true,
      creditLimit: null,
      creditLeft: null,
      debts: [
        {
          debtId: "d1",
          installmentId: null,
          position: null,
          count: null,
          label: "POS-1",
          dueDate: "2027-01-01",
          open: "300.00",
          status: "OVERDUE",
        },
      ],
    });
  });

  it("shows debts but no form without the right", async () => {
    open(false);
    expect(await screen.findByText(/Vade 01\.01\.2027 · Gecikti/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "TAHSİL ET" })).toBeNull();
  });

  it("tries a lost payment again with the same request", async () => {
    const user = userEvent.setup();
    vi.mocked(collectPayment)
      .mockRejectedValueOnce(new ApiError(0, "Bağlantı yok", null))
      .mockResolvedValueOnce({
        code: "TAH-000001",
        balance: "199.50",
        onAccount: "0.00",
      });
    open(true);
    await user.type(await screen.findByLabelText("Tahsil edilen tutar"), "0");
    await user.click(screen.getByRole("button", { name: "TAHSİL ET" }));
    expect(collectPayment).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Tahsil edilen tutar"));
    await user.type(screen.getByLabelText("Tahsil edilen tutar"), "100,50");
    await user.click(screen.getByRole("button", { name: "TAHSİL ET" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bağlantı yok");
    await user.click(screen.getByRole("button", { name: "TAHSİL ET" }));
    expect(await screen.findByRole("status")).toHaveTextContent("TAH-000001");
    const [first, second] = vi.mocked(collectPayment).mock.calls;
    expect(first![1]).toMatchObject({ amount: "100.50", method: "CASH" });
    expect(second![1].requestId).toBe(first![1].requestId);
    expect(usePosStore.getState().customer?.balance).toBe("199.50");
  });
});
