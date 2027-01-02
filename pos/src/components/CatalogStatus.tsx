import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCatalogStore } from "../store/catalog-store";

const SYNC_EVERY_MS = 5 * 60 * 1000;
const RETRY_MS = 30 * 1000;

/** Keeps the saved product list fresh and shows how old it is. */
export function CatalogStatus() {
  const queryClient = useQueryClient();
  const { items, syncedAt, syncing, offline, error, load, sync } =
    useCatalogStore();

  useEffect(() => {
    const run = () => void sync();
    void load().then(run);
    const timer = window.setInterval(run, SYNC_EVERY_MS);
    window.addEventListener("online", run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", run);
    };
  }, [load, sync]);

  // `syncing` restarts the timer after every failed attempt.
  useEffect(() => {
    if (syncing || (!offline && !error)) return;
    const timer = window.setTimeout(() => void sync(), RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [syncing, offline, error, sync]);

  // Search results on screen must not keep an older price or stock.
  useEffect(() => {
    if (syncedAt) {
      void queryClient.invalidateQueries({ queryKey: ["pos-lookup"] });
    }
  }, [syncedAt, queryClient]);

  const time = syncedAt
    ? new Date(syncedAt).toLocaleString("tr-TR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const label = offline
    ? `Çevrimdışı${time ? ` · ürünler ${time}` : ""}`
    : error
      ? "Ürünler eşitlenemedi"
      : syncing
        ? "Eşitleniyor…"
        : time
          ? `${items.length} ürün · ${time}`
          : "Ürünler eşitlenmedi";

  return (
    <button
      type="button"
      disabled={syncing}
      onClick={() => void sync()}
      title={
        error ??
        (offline
          ? "Kayıtlı ürün listesi kullanılıyor. Satışı tamamlamak için bağlantı gerekir."
          : "Ürünleri şimdi eşitle")
      }
      className={`rounded-lg px-3 py-2 text-sm font-medium pointer-coarse:min-h-11 ${
        offline || error
          ? "bg-amber-300 text-slate-900"
          : "bg-white/15 hover:bg-white/25"
      }`}
    >
      <span role="status">{label}</span>
      <span aria-hidden="true"> ↻</span>
    </button>
  );
}
