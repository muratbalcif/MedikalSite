"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { clientApiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/base";
import { useHydrated } from "@/lib/use-hydrated";

export function FavoriteButton({
  productId,
  productSlug,
}: {
  productId: string;
  productSlug: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // One shared request for every card on the page; guests get null.
  const { data: favorites } = useQuery({
    queryKey: ["favorites"],
    queryFn: async () => {
      try {
        return await clientApiFetch<{ productId: string }[]>("/favorites");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
  });
  const hydrated = useHydrated();
  const active = Boolean(
    hydrated && favorites?.some((favorite) => favorite.productId === productId),
  );
  const [pending, setPending] = useState(false);

  async function toggle() {
    if (pending) return;
    setPending(true);
    try {
      if (active) {
        await clientApiFetch(`/favorites/${productId}`, { method: "DELETE" });
      } else {
        await clientApiFetch(`/favorites/${productId}`, { method: "POST" });
      }
      await queryClient.invalidateQueries({ queryKey: ["favorites"] });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        router.push(`/login?next=/products/${productSlug}`);
        return;
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      aria-label="Favorilere ekle"
      aria-pressed={active}
      disabled={pending}
      onClick={() => void toggle()}
      className="absolute right-2 top-2 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-muted shadow-sm transition hover:text-error disabled:opacity-60"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill={active ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
        className={active ? "text-error" : undefined}
      >
        <path d="M12 21s-7-4.6-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 11c0 5.4-7 10-7 10z" />
      </svg>
    </button>
  );
}
