import { useCallback, useState } from "react";
import { Toast } from "../../components/Toast";
import { BatchPrint } from "./BatchPrint";
import { buttonClass } from "./controls";
import { LabelDesigner } from "./LabelDesigner";
import { useLabelStore } from "./label-store";
import { PrintHistory } from "./PrintHistory";
import { PrinterSettings } from "./PrinterSettings";
import { TemplateList } from "./TemplateList";

const TABS = {
  design: "Etiket Tasarla",
  templates: "Etiket Şablonları",
  batch: "Toplu Etiket Yazdır",
  printer: "Yazıcı Ayarları",
  history: "Baskı Geçmişi",
} as const;

export function LabelsPage({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<keyof typeof TABS>("design");
  const [toast, setToast] = useState<string | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const settings = useLabelStore((s) => s.settings);

  return (
    <div className="flex h-full flex-col bg-[var(--bg)]">
      <header className="flex items-center justify-between bg-[var(--primary)] px-5 py-3 text-white">
        <div>
          <h1 className="text-lg font-bold tracking-tight">Etiket Yönetimi</h1>
          <p className="text-sm text-[#f0f5f8]">
            Yazıcı: {settings.printer ?? "seçilmedi"}
            {settings.printer && settings.verifiedPrinter !== settings.printer
              ? " · test etiketi doğrulanmadı"
              : ""}
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg bg-white/15 px-3 py-2 text-sm font-medium hover:bg-white/25"
          onClick={onBack}
        >
          Satışa dön
        </button>
      </header>
      <nav
        aria-label="Etiket Yönetimi"
        className="flex gap-1 border-b border-[var(--border)] bg-white px-4"
      >
        {Object.entries(TABS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id as keyof typeof TABS)}
            className={`border-b-2 px-3 py-2.5 text-sm font-medium ${
              tab === id
                ? "border-[var(--primary)] text-[var(--primary-dark)]"
                : "border-transparent text-slate-600 hover:text-[var(--primary)]"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="min-h-0 flex-1 overflow-auto">
        {tab === "design" ? <LabelDesigner notify={setToast} /> : null}
        {tab === "templates" ? (
          <TemplateList notify={setToast} onOpen={() => setTab("design")} />
        ) : null}
        {tab === "batch" ? <BatchPrint notify={setToast} /> : null}
        {tab === "printer" ? <PrinterSettings notify={setToast} /> : null}
        {tab === "history" ? <PrintHistory /> : null}
      </main>

      <PrintQueue />
      {toast ? <Toast message={toast} onClose={closeToast} /> : null}
    </div>
  );
}

function PrintQueue() {
  const jobs = useLabelStore((s) => s.jobs);
  const running = useLabelStore((s) => s.running);
  const retryJobs = useLabelStore((s) => s.retryJobs);
  const clearJobs = useLabelStore((s) => s.clearJobs);
  if (jobs.length === 0) return null;

  const count = (...statuses: string[]) => jobs.filter((j) => statuses.includes(j.status)).length;
  const failed = jobs.filter((j) => j.status === "failed");
  const waiting = count("pending", "sending");
  return (
    <section
      aria-label="Baskı kuyruğu"
      className="flex items-center gap-4 border-t border-[var(--border)] bg-white px-4 py-2.5 text-sm"
    >
      <div className="min-w-0 flex-1" role="status">
        <p className="font-medium">
          {running ? "Gönderiliyor… " : ""}
          {count("sent")} yazıcıya gönderildi
          {count("queued") ? ` · ${count("queued")} Windows kuyruğunda` : ""}
          {waiting ? ` · ${waiting} bekliyor` : ""}
          {failed.length ? ` · ${failed.length} hatalı` : ""}
        </p>
        {failed.length ? (
          <ul className="max-h-20 overflow-auto text-[var(--error)]">
            {failed.map((j) => (
              <li key={j.id}>
                {j.data.name || j.template.name}: {j.error}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {!running && failed.length + waiting > 0 ? (
        <button type="button" className={buttonClass} onClick={retryJobs}>
          Tekrar dene
        </button>
      ) : null}
      <button type="button" className={buttonClass} onClick={clearJobs}>
        {waiting ? "Kalanları iptal et" : "Kapat"}
      </button>
    </section>
  );
}
