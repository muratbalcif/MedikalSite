import { LIMITS } from "./label-model";

export interface MediaSettings {
  gapMm: number;
  /** TSPL darkness, 0-15. */
  density: number;
  /** 1 turns the print by 180°. */
  direction: 0 | 1;
}

export interface MonoBitmap {
  width: number;
  height: number;
  /** 1 bit per dot, rows padded to a byte, 0 = black as TSPL expects. */
  bytes: Uint8Array;
}

/** RGBA pixels to TSPL dots: darker than half grey prints. */
export function packBitmap(rgba: Uint8ClampedArray, width: number, height: number): MonoBitmap {
  const stride = Math.ceil(width / 8);
  const bytes = new Uint8Array(stride * height).fill(0xff);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const luma = rgba[p]! * 0.299 + rgba[p + 1]! * 0.587 + rgba[p + 2]! * 0.114;
      if (rgba[p + 3]! >= 128 && luma < 128) {
        bytes[y * stride + (x >> 3)]! &= ~(0x80 >> (x & 7));
      }
    }
  }
  return { width, height, bytes };
}

function check(name: string, value: number, min: number, max: number, integer = false): number {
  if (!(value >= min && value <= max) || (integer && !Number.isInteger(value))) {
    throw new Error(`${name} ${min}–${max} arasında olmalı`);
  }
  return value;
}

function setup(widthMm: number, heightMm: number, media: MediaSettings): string {
  check("Etiket genişliği", widthMm, LIMITS.minWidth, LIMITS.maxWidth);
  check("Etiket yüksekliği", heightMm, LIMITS.minHeight, LIMITS.maxHeight);
  check("Etiket aralığı", media.gapMm, 0, 20);
  check("Koyuluk", media.density, 0, 15, true);
  check("Baskı yönü", media.direction, 0, 1, true);
  return (
    `SIZE ${widthMm} mm,${heightMm} mm\r\nGAP ${media.gapMm} mm,0 mm\r\n` +
    `DENSITY ${media.density}\r\nDIRECTION ${media.direction}\r\n`
  );
}

/**
 * The label goes out as one picture. User text never becomes part of a TSPL
 * command, so it cannot inject one, and Turkish letters and ₺ do not depend on
 * the printer's fonts. Only range-checked numbers reach the command text.
 */
export function buildLabelJob(
  bitmap: MonoBitmap,
  widthMm: number,
  heightMm: number,
  media: MediaSettings,
  copies: number,
): Uint8Array {
  check("Kopya sayısı", copies, 1, 999, true);
  const stride = Math.ceil(bitmap.width / 8);
  if (bitmap.bytes.length !== stride * bitmap.height) {
    throw new Error("Etiket görüntüsü bozuk");
  }
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `${setup(widthMm, heightMm, media)}CLS\r\nBITMAP 0,0,${stride},${bitmap.height},0,`,
  );
  const tail = encoder.encode(`\r\nPRINT 1,${copies}\r\n`);
  const job = new Uint8Array(head.length + bitmap.bytes.length + tail.length);
  job.set(head);
  job.set(bitmap.bytes, head.length);
  job.set(tail, head.length + bitmap.bytes.length);
  return job;
}

/** Feeds a few labels so the sensor learns the gap of the loaded roll. */
export function buildCalibrationJob(
  widthMm: number,
  heightMm: number,
  media: MediaSettings,
): Uint8Array {
  return new TextEncoder().encode(`${setup(widthMm, heightMm, media)}GAPDETECT\r\n`);
}
