import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PaymentModal } from "./PaymentModal";

describe("PaymentModal", () => {
  it("blocks ON_ACCOUNT without customer", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <PaymentModal
        total="100.00"
        hasCustomer={false}
        submitting={false}
        onClose={() => undefined}
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole("button", { name: "VERESİYE" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/müşteri/i);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("splits into cash, card and credit with a due date", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <PaymentModal
        total="10000.00"
        hasCustomer
        submitting={false}
        onClose={() => undefined}
        onConfirm={onConfirm}
      />,
    );
    const fill = async (label: string, amount: string) => {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), amount);
    };
    await fill("NAKİT tutarı", "4000");
    await user.click(screen.getByRole("button", { name: "+ KART" }));
    await fill("KART tutarı", "2000");
    await user.click(screen.getByRole("button", { name: "+ VERESİYE" }));
    await user.type(screen.getByLabelText(/Veresiye vadesi/), "2099-02-01");
    await user.click(screen.getByRole("button", { name: /SATIŞI TAMAMLA/ }));
    expect(onConfirm).toHaveBeenCalledWith(
      [
        { method: "CASH", amount: 4000 },
        { method: "CARD", amount: 2000 },
        { method: "ON_ACCOUNT", amount: 4000 },
      ],
      "2099-02-01",
    );
  });

  it("refuses credit for a customer without it", async () => {
    const user = userEvent.setup();
    render(
      <PaymentModal
        total="100.00"
        hasCustomer
        allowCredit={false}
        submitting={false}
        onClose={() => undefined}
        onConfirm={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "VERESİYE" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/kapalı/);
  });
});
