import { ModalShell } from "./CustomerModal";

/**
 * Shown while nobody knows whether a sale was recorded. It cannot be closed:
 * changing the cart now could sell the same goods twice.
 */
export function PendingSaleModal({
  busy,
  error,
  onRetry,
  onCheck,
}: {
  busy: boolean;
  error: string | null;
  onRetry: () => void;
  onCheck: () => void;
}) {
  return (
    <ModalShell title="Satışın sonucu alınamadı">
      <p className="text-sm">
        Satış sunucuya gönderildi ama yanıt gelmedi. Kaydedilmiş olabilir.
        Tekrar denemek ikinci bir satış oluşturmaz.
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-[var(--error)]">
          {error}
        </p>
      ) : null}
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          autoFocus
          disabled={busy}
          onClick={onRetry}
          className="min-h-14 rounded-xl bg-[var(--primary)] font-bold text-white"
        >
          {busy ? "Bekleyin…" : "Tekrar dene"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCheck}
          className="min-h-14 rounded-xl border border-[var(--border)] px-2 font-semibold"
        >
          Kaydedilmiş mi, kontrol et
        </button>
      </div>
    </ModalShell>
  );
}
