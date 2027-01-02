import { Decimal } from "decimal.js";

/**
 * "12,50" → "12.50"; null when it is no amount. A dot before exactly three
 * digits is refused, because "1.250" means 1250 to many people here.
 */
export function readAmount(text: string, decimals = 2): string | null {
  const value = text.trim();
  if (!new RegExp(`^\\d{1,8}([.,]\\d{1,${decimals}})?$`).test(value)) return null;
  if (/\.\d{3}$/.test(value)) return null;
  return value.replace(",", ".");
}

export const readRate = (text: string): string | null => {
  const value = readAmount(text || "0");
  return value !== null && Number(value) <= 100 ? value : null;
};

/** The same steps as the API, which decides; this is the preview. */
export function lineTotals(line: {
  quantity: number;
  unitPrice: string;
  discountRate: string;
  taxRate: string;
}) {
  const cents = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const subtotal = cents(new Decimal(line.unitPrice).mul(line.quantity));
  const discount = cents(subtotal.mul(line.discountRate).div(100));
  const tax = cents(subtotal.sub(discount).mul(line.taxRate).div(100));
  return { subtotal, discount, tax, total: subtotal.sub(discount).add(tax) };
}

export function invoiceTotals(lines: ReturnType<typeof lineTotals>[]) {
  const sum = (key: keyof ReturnType<typeof lineTotals>) =>
    lines
      .reduce((total, line) => total.add(line[key]), new Decimal(0))
      .toFixed(2);
  return {
    subtotal: sum("subtotal"),
    discount: sum("discount"),
    tax: sum("tax"),
    total: sum("total"),
  };
}
