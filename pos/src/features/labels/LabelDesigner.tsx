import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ModalShell } from "../../components/CustomerModal";
import { ProductSearch } from "../../components/ProductSearch";
import { buttonClass, CheckField, Field, inputClass, LabelPreview, NumberField, primaryClass } from "./controls";
import {
  alignElement,
  BUILTIN_TEMPLATES,
  createElement,
  designSize,
  EMPTY_DATA,
  LIMITS,
  moveLayer,
  PRESETS,
  productData,
  sizeText,
  withSamples,
  type Alignment,
  type LabelData,
  type LabelElement,
  type Preset,
} from "./label-model";
import { renderDesign, renderPrint } from "./label-render";
import { useLabelStore } from "./label-store";

const VARIABLES: Record<keyof LabelData, string> = {
  name: "Ürün adı",
  barcode: "Barkod",
  price: "Fiyat",
  brand: "Marka",
  sku: "Ürün kodu",
};
const ALIGNMENTS: Record<Alignment, string> = {
  left: "Sola",
  center: "Yatay ortala",
  right: "Sağa",
  top: "Üste",
  middle: "Dikey ortala",
  bottom: "Alta",
};
const KINDS: Record<LabelElement["kind"], string> = {
  text: "Metin",
  barcode: "Barkod",
  qr: "QR kod",
  line: "Çizgi",
  rect: "Dikdörtgen",
};
const MIN_SIZE = 0.2;
const snap = (mm: number) => Math.round(mm * 2) / 2;

