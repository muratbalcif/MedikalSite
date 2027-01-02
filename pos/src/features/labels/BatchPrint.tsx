import { useMemo, useState } from "react";
import { ProductSearch } from "../../components/ProductSearch";
import type { PosProductLookup } from "../../types/api";
import { buttonClass, Field, inputClass, LabelPreview, NumberField, primaryClass } from "./controls";
import { productData } from "./label-model";
import { renderPrint } from "./label-render";
import { allTemplates, useLabelStore, type BatchRow } from "./label-store";

export function BatchPrint({ notify }: { notify: (message: string) => void }) {
  const saved = useLabelStore((s) => s.templates);
  const batch = useLabelStore((s) => s.batch);
  const setBatch = useLabelStore((s) => s.setBatch);
  const enqueue = useLabelStore((s) => s.enqueue);
  const templates = allTemplates(saved);
  const [templateId, setTemplateId] = useState(templates[0]!.id);
  const template = templates.find((t) => t.id === templateId) ?? templates[0]!;

  const errors = useMemo(
    () =>
      new Map(
        batch.map((r) => [
          r.productId,
          renderPrint(template, r.data).issues.find((i) => i.level === "error")?.message,
        ]),
      ),
    [batch, template],
  );
  const printable = batch.filter((r) => !errors.get(r.productId));
  const total = printable.reduce((sum, r) => sum + r.copies, 0);

  const change = (id: string, patch: Partial<BatchRow>) =>
    setBatch(batch.map((r) => (r.productId === id ? { ...r, ...patch } : r)));

  function add(p: PosProductLookup) {
    const row = batch.find((r) => r.productId === p.id);
    if (row) change(p.id, { copies: Math.min(999, row.copies + 1), data: productData(p) });
    else setBatch([...batch, { productId: p.id, data: productData(p), copies: 1 }]);
  }

  function print() {
    enqueue(printable.map(({ data, copies }) => ({ template, data, copies })));
    setBatch(batch.filter((r) => errors.get(r.productId)));
    notify(`${total} etiket kuyruğa alındı`);
  }

  return (
    <div className="grid h-full grid-cols-[320px_minmax(0,1fr)]">
      <aside className="space-y-4 overflow-auto border-r border-[var(--border)] bg-white p-4">
        <Field label="Şablon">
          <select className={inputClass} value={template.id} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <ProductSearch allowUnpriced onPick={add} />
      </aside>
      <section className="flex min-h-0 flex-col gap-3 overflow-auto p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">
            {batch.length} ürün · {total} etiket
            {template.rows > 1 ? ` (${total * template.rows} parça)` : ""}
          </h2>
          <div className="flex gap-2">
            <button type="button" className={buttonClass} disabled={!batch.length} onClick={() => setBatch([])}>
              Listeyi temizle
            </button>
            <button type="button" className={primaryClass} disabled={!total} onClick={print}>
              Yazdır
            </button>
          </div>
        </div>
        {batch.length === 0 ? (
          <p className="text-slate-500">Soldan ürün arayıp listeye ekleyin.</p>
        ) : null}
        <ul className="space-y-2">
          {batch.map((r) => {
            const error = errors.get(r.productId);
            return (
              <li key={r.productId} className="flex items-center gap-4 rounded-xl border border-[var(--border)] bg-white p-3">
                <LabelPreview template={template} data={r.data} className="max-h-16 max-w-32" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.data.name}</p>
                  <p className="text-xs text-slate-500">
                    {r.data.barcode || "barkod yok"} · {r.data.price || "fiyat yok"}
                  </p>
                  {error ? <p className="text-xs text-[var(--error)]">Yazdırılmayacak: {error}</p> : null}
                </div>
                <div className="w-20">
                  <NumberField label="Kopya" value={r.copies} min={1} max={999} step={1} onChange={(n) => change(r.productId, { copies: Math.round(n) })} />
                </div>
                <button
                  type="button"
                  className={buttonClass}
                  aria-label={`${r.data.name} listeden çıkar`}
                  onClick={() => setBatch(batch.filter((b) => b.productId !== r.productId))}
                >
                  Çıkar
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
