"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { clientApiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/base";
import { cartItemCount, formatCartTotal, type CartSummary } from "@/lib/cart";
import { Icon } from "@/components/ui/icon";

export function CartNavLink() {
  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: async () => {
      try {
        return await clientApiFetch<CartSummary>("/cart");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 15_000,
  });

  const cart = cartQuery.data;
  const count = cart ? cartItemCount(cart) : 0;
  const totalLabel = cart && count > 0 ? formatCartTotal(cart) : null;

  return (
    <Link
      href="/cart"
      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-text-secondary transition hover:bg-primary-soft hover:text-primary"
      aria-label={
        count > 0
          ? `Sepetim, ${count} ürün${totalLabel ? `, ${totalLabel}` : ""}`
          : "Sepetim"
      }
    >
      <span className="relative flex flex-col items-center gap-1 text-xs font-semibold">
        <Icon name="cart" className="h-6 w-6" />
        <span className="hidden md:block">Sepetim</span>
        {count > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[1.2rem] items-center justify-center rounded-full bg-error px-1 py-0.5 text-[11px] font-bold leading-none text-white">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </span>
      {totalLabel ? (
        <span className="hidden text-sm font-bold text-primary-dark lg:block">
          {totalLabel}
        </span>
      ) : null}
    </Link>
  );
}