export function LabelDesigner({ notify }: { notify: (message: string) => void }) {
  const draft = useLabelStore((s) => s.draft);
  const dirty = useLabelStore((s) => s.dirty);
  const data = useLabelStore((s) => s.data);
  const editDraft = useLabelStore((s) => s.editDraft);
  const setData = useLabelStore((s) => s.setData);
  const saveDraft = useLabelStore((s) => s.saveDraft);
  const enqueue = useLabelStore((s) => s.enqueue);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copies, setCopies] = useState(1);
  const [preview, setPreview] = useState(false);

  const selected = draft.elements.find((e) => e.id === selectedId) ?? null;
  const { canvas, issues } = useMemo(() => renderDesign(draft, withSamples(data)), [draft, data]);

  const setElements = (elements: LabelElement[]) => editDraft({ elements });
  const patch = (id: string, change: Partial<LabelElement>) =>
    setElements(
      draft.elements.map((e) => (e.id === id ? ({ ...e, ...change } as LabelElement) : e)),
    );
  const remove = (id: string) => {
    setElements(draft.elements.filter((e) => e.id !== id));
    setSelectedId(null);
  };
  const add = (preset: Preset) => {
    const el = createElement(preset, draft);
    setElements([...draft.elements, el]);
    setSelectedId(el.id);
  };

  function save() {
    try {
      saveDraft();
      notify("Şablon kaydedildi");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kaydedilemedi");
    }
  }

  function print() {
    const error = renderPrint(draft, data).issues.find((i) => i.level === "error");
    if (error) {
      setSelectedId(error.elementId);
      notify(`Yazdırılmadı: ${error.message}`);
      return;
    }
    enqueue([{ template: draft, data, copies }]);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-end gap-3 border-b border-[var(--border)] bg-white px-4 py-2">
        <div className="w-64">
          <Field label={`Şablon adı${dirty ? " (kaydedilmedi)" : ""}`}>
            <input
              className={inputClass}
              value={draft.name}
              maxLength={80}
              onChange={(e) => editDraft({ name: e.target.value })}
            />
          </Field>
        </div>
        <div className="ml-auto w-20">
          <NumberField label="Kopya" value={copies} min={1} max={999} step={1} onChange={(n) => setCopies(Math.round(n))} />
        </div>
        <button type="button" className={buttonClass} onClick={save}>
          Kaydet
        </button>
        <button type="button" className={buttonClass} onClick={() => setPreview(true)}>
          Önizle
        </button>
        <button type="button" className={primaryClass} onClick={print}>
          Yazdır
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[250px_minmax(0,1fr)_270px]">
        <aside aria-label="Elemanlar ve ürün" className="space-y-5 overflow-auto border-r border-[var(--border)] bg-white p-4">
          <section>
            <h2 className="mb-2 text-sm font-bold">Eleman ekle</h2>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(PRESETS).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`${buttonClass} !px-2 !py-1.5 text-left`}
                  onClick={() => add(id as Preset)}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold">Etiket bilgileri</h2>
              <button type="button" className="text-xs underline" onClick={() => setData(EMPTY_DATA)}>
                Temizle
              </button>
            </div>
            <div className="space-y-2">
              {(Object.keys(VARIABLES) as (keyof LabelData)[]).map((key) => (
                <Field key={key} label={VARIABLES[key]}>
                  <input
                    className={inputClass}
                    value={data[key]}
                    onChange={(e) => setData({ ...data, [key]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
          </section>
          <section>
            <h2 className="text-sm font-bold">Üründen doldur</h2>
            <ProductSearch allowUnpriced onPick={(p) => setData(productData(p))} />
          </section>
        </aside>

        <section aria-label="Etiket çalışma yüzeyi" className="flex min-w-0 flex-col items-center gap-3 overflow-auto p-5">
          <Surface
            canvas={canvas}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onPatch={patch}
            onRemove={remove}
          />
          <p className="text-xs text-slate-500">
            Boş alanlarda örnek bilgi görünür; örnek bilgi yazdırılmaz.
          </p>
          <ul className="w-full max-w-lg space-y-1 text-sm" aria-label="Uyarılar">
            {issues.map((issue, i) => {
              const el = draft.elements.find((e) => e.id === issue.elementId);
              return (
                <li key={i}>
                  <button
                    type="button"
                    className={`text-left ${issue.level === "error" ? "text-[var(--error)]" : "text-amber-700"}`}
                    onClick={() => setSelectedId(issue.elementId)}
                  >
                    {issue.level === "error" ? "Hata" : "Uyarı"} – {el ? KINDS[el.kind] : ""}: {issue.message}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <aside aria-label="Özellikler" className="space-y-4 overflow-auto border-l border-[var(--border)] bg-white p-4">
          {selected ? (
            <ElementPanel
              key={selected.id}
              el={selected}
              onChange={(change) => patch(selected.id, change)}
              onAlign={(to) => patch(selected.id, alignElement(selected, draft, to))}
              onLayer={(by) => setElements(moveLayer(draft.elements, selected.id, by))}
              onRemove={() => remove(selected.id)}
            />
          ) : (
            <LabelPanel />
          )}
        </aside>
      </div>

      {preview ? (
        <PreviewModal copies={copies} onClose={() => setPreview(false)} onPrint={() => {
          setPreview(false);
          print();
        }} />
      ) : null}
    </div>
  );
}

function PreviewModal({
  copies,
  onClose,
  onPrint,
}: {
  copies: number;
  onClose: () => void;
  onPrint: () => void;
}) {
  const draft = useLabelStore((s) => s.draft);
  const data = useLabelStore((s) => s.data);
  const issues = useMemo(() => renderPrint(draft, data).issues, [draft, data]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <ModalShell title="Baskı önizleme" onClose={onClose} wide>
      <p className="mb-3 text-sm text-slate-600">
        {sizeText(draft)} · {copies} kopya · yazıcıya gidecek noktalar
      </p>
      <LabelPreview template={draft} data={data} className="mx-auto max-h-[50vh] max-w-full" />
      <ul className="mt-3 text-sm">
        {issues.map((i, n) => (
          <li key={n} className={i.level === "error" ? "text-[var(--error)]" : "text-amber-700"}>
            {i.message}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={`${primaryClass} mt-4 w-full`}
        disabled={issues.some((i) => i.level === "error")}
        onClick={onPrint}
      >
        Yazdır
      </button>
    </ModalShell>
  );
}

function Surface({
  canvas,
  selectedId,
  onSelect,
  onPatch,
  onRemove,
}: {
  canvas: HTMLCanvasElement;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPatch: (id: string, change: Partial<LabelElement>) => void;
  onRemove: (id: string) => void;
}) {
  const draft = useLabelStore((s) => s.draft);
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ el: LabelElement; px: number; py: number; resize: boolean } | null>(null);
  const size = designSize(draft);
  const scale = Math.min(620 / size.w, 400 / size.h, 12);

  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    target.width = canvas.width;
    target.height = canvas.height;
    target.getContext("2d")?.drawImage(canvas, 0, 0);
  }, [canvas]);

  const start = (e: PointerEvent, el: LabelElement, resize: boolean) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect(el.id);
    drag.current = { el, px: e.clientX, py: e.clientY, resize };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const dx = (e.clientX - d.px) / scale;
    const dy = (e.clientY - d.py) / scale;
    if (Math.hypot(dx, dy) * scale < 3) return;
    if (!d.resize) {
      onPatch(d.el.id, { x: snap(d.el.x + dx), y: snap(d.el.y + dy) });
      return;
    }
    // Thin lines keep their thickness unless it is really dragged.
    const grow = (mm: number, by: number) => (Math.abs(by) < 0.5 ? mm : Math.max(MIN_SIZE, snap(mm + by)));
    onPatch(d.el.id, { w: grow(d.el.w, dx), h: grow(d.el.h, dy) });
  };
  const end = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent, el: LabelElement) => {
    const step = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] }[e.key];
    if (step) {
      e.preventDefault();
      onPatch(el.id, { x: el.x + step[0]!, y: el.y + step[1]! });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onRemove(el.id);
    }
  };

  return (
    <div
      className="relative shrink-0 border border-slate-400 bg-white shadow-md"
      style={{ width: size.w * scale + 2, height: size.h * scale + 2 }}
      onPointerDown={() => onSelect(null)}
    >
      <canvas ref={ref} className="absolute inset-0 h-full w-full" />
      <div
        className="pointer-events-none absolute border border-dashed border-sky-300"
        style={{ inset: draft.marginMm * scale }}
      />
      {draft.elements.map((el) => {
        const active = el.id === selectedId;
        return (
          <div
            key={el.id}
            role="button"
            tabIndex={0}
            aria-label={`${KINDS[el.kind]}${"content" in el ? `: ${el.content}` : ""}`}
            aria-pressed={active}
            onFocus={() => onSelect(el.id)}
            onKeyDown={(e) => onKey(e, el)}
            onPointerDown={(e) => start(e, el, false)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            className={`absolute cursor-move touch-none outline-none ${
              active ? "z-10 ring-2 ring-[var(--primary)]" : "hover:ring-1 hover:ring-sky-400"
            }`}
            style={{
              left: el.x * scale,
              top: el.y * scale,
              width: Math.max(8, el.w * scale),
              height: Math.max(8, el.h * scale),
            }}
          >
            {active ? (
              <span
                aria-hidden
                data-testid="resize"
                className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-sm bg-[var(--primary)]"
                onPointerDown={(e) => start(e, el, true)}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function LabelPanel() {
  const draft = useLabelStore((s) => s.draft);
  const editDraft = useLabelStore((s) => s.editDraft);
  const size = designSize(draft);
  const landscape = size.w >= size.h;
  const ready = BUILTIN_TEMPLATES.find(
    (t) => t.widthMm === draft.widthMm && t.heightMm === draft.heightMm && t.rows === draft.rows,
  );
  return (
    <>
      <h2 className="text-sm font-bold">Etiket</h2>
      <Field label="Ölçü">
        <select
          className={inputClass}
          value={ready?.id ?? ""}
          onChange={(e) => {
            const t = BUILTIN_TEMPLATES.find((b) => b.id === e.target.value);
            if (t) editDraft({ widthMm: t.widthMm, heightMm: t.heightMm, rows: t.rows });
          }}
        >
          <option value="">Özel</option>
          {BUILTIN_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {sizeText(t)}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Genişlik (mm)" value={draft.widthMm} min={LIMITS.minWidth} max={LIMITS.maxWidth} onChange={(widthMm) => editDraft({ widthMm })} />
        <NumberField label="Yükseklik (mm)" value={draft.heightMm} min={LIMITS.minHeight} max={LIMITS.maxHeight} onChange={(heightMm) => editDraft({ heightMm })} />
        <NumberField label="Kenar boşluğu (mm)" value={draft.marginMm} min={0} max={7} onChange={(marginMm) => editDraft({ marginMm })} />
        <NumberField label="Parça sayısı" value={draft.rows} min={1} max={10} step={1} onChange={(n) => editDraft({ rows: Math.round(n) })} />
      </div>
      {draft.rows > 1 ? (
        <p className="text-xs text-slate-500">
          Yükseklik etiketin tamamıdır. Tek parçayı tasarlarsınız, 1 kopya {draft.rows} parça basar.
        </p>
      ) : null}
      <fieldset>
        <legend className="text-xs font-semibold text-slate-600">Tasarım yönü</legend>
        <div className="mt-1 flex gap-2">
          {[true, false].map((wide) => (
            <button
              key={String(wide)}
              type="button"
              aria-pressed={landscape === wide}
              className={landscape === wide ? primaryClass : buttonClass}
              onClick={() => {
                if (landscape !== wide) editDraft({ rotated: !draft.rotated });
              }}
            >
              {wide ? "Yatay" : "Dikey"}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-slate-500">
        Eleman özellikleri için yüzeyden bir eleman seçin. Sürükleyin ya da ok tuşlarını kullanın; Delete siler.
      </p>
    </>
  );
}

function ElementPanel({
  el,
  onChange,
  onAlign,
  onLayer,
  onRemove,
}: {
  el: LabelElement;
  onChange: (change: Partial<LabelElement>) => void;
  onAlign: (to: Alignment) => void;
  onLayer: (by: 1 | -1) => void;
  onRemove: () => void;
}) {
  return (
    <>
      <h2 className="text-sm font-bold">{KINDS[el.kind]}</h2>
      {"content" in el ? (
        <>
          <Field label="İçerik">
            <textarea
              className={inputClass}
              rows={2}
              value={el.content}
              onChange={(e) => onChange({ content: e.target.value })}
            />
          </Field>
          <Field label="Ürün alanı ekle">
            <select
              className={inputClass}
              value=""
              onChange={(e) => {
                const field = `{{product.${e.target.value}}}`;
                // Codes hold one value; text can mix several.
                onChange({ content: el.kind === "text" ? `${el.content}${field}` : field });
              }}
            >
              <option value="">Seçin…</option>
              {Object.entries(VARIABLES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : null}

      {el.kind === "text" ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="Punto" value={el.fontPt} min={4} max={200} step={1} onChange={(fontPt) => onChange({ fontPt })} />
            <Field label="Hizalama">
              <select
                className={inputClass}
                value={el.align}
                onChange={(e) => onChange({ align: e.target.value as typeof el.align })}
              >
                <option value="left">Sol</option>
                <option value="center">Orta</option>
                <option value="right">Sağ</option>
              </select>
            </Field>
          </div>
          <CheckField label="Kalın" checked={el.bold} onChange={(bold) => onChange({ bold })} />
          <CheckField label="Otomatik sığdır" checked={el.autoFit} onChange={(autoFit) => onChange({ autoFit })} />
          <CheckField label="Satır kır" checked={el.wrap} onChange={(wrap) => onChange({ wrap })} />
        </>
      ) : null}
      {el.kind === "barcode" ? (
        <>
          <Field label="Barkod türü">
            <select
              className={inputClass}
              value={el.format}
              onChange={(e) => onChange({ format: e.target.value as typeof el.format })}
            >
              <option value="AUTO">Otomatik (EAN-13, değilse CODE128)</option>
              <option value="EAN13">EAN-13</option>
              <option value="CODE128">CODE128</option>
            </select>
          </Field>
          <CheckField label="Altında değeri yaz" checked={el.showText} onChange={(showText) => onChange({ showText })} />
        </>
      ) : null}
      {el.kind === "rect" ? (
        <NumberField label="Çizgi kalınlığı (mm)" value={el.thickness} min={0.1} max={20} step={0.1} onChange={(thickness) => onChange({ thickness })} />
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <NumberField label="X (mm)" value={el.x} min={-300} max={300} onChange={(x) => onChange({ x })} />
        <NumberField label="Y (mm)" value={el.y} min={-300} max={300} onChange={(y) => onChange({ y })} />
        <NumberField label="Genişlik (mm)" value={el.w} min={MIN_SIZE} max={300} onChange={(w) => onChange({ w })} />
        <NumberField label="Yükseklik (mm)" value={el.h} min={MIN_SIZE} max={300} onChange={(h) => onChange({ h })} />
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-slate-600">Etikete hizala</legend>
        <div className="grid grid-cols-3 gap-1">
          {Object.entries(ALIGNMENTS).map(([to, label]) => (
            <button key={to} type="button" className={`${buttonClass} !px-1 !py-1 !text-xs`} onClick={() => onAlign(to as Alignment)}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button type="button" className={`${buttonClass} flex-1 !px-1`} onClick={() => onLayer(1)}>
          Öne al
        </button>
        <button type="button" className={`${buttonClass} flex-1 !px-1`} onClick={() => onLayer(-1)}>
          Arkaya al
        </button>
      </div>
      <button type="button" className={`${buttonClass} w-full text-[var(--error)]`} onClick={onRemove}>
        Elemanı sil
      </button>
    </>
  );
}
