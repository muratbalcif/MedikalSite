import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { buttonClass, CheckField, NumberField, primaryClass } from "./controls";
import { useLabelStore } from "./label-store";
import { listPrinters, looksLikeXprinter, printRaw, printTestLabel, type PrintOutcome } from "./printer";
import { buildCalibrationJob } from "./tspl";

const OUTCOME: Record<PrintOutcome, string> = {
  sent: "Yazıcıya gönderildi.",
  queued: "Windows kuyruğunda bekliyor; yazıcıyı kontrol edin.",
};

export function PrinterSettings({ notify }: { notify: (message: string) => void }) {
  const settings = useLabelStore((s) => s.settings);
  const updateSettings = useLabelStore((s) => s.updateSettings);
  const draft = useLabelStore((s) => s.draft);
  const [busy, setBusy] = useState(false);
  const [askResult, setAskResult] = useState(false);
  const query = useQuery({ queryKey: ["label-printers"], queryFn: listPrinters, retry: false, gcTime: 0 });
  const printers = query.data ?? [];
  const missing = query.isSuccess && settings.printer && !printers.some((p) => p.name === settings.printer);

  const update: typeof updateSettings = (patch) => {
    try {
      updateSettings(patch);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kaydedilemedi");
    }
  };

  async function send(action: (printer: string) => Promise<PrintOutcome>, after?: () => void) {
    if (!settings.printer) return;
    setBusy(true);
    try {
      notify(OUTCOME[await action(settings.printer)]);
      after?.();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Yazdırılamadı");
    } finally {
      setBusy(false);
      void query.refetch();
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-5 p-5 lg:grid-cols-2">
      <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Yazıcı</h2>
          <button type="button" className={buttonClass} disabled={query.isFetching} onClick={() => void query.refetch()}>
            Yenile
          </button>
        </div>
        {query.isLoading ? <p>Yazıcılar aranıyor…</p> : null}
        {query.isError ? (
          <p role="alert" className="text-[var(--error)]">
            {query.error.message}
          </p>
        ) : null}
        {query.isSuccess && printers.length === 0 ? (
          <p>Windows'ta kurulu yazıcı yok. Önce Xprinter sürücüsünü kurun.</p>
        ) : null}
        {missing ? (
          <p role="alert" className="text-[var(--error)]">
            Seçili yazıcı ({settings.printer}) artık bulunamıyor.
          </p>
        ) : null}
        <div role="radiogroup" aria-label="Etiket yazıcısı" className="space-y-2">
          {printers.map((p) => (
            <label key={p.name} className="flex cursor-pointer gap-3 rounded-xl border border-[var(--border)] p-3 hover:border-[var(--primary)]">
              <input
                type="radio"
                name="printer"
                checked={settings.printer === p.name}
                onChange={() => {
                  setAskResult(false);
                  update({ printer: p.name });
                }}
              />
              <span className="min-w-0 text-sm">
                <span className="font-semibold">{p.name}</span>
                {looksLikeXprinter(p) ? <span className="ml-2 text-[var(--success)]">Xprinter</span> : null}
                {p.isDefault ? <span className="ml-2 text-slate-500">Windows varsayılanı</span> : null}
                <span className="block text-xs text-slate-500">
                  {p.driver} · {p.port}
                </span>
                {p.problem ? <span className="block text-xs text-[var(--error)]">{p.problem}</span> : null}
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5">
        <h2 className="font-bold">Baskı ayarları</h2>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Etiket aralığı (mm)" value={settings.gapMm} min={0} max={20} onChange={(gapMm) => update({ gapMm })} />
          <NumberField label="Koyuluk (0–15)" value={settings.density} min={0} max={15} step={1} onChange={(n) => update({ density: Math.round(n) })} />
          <NumberField label="Yatay kaydırma (mm)" value={settings.offsetXMm} min={-10} max={10} onChange={(offsetXMm) => update({ offsetXMm })} />
          <NumberField label="Dikey kaydırma (mm)" value={settings.offsetYMm} min={-10} max={10} onChange={(offsetYMm) => update({ offsetYMm })} />
        </div>
        <CheckField label="Baskıyı 180° çevir" checked={settings.direction === 1} onChange={(on) => update({ direction: on ? 1 : 0 })} />

        <h2 className="font-bold">Bağlantı testi</h2>
        <p className="text-sm text-slate-600">
          Tasarım ekranındaki ölçüyle yazdırır: {draft.widthMm} × {draft.heightMm} mm. Takılı etiketle aynı olmalı.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={primaryClass}
            disabled={!settings.printer || busy}
            onClick={() =>
              void send(
                (printer) => printTestLabel(printer, draft.widthMm, draft.heightMm, settings),
                () => setAskResult(true),
              )
            }
          >
            Test etiketi yazdır
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!settings.printer || busy}
            onClick={() =>
              void send((printer) =>
                printRaw(printer, "Etiket sensörü", buildCalibrationJob(draft.widthMm, draft.heightMm, settings)),
              )
            }
          >
            Etiket sensörünü ayarla
          </button>
        </div>
        {askResult ? (
          <div role="group" aria-label="Test sonucu" className="rounded-xl bg-[var(--primary-light)] p-3 text-sm">
            <p className="mb-2 font-medium">Çerçeve, yazı ve barkod etikete düzgün basıldı mı?</p>
            <div className="flex gap-2">
              <button
                type="button"
                className={primaryClass}
                onClick={() => {
                  update({ verifiedPrinter: settings.printer });
                  setAskResult(false);
                }}
              >
                Evet, doğru
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  update({ verifiedPrinter: null });
                  setAskResult(false);
                  notify("Ölçüyü, etiket aralığını ve sensörü kontrol edip tekrar deneyin.");
                }}
              >
                Hayır
              </button>
            </div>
          </div>
        ) : null}
        <p className="text-sm">
          {settings.printer && settings.verifiedPrinter === settings.printer
            ? "Bu yazıcıyla fiziksel baskı doğrulandı."
            : "Fiziksel baskı henüz doğrulanmadı."}
        </p>
      </section>
    </div>
  );
}
