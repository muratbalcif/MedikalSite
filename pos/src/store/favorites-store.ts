import { create } from "zustand";
import { idbGet, idbPut } from "./idb";

interface FavoritesState {
  registerId: string | null;
  ids: string[];
  load: (registerId: string) => Promise<void>;
  toggle: (productId: string) => void;
}

const keyOf = (registerId: string) => `favorites:${registerId}`;

/** Favourite products of one register, kept on this computer. */
export const useFavoritesStore = create<FavoritesState>((set, get) => ({
  registerId: null,
  ids: [],

  load: async (registerId) => {
    set({ registerId: null, ids: [] });
    const ids = await idbGet<string[]>(keyOf(registerId)).catch(() => undefined);
    set({ registerId, ids: ids ?? [] });
  },

  toggle: (productId) => {
    const { registerId, ids } = get();
    if (!registerId) return;
    const next = ids.includes(productId)
      ? ids.filter((id) => id !== productId)
      : [...ids, productId];
    set({ ids: next });
    idbPut(keyOf(registerId), next).catch((error: unknown) =>
      console.error("Favoriler kaydedilemedi", error),
    );
  },
}));
