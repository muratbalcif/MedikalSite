import { z } from "zod";
import { formatTry } from "../../utils/money";
import type { PosProductLookup } from "../../types/api";

export const DPI = 203;
/** XP-470B: 108 mm print head. */
export const LIMITS = { minWidth: 20, maxWidth: 108, minHeight: 15, maxHeight: 300 };

export function mmToDots(mm: number, dpi: number = DPI): number {
  return Math.round((mm * dpi) / 25.4);
}

const box = {
  id: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
};

const textElement = z.object({
  ...box,
  kind: z.literal("text"),
  content: z.string(),
  fontPt: z.number().min(4).max(200),
  bold: z.boolean(),
  align: z.enum(["left", "center", "right"]),
  autoFit: z.boolean(),
  wrap: z.boolean(),
});
const barcodeElement = z.object({
  ...box,
  kind: z.literal("barcode"),
  content: z.string(),
  format: z.enum(["AUTO", "EAN13", "CODE128"]),
  showText: z.boolean(),
});
const qrElement = z.object({ ...box, kind: z.literal("qr"), content: z.string() });
const lineElement = z.object({ ...box, kind: z.literal("line") });
const rectElement = z.object({
  ...box,
  kind: z.literal("rect"),
  thickness: z.number().positive().max(20),
});

const elementSchema = z.discriminatedUnion("kind", [
  textElement,
  barcodeElement,
  qrElement,
  lineElement,
  rectElement,
]);

/** All positions and sizes are millimetres; the last element is on top. */
export const templateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Şablon adı gerekli").max(80),
  widthMm: z
    .number()
    .min(LIMITS.minWidth, `Genişlik en az ${LIMITS.minWidth} mm olmalı`)
    .max(LIMITS.maxWidth, `Genişlik en fazla ${LIMITS.maxWidth} mm olabilir`),
  heightMm: z
    .number()
    .min(LIMITS.minHeight, `Yükseklik en az ${LIMITS.minHeight} mm olmalı`)
    .max(LIMITS.maxHeight, `Yükseklik en fazla ${LIMITS.maxHeight} mm olabilir`),
  dpi: z.literal(DPI),
  /** One label torn into equal pieces along its height; the design repeats on each. */
  rows: z.number().int().min(1).max(10).default(1),
  /** The design is turned 90° on the same label stock. */
  rotated: z.boolean(),
  marginMm: z.number().min(0).max(20),
  elements: z.array(elementSchema).max(100),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type LabelTemplate = z.infer<typeof templateSchema>;
export type LabelElement = z.infer<typeof elementSchema>;
export type TextElement = z.infer<typeof textElement>;
export type BarcodeElement = z.infer<typeof barcodeElement>;

export interface LabelData {
  name: string;
  barcode: string;
  price: string;
  brand: string;
  sku: string;
}

export const EMPTY_DATA: LabelData = { name: "", barcode: "", price: "", brand: "", sku: "" };

export function productData(p: PosProductLookup): LabelData {
  return {
    name: p.name,
    barcode: p.barcode ?? "",
    price: p.unitPrice ? formatTry(p.unitPrice) : "",
    brand: p.brand ?? "",
    sku: p.sku,
  };
}

/** Replaces {{product.name}} style fields; unknown fields stay visible. */
export function bindText(content: string, data: LabelData): string {
  return content.replace(/\{\{\s*product\.(\w+)\s*\}\}/g, (all, key: string) =>
    Object.hasOwn(data, key) ? data[key as keyof LabelData] : all,
  );
}

/** A price tag without its price is a wrong label; brand and code may be absent. */
export function missingField(content: string, data: LabelData): string | null {
  const required = { name: "Ürün adı", price: "Fiyat", barcode: "Barkod" };
  for (const [key, label] of Object.entries(required)) {
    const used = new RegExp(`\\{\\{\\s*product\\.${key}\\s*\\}\\}`).test(content);
    if (used && !data[key as keyof typeof required].trim()) return label;
  }
  return null;
}

/** Shown on the design surface for empty fields. Never printed. */
export function withSamples(data: LabelData): LabelData {
  return {
    name: data.name || "Örnek ürün adı",
    barcode: data.barcode || "2000000000008",
    price: data.price || "₺0,00",
    brand: data.brand || "Marka",
    sku: data.sku || "KOD-001",
  };
}

/** Size of the design surface: one piece, turned when the design is rotated. */
export function designSize(t: LabelTemplate): { w: number; h: number } {
  const pieceMm = t.heightMm / t.rows;
  return t.rotated ? { w: pieceMm, h: t.widthMm } : { w: t.widthMm, h: pieceMm };
}

export function sizeText(t: LabelTemplate): string {
  return `${t.widthMm} × ${t.heightMm} mm${t.rows > 1 ? ` · ${t.rows} parça` : ""}`;
}

export interface LabelIssue {
  elementId: string;
  /** Errors stop printing; warnings are only shown. */
  level: "error" | "warning";
  message: string;
}

const EPS = 0.01;

