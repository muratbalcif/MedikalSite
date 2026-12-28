import { buttonClass, LabelPreview, primaryClass } from "./controls";
import { isBuiltin, withSamples, EMPTY_DATA, type LabelTemplate } from "./label-model";
import { allTemplates, useLabelStore } from "./label-store";

const SAMPLE = withSamples(EMPTY_DATA);

export function TemplateList({
  notify,
  onOpen,
}: {
  notify: (message: string) => void;
  onOpen: () => void;
}) {
  const templates = useLabelStore((s) => s.templates);
  const openTemplate = useLabelStore((s) => s.openTemplate);
  const deleteTemplate = useLabelStore((s) => s.deleteTemplate);

  function open(t: LabelTemplate) {
    const { dirty } = useLabelStore.getState();
    if (dirty && !window.confirm("Kaydedilmemiş tasarım silinsin mi?")) return;
    openTemplate(t);
    onOpen();
  }
  function remove(t: LabelTemplate) {
    if (!window.confirm(`"${t.name}" şablonu silinsin mi?`)) return;
    try {
      deleteTemplate(t.id);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Silinemedi");
    }
  }

  return (
    <ul className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {allTemplates(templates).map((t) => (
        <li key={t.id} className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-white p-4">
          <div className="flex h-36 items-center justify-center">
            <LabelPreview template={t} data={SAMPLE} className="max-h-full max-w-full" />
          </div>
          <div>
            <h2 className="font-semibold">{t.name}</h2>
            <p className="text-xs text-slate-500">
              {t.widthMm} × {t.heightMm} mm ·{" "}
              {isBuiltin(t)
                ? "Hazır şablon"
                : `Güncelleme: ${new Date(t.updatedAt).toLocaleString("tr-TR")}`}
            </p>
          </div>
          <div className="mt-auto flex gap-2">
            <button type="button" className={`${primaryClass} flex-1`} onClick={() => open(t)}>
              Aç
            </button>
            {isBuiltin(t) ? null : (
              <button type="button" className={buttonClass} onClick={() => remove(t)}>
                Sil
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
