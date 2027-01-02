import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BarcodeInput } from "./BarcodeInput";
import { createRef } from "react";

describe("BarcodeInput", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("submits on Enter", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const ref = createRef<HTMLInputElement>();
    render(<BarcodeInput ref={ref} onSubmit={onSubmit} />);
    const input = screen.getByPlaceholderText(/Barkod okutun/);
    await user.type(input, "8691234567890{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("8691234567890");
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("submits on Tab from a scanner; an empty field lets Tab move on", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <>
        <BarcodeInput onSubmit={onSubmit} />
        <button type="button">Sonraki</button>
      </>,
    );
    const input = screen.getByPlaceholderText(/Barkod okutun/);
    await user.type(input, "869{Tab}");
    expect(onSubmit).toHaveBeenCalledWith("869");
    expect(input).toHaveFocus();
    await user.tab();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(input).not.toHaveFocus();
  });

  it("asks for the on-screen keyboard only after a tap", async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLInputElement>();
    render(<BarcodeInput ref={ref} onSubmit={vi.fn()} />);
    const input = screen.getByPlaceholderText(/Barkod okutun/);
    act(() => ref.current?.focus());
    expect(input).toHaveAttribute("inputmode", "none");
    await user.click(input);
    expect(input).toHaveAttribute("inputmode", "text");
    await user.keyboard("869{Enter}");
    expect(input).toHaveAttribute("inputmode", "none");
  });
});
