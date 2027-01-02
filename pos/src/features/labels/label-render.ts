import { encodeBarcode, type Barcode } from "./barcode";
import {
  bindText,
  boundsIssue,
  designSize,
  missingField,
  mmToDots,
  type BarcodeElement,
  type LabelData,
  type LabelElement,
  type LabelIssue,
  type LabelTemplate,
  type TextElement,
} from "./label-model";
import { encodeQr } from "./qr";
import { packBitmap, type MonoBitmap } from "./tspl";

const FONT = '"Segoe UI", system-ui, sans-serif';
const LINE_HEIGHT = 1.2;
const MIN_FONT_DOTS = 12;
const fontOf = (size: number, bold: boolean) => `${bold ? "bold " : ""}${size}px ${FONT}`;

export type Measure = (text: string, sizeDots: number) => number;

function breakLines(text: string, width: number, wrap: boolean, measure: (s: string) => number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (!wrap) {
      lines.push(paragraph);
      continue;
    }
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      // A single word wider than the box is split by letter.
      for (const letter of word) {
        if (line && measure(line + letter) > width) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Breaks text into lines and, with autoFit, shrinks it until it fits the box. */
export function layoutText(
  text: string,
  width: number,
  height: number,
  el: Pick<TextElement, "fontPt" | "autoFit" | "wrap">,
  dpi: number,
  measure: Measure,
): { size: number; lines: string[]; fits: boolean } {
  let size = Math.max(MIN_FONT_DOTS, Math.round((el.fontPt * dpi) / 72));
  for (;;) {
    const lines = breakLines(text, width, el.wrap, (s) => measure(s, size));
    const fits =
      lines.length * size * LINE_HEIGHT <= height + 1 &&
      lines.every((l) => measure(l, size) <= width);
    if (fits || !el.autoFit || size <= MIN_FONT_DOTS) return { size, lines, fits };
    size--;
  }
}

/** Whole dots per module, so every bar has exactly the right width. */
export function barcodeModule(code: Barcode, widthDots: number): number {
  return Math.floor(widthDots / (code.bars.length + code.quiet[0] + code.quiet[1]));
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  el: TextElement,
  dpi: number,
): string | null {
  const [w, h] = [mmToDots(el.w, dpi), mmToDots(el.h, dpi)];
  const { size, lines, fits } = layoutText(text, w, h, el, dpi, (s, px) => {
    ctx.font = fontOf(px, el.bold);
    return ctx.measureText(s).width;
  });
  ctx.font = fontOf(size, el.bold);
  ctx.textAlign = el.align;
  ctx.textBaseline = "middle";
  const x = el.align === "left" ? 0 : el.align === "right" ? w : w / 2;
  const lineHeight = size * LINE_HEIGHT;
  const top = Math.max(0, (h - lines.length * lineHeight) / 2);
  lines.forEach((line, i) => ctx.fillText(line, x, top + (i + 0.5) * lineHeight));
  return fits ? null : "Metin kutuya sığmıyor";
}

function drawBarcode(
  ctx: CanvasRenderingContext2D,
  value: string,
  el: BarcodeElement,
  dpi: number,
): string | null {
  const [w, h] = [mmToDots(el.w, dpi), mmToDots(el.h, dpi)];
  const code = encodeBarcode(value, el.format);
  const module = barcodeModule(code, w);
  if (module < 1) throw new Error("Barkod bu genişliğe sığmıyor");
  const textSize = el.showText ? Math.min(24, Math.max(16, Math.round(h * 0.22))) : 0;
  const barHeight = h - textSize;
  if (barHeight < 16) throw new Error("Barkod yüksekliği yetersiz");
  const total = (code.bars.length + code.quiet[0] + code.quiet[1]) * module;
  const left = Math.floor((w - total) / 2) + code.quiet[0] * module;
  code.bars.forEach((black, i) => {
    if (black) ctx.fillRect(left + i * module, 0, module, barHeight);
  });
  if (el.showText) {
    ctx.font = fontOf(textSize, false);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(value, left + (code.bars.length * module) / 2, h, w);
  }
  return module < 2 ? "Barkod çok dar, okuyucu okumayabilir; genişletin" : null;
}

function drawQr(ctx: CanvasRenderingContext2D, value: string, side: number): string | null {
  const grid = encodeQr(value);
  // Four blank modules around the code are part of the standard.
  const module = Math.floor(side / (grid.length + 8));
  if (module < 1) throw new Error("QR kod bu boyuta sığmıyor");
  const offset = Math.floor((side - grid.length * module) / 2);
  grid.forEach((row, y) =>
    row.forEach((black, x) => {
      if (black) ctx.fillRect(offset + x * module, offset + y * module, module, module);
    }),
  );
  return module < 3 ? "QR kod küçük, okuyucu okumayabilir; büyütün" : null;
}

function drawElement(
  ctx: CanvasRenderingContext2D,
  el: LabelElement,
  data: LabelData,
  dpi: number,
): LabelIssue | null {
  const [w, h] = [mmToDots(el.w, dpi), mmToDots(el.h, dpi)];
  const warn = (message: string | null): LabelIssue | null =>
    message ? { elementId: el.id, level: "warning", message } : null;
  switch (el.kind) {
    case "text": {
      const text = bindText(el.content, data).trim();
      const missing = missingField(el.content, data);
      if (missing) return { elementId: el.id, level: "error", message: `${missing} boş` };
      return warn(text ? drawText(ctx, text, el, dpi) : null);
    }
    case "barcode":
      return warn(drawBarcode(ctx, bindText(el.content, data).trim(), el, dpi));
    case "qr":
      return warn(drawQr(ctx, bindText(el.content, data).trim(), Math.min(w, h)));
    case "line":
      ctx.fillRect(0, 0, Math.max(1, w), Math.max(1, h));
      return null;
    case "rect": {
      const t = Math.max(1, mmToDots(el.thickness, dpi));
      ctx.fillRect(0, 0, w, t);
      ctx.fillRect(0, h - t, w, t);
      ctx.fillRect(0, 0, t, h);
      ctx.fillRect(w - t, 0, t, h);
      return null;
    }
  }
}

function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Etiket çizilemedi");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  return [canvas, ctx];
}

/** Draws the design surface one pixel per printer dot. */
export function renderDesign(
  t: LabelTemplate,
  data: LabelData,
): { canvas: HTMLCanvasElement; issues: LabelIssue[] } {
  const size = designSize(t);
  const [canvas, ctx] = newCanvas(mmToDots(size.w, t.dpi), mmToDots(size.h, t.dpi));
  const issues: LabelIssue[] = [];
  for (const el of t.elements) {
    const bounds = boundsIssue(el, t);
    if (bounds) issues.push(bounds);
    ctx.save();
    ctx.translate(mmToDots(el.x, t.dpi), mmToDots(el.y, t.dpi));
    try {
      const issue = drawElement(ctx, el, data, t.dpi);
      if (issue) issues.push(issue);
    } catch (e) {
      issues.push({
        elementId: el.id,
        level: "error",
        message: e instanceof Error ? e.message : "Çizilemedi",
      });
    }
    ctx.restore();
  }
  return { canvas, issues };
}

/** The label as the printer receives it: turned if needed, shifted, black and white. */
export function renderPrint(
  t: LabelTemplate,
  data: LabelData,
  offset: { xMm: number; yMm: number } = { xMm: 0, yMm: 0 },
): { bitmap: MonoBitmap; issues: LabelIssue[] } {
  const { canvas: design, issues } = renderDesign(t, data);
  const [canvas, ctx] = newCanvas(mmToDots(t.widthMm, t.dpi), mmToDots(t.heightMm, t.dpi));
  ctx.translate(mmToDots(offset.xMm, t.dpi), mmToDots(offset.yMm, t.dpi));
  ctx.imageSmoothingEnabled = false;
  for (let row = 0; row < t.rows; row++) {
    ctx.save();
    ctx.translate(0, mmToDots((row * t.heightMm) / t.rows, t.dpi));
    if (t.rotated) {
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(design, 0, 0);
    ctx.restore();
  }
  const { data: rgba } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { bitmap: packBitmap(rgba, canvas.width, canvas.height), issues };
}

/** Paints printer dots back on a canvas, so previews show the real output. */
export function paintBitmap(canvas: HTMLCanvasElement, bitmap: MonoBitmap): void {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(bitmap.width, bitmap.height);
  const stride = Math.ceil(bitmap.width / 8);
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      const white = (bitmap.bytes[y * stride + (x >> 3)]! >> (7 - (x & 7))) & 1;
      const p = (y * bitmap.width + x) * 4;
      image.data.fill(white ? 255 : 0, p, p + 3);
      image.data[p + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}