export function boundsIssue(el: LabelElement, t: LabelTemplate): LabelIssue | null {
  const { w, h } = designSize(t);
  const outside = (m: number) =>
    el.x < m - EPS || el.y < m - EPS || el.x + el.w > w - m + EPS || el.y + el.h > h - m + EPS;
  if (outside(0)) {
    return { elementId: el.id, level: "error", message: "Etiketin dışına taşıyor" };
  }
  if (outside(t.marginMm)) {
    return { elementId: el.id, level: "warning", message: "Kenar boşluğuna giriyor" };
  }
  return null;
}

export type Alignment = "left" | "center" | "right" | "top" | "middle" | "bottom";

export function alignElement<T extends LabelElement>(el: T, t: LabelTemplate, to: Alignment): T {
  const { w, h } = designSize(t);
  const m = t.marginMm;
  switch (to) {
    case "left":
      return { ...el, x: m };
    case "center":
      return { ...el, x: (w - el.w) / 2 };
    case "right":
      return { ...el, x: w - m - el.w };
    case "top":
      return { ...el, y: m };
    case "middle":
      return { ...el, y: (h - el.h) / 2 };
    case "bottom":
      return { ...el, y: h - m - el.h };
  }
}

export function moveLayer(elements: LabelElement[], id: string, by: 1 | -1): LabelElement[] {
  const from = elements.findIndex((e) => e.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= elements.length) return elements;
  const next = [...elements];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export const PRESETS = {
  text: "Metin",
  name: "Ürün adı",
  price: "Fiyat",
  company: "Firma adı",
  barcode: "Barkod",
  qr: "QR kod",
  hline: "Yatay çizgi",
  vline: "Dikey çizgi",
  rect: "Dikdörtgen",
} as const;

export type Preset = keyof typeof PRESETS;

export function createElement(preset: Preset, t: LabelTemplate): LabelElement {
  const { w, h } = designSize(t);
  const m = t.marginMm;
  const inner = w - 2 * m;
  const base = { id: crypto.randomUUID(), x: m, y: m };
  const text = (content: string, fontPt: number, bold = false): LabelElement => ({
    ...base,
    kind: "text",
    w: inner,
    h: Math.min(h - 2 * m, fontPt * 0.45),
    content,
    fontPt,
    bold,
    align: "center",
    autoFit: true,
    wrap: true,
  });
  switch (preset) {
    case "text":
      return text("Metin", 9);
    case "name":
      return text("{{product.name}}", 9, true);
    case "price":
      return text("{{product.price}}", 16, true);
    case "company":
      return text("ANAMUR MEDİKAL", 8, true);
    case "barcode":
      return {
        ...base,
        kind: "barcode",
        w: inner,
        h: Math.min(h - 2 * m, 12),
        content: "{{product.barcode}}",
        format: "AUTO",
        showText: true,
      };
    case "qr": {
      const side = Math.min(inner, h - 2 * m, 16);
      return { ...base, kind: "qr", w: side, h: side, content: "{{product.barcode}}" };
    }
    case "hline":
      return { ...base, kind: "line", w: inner, h: 0.4 };
    case "vline":
      return { ...base, kind: "line", w: 0.4, h: h - 2 * m };
    case "rect":
      return { ...base, kind: "rect", w: inner / 2, h: (h - 2 * m) / 2, thickness: 0.4 };
  }
}

function builtin(widthMm: number, heightMm: number): LabelTemplate {
  const date = "2026-12-28T00:00:00.000Z";
  const t: LabelTemplate = {
    id: `builtin-${widthMm}x${heightMm}`,
    name: `${widthMm} × ${heightMm} mm ürün etiketi`,
    widthMm,
    heightMm,
    dpi: DPI,
    rows: 1,
    rotated: false,
    marginMm: 1.5,
    elements: [],
    createdAt: date,
    updatedAt: date,
  };
  const inner = heightMm - 3;
  let y = 1.5;
  const row = (preset: Preset, share: number, fontPt?: number) => {
    const h = inner * share;
    const el = { ...createElement(preset, t), id: preset, y, h: h - 0.5 };
    y += h;
    return el.kind === "text" && fontPt ? { ...el, fontPt } : el;
  };
  const scale = heightMm / 30;
  t.elements = [
    row("company", 0.13, 7 * scale),
    row("name", 0.25, 8 * scale),
    row("price", 0.24, 15 * scale),
    row("barcode", 0.38),
  ];
  return t;
}

/** The shop's roll: one label perforated into four, product name above the barcode. */
function fourPiece(): LabelTemplate {
  const t: LabelTemplate = {
    ...builtin(40, 80),
    id: "builtin-40x80-4",
    name: "40 × 80 mm 4'lü barkod etiketi",
    rows: 4,
  };
  t.elements = [
    { ...createElement("name", t), id: "name", h: 5.5, fontPt: 8, bold: false, align: "left" } as TextElement,
    { ...createElement("barcode", t), id: "barcode", y: 7.5, h: 11 },
  ];
  return t;
}

export const BUILTIN_TEMPLATES: LabelTemplate[] = [
  fourPiece(),
  builtin(40, 30),
  builtin(50, 30),
  builtin(60, 40),
  builtin(100, 50),
];

export const isBuiltin = (t: LabelTemplate) => t.id.startsWith("builtin-");
