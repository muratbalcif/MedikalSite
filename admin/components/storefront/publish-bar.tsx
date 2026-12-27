"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import {
  homepageService,
  type HomepageRevision,
} from "@/services/homepage.service";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
  "http://localhost:3002";

const STATUS_LABEL: Record<HomepageRevision["status"], string> = {
  DRAFT: "Taslak kaydı",
  PUBLISHED: "Yayında",
  ARCHIVED: "Arşiv",
};

const button =
  "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";

function PreviewDialog({ src, onClose }: { src: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog
      ref={dialog}
      aria-label="Taslak önizleme"
      onClose={onClose}
      className="m-auto h-[94vh] max-h-none w-[96vw] max-w-none rounded-xl p-0 backdrop:bg-black/60 open:flex open:flex-col"
    >
      <div className="flex items-center gap-2 border-b p-3">
        <p className="mr-auto text-sm font-semibold">
          Taslak önizleme{" "}
          <span className="font-normal text-slate-500">
            · ziyaretçiler bunu görmez
          </span>
        </p>
        {(["desktop", "mobile"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={device === option}
            className={`${button} aria-pressed:bg-[#16324f] aria-pressed:text-white`}
            onClick={() => setDevice(option)}
          >
            {option === "desktop" ? "Masaüstü" : "Mobil"}
          </button>
        ))}
        <button
          type="button"
          className={button}
          onClick={() => dialog.current?.close()}
        >
          Kapat
        </button>
      </div>
      <div className="flex min-h-0 flex-1 justify-center bg-slate-200 p-2">
        <iframe
          title="Mağaza önizlemesi"
          src={src}
          referrerPolicy="no-referrer"
          className={`h-full bg-white shadow ${device === "desktop" ? "w-full" : "w-[390px]"}`}
        />
      </div>
    </dialog>
  );
}

function Revisions({
  canEdit,
  onRestored,
}: {
  canEdit: boolean;
  onRestored: (message: string) => void;
}) {
  const revisions = useQuery({
    queryKey: ["homepage", "revisions"],
    queryFn: homepageService.revisions,
  });
  const restore = useMutation({
    mutationFn: ({ id, publish }: { id: string; publish: boolean }) =>
      homepageService.restore(id, publish),
    onSuccess: (_, { publish }) =>
      onRestored(
        publish
          ? "Eski sürüm geri yüklendi ve yayınlandı."
          : "Eski sürüm taslağa yüklendi. Yayınlayana kadar mağaza değişmez.",
      ),
  });

  function ask(revision: HomepageRevision, publish: boolean) {
    const text = publish
      ? `Sürüm ${revision.version} geri yüklenip hemen yayınlanacak. Devam edilsin mi?`
      : `Şu anki taslağın yerine sürüm ${revision.version} gelecek. Taslağı saklamak isterseniz önce “Taslak kaydet”e basın. Devam edilsin mi?`;
    if (window.confirm(text)) restore.mutate({ id: revision.id, publish });
  }

  return (
    <div className="mt-3 border-t pt-3">
      {restore.error || revisions.error ? (
        <p role="alert" className="mb-2 text-sm text-red-700">
          {(restore.error ?? revisions.error)?.message}
        </p>
      ) : null}
      {revisions.isLoading ? (
        <p className="text-sm text-slate-500">Yükleniyor…</p>
      ) : !revisions.data?.length ? (
        <p className="text-sm text-slate-500">
          Henüz sürüm yok. İlk yayınla birlikte oluşur.
        </p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 pr-4 font-medium">Sürüm</th>
                <th className="py-1 pr-4 font-medium">Durum</th>
                <th className="py-1 pr-4 font-medium">Tarih</th>
                <th className="py-1 pr-4 font-medium">Yayınlayan</th>
                <th className="py-1 pr-4 font-medium">Bölüm</th>
                <th className="py-1 font-medium">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {revisions.data.map((revision) => (
                <tr key={revision.id} className="border-t border-slate-100">
                  <td className="py-2 pr-4">#{revision.version}</td>
                  <td className="py-2 pr-4">{STATUS_LABEL[revision.status]}</td>
                  <td className="py-2 pr-4">
                    {new Date(
                      revision.publishedAt ?? revision.createdAt,
                    ).toLocaleString("tr-TR")}
                  </td>
                  <td className="py-2 pr-4">
                    {revision.publishedByName ?? "—"}
                  </td>
                  <td className="py-2 pr-4">{revision.sectionCount}</td>
                  <td className="space-x-3 py-2">
                    {canEdit ? (
                      <>
                        <button
                          type="button"
                          className="text-[#1b6b8f] underline"
                          disabled={restore.isPending}
                          onClick={() => ask(revision, false)}
                        >
                          Taslağa yükle
                        </button>
                        {revision.status !== "PUBLISHED" ? (
                          <button
                            type="button"
                            className="text-[#1b6b8f] underline"
                            disabled={restore.isPending}
                            onClick={() => ask(revision, true)}
                          >
                            Geri dön ve yayınla
                          </button>
                        ) : null}
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Draft state plus save / preview / publish / history, shared by every storefront page. */
export function PublishBar({
  dirty,
  flush,
  onRestored,
}: {
  /** The page has edits that are not in the server-side draft yet. */
  dirty: boolean;
  /** Stores those edits; rejects when they are invalid. */
  flush: () => Promise<void>;
  onRestored?: () => void;
}) {
  const { can } = usePermissions();
  const canEdit = can("site.update");
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  const homepage = useQuery({
    queryKey: ["homepage", "state"],
    queryFn: homepageService.get,
  });

  // Edits still open on the page would be lost on a reload or tab close.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const action = useMutation({
    mutationFn: async (kind: "draft" | "preview" | "publish") => {
      await flush();
      if (kind === "preview") {
        const { token } = await homepageService.previewToken();
        setPreviewSrc(
          `${SITE_URL}/preview/homepage?token=${encodeURIComponent(token)}`,
        );
        return null;
      }
      if (kind === "draft") {
        const revision = await homepageService.saveDraft();
        return `Taslak kaydedildi (sürüm ${revision.version}). Mağaza değişmedi.`;
      }
      const revision = await homepageService.publish();
      return `Yayınlandı (sürüm ${revision.version}).`;
    },
    onMutate: () => setMessage(null),
    onSuccess: (text) => {
      setMessage(text);
      void queryClient.invalidateQueries({ queryKey: ["homepage"] });
    },
  });

  const state = homepage.data;
  const status = !state
    ? "Yükleniyor…"
    : !state.activeRevision
      ? "Henüz yayınlanmadı; ziyaretçiler başlangıç sayfasını görüyor."
      : `Yayında: sürüm ${state.activeRevision.version} · ${new Date(state.activeRevision.publishedAt).toLocaleString("tr-TR")}`;

  return (
    <div className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto text-sm">
          <p className="font-medium">{status}</p>
          <p className="text-slate-500">
            {dirty
              ? "Bu sayfada kaydedilmemiş değişiklik var."
              : state?.hasUnpublishedChanges
                ? "Taslakta yayınlanmamış değişiklik var."
                : "Taslak ile yayın aynı."}
          </p>
        </div>
        <button
          type="button"
          className={button}
          aria-expanded={showHistory}
          onClick={() => setShowHistory((value) => !value)}
        >
          Sürüm geçmişi
        </button>
        {canEdit ? (
          <>
            <button
              type="button"
              className={button}
              disabled={action.isPending}
              onClick={() => action.mutate("draft")}
            >
              Taslak kaydet
            </button>
            <button
              type="button"
              className={button}
              disabled={action.isPending}
              onClick={() => action.mutate("preview")}
            >
              Önizle
            </button>
            <button
              type="button"
              className="rounded-md bg-[#1b6b8f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#16324f] disabled:opacity-50"
              disabled={action.isPending}
              onClick={() => {
                if (window.confirm("Taslak mağazada yayınlansın mı?")) {
                  action.mutate("publish");
                }
              }}
            >
              Yayınla
            </button>
          </>
        ) : null}
      </div>
      {message ? (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {message}
        </p>
      ) : null}
      {action.error || homepage.error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {(action.error ?? homepage.error)?.message}
        </p>
      ) : null}
      {showHistory ? (
        <Revisions
          canEdit={canEdit}
          onRestored={(text) => {
            setMessage(text);
            onRestored?.();
            void queryClient.invalidateQueries({ queryKey: ["homepage"] });
          }}
        />
      ) : null}
      {previewSrc ? (
        <PreviewDialog src={previewSrc} onClose={() => setPreviewSrc(null)} />
      ) : null}
    </div>
  );
}
