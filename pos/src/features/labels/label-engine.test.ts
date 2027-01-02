import { describe, expect, it } from "vitest";
import { code128Values, encodeBarcode, encodeCode128, encodeEan13, isEan13 } from "./barcode";
import {
  alignElement,
  bindText,
  boundsIssue,
  BUILTIN_TEMPLATES,
  createElement,
  designSize,
  EMPTY_DATA,
  missingField,
  mmToDots,
  moveLayer,
  PRESETS,
  productData,
  templateSchema,
  type Preset,
} from "./label-model";
import { barcodeModule, layoutText } from "./label-render";
import { encodeQr } from "./qr";
import { buildCalibrationJob, buildLabelJob, packBitmap } from "./tspl";

const t40 = BUILTIN_TEMPLATES.find((t) => t.id === "builtin-40x30")!;
const media = { gapMm: 2, density: 8, direction: 0 as const };
const ascii = (b: Uint8Array) => String.fromCharCode(...b);

describe("mm to dots at 203 DPI", () => {
  it.each([[25.4, 203], [40, 320], [30, 240], [50, 400], [60, 480], [100, 799], [108, 863]])(
    "%s mm = %s dots",
    (mm, dots) => expect(mmToDots(mm)).toBe(dots),
  );
});

describe("EAN-13", () => {
  it("checks length and check digit", () => {
    expect(isEan13("4006381333931")).toBe(true);
    expect(isEan13("4006381333932")).toBe(false);
    expect(() => encodeEan13("400638133393")).toThrow(/13 rakam/);
    expect(() => encodeEan13("4006381333932")).toThrow(/kontrol hanesi/);
  });
  it("encodes the known 95 module pattern", () => {
    const { bars } = encodeEan13("4006381333931");
    expect(bars.map((b) => (b ? 1 : 0)).join("")).toBe(
      "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101",
    );
  });
});

describe("CODE128", () => {
  it("computes the checksum", () => {
    expect(code128Values("AB")).toEqual([104, 33, 34, (104 + 33 + 68) % 103]);
  });
  it("packs digits in pairs and keeps an odd last digit", () => {
    expect(code128Values("1234").slice(0, 3)).toEqual([105, 12, 34]);
    expect(code128Values("12345").slice(0, 5)).toEqual([105, 12, 34, 100, 21]);
  });
  it("is 11 modules per symbol plus a 13 module stop", () => {
    expect(encodeCode128("AB").bars).toHaveLength(4 * 11 + 13);
  });
  it("refuses Turkish letters and empty values", () => {
    expect(() => encodeCode128("ŞERİT")).toThrow(/CODE128/);
    expect(() => encodeBarcode("", "AUTO")).toThrow(/boş/);
  });
  it("AUTO uses EAN-13 only for a valid EAN-13", () => {
    expect(encodeBarcode("4006381333931", "AUTO").bars).toHaveLength(95);
    expect(encodeBarcode("4006381333932", "AUTO").bars).not.toHaveLength(95);
  });
});

describe("QR", () => {
  it("grows with the content and refuses too much", () => {
    expect(encodeQr("abc")).toHaveLength(21);
    expect(encodeQr("x".repeat(213))).toHaveLength(57);
    expect(() => encodeQr("x".repeat(214))).toThrow(/uzun/);
  });
});

describe("label size", () => {
  it("accepts the ready templates and refuses impossible sizes", () => {
    for (const t of BUILTIN_TEMPLATES) expect(templateSchema.safeParse(t).success).toBe(true);
    for (const patch of [{ widthMm: 109 }, { widthMm: 5 }, { heightMm: 0 }, { heightMm: NaN }]) {
      expect(templateSchema.safeParse({ ...t40, ...patch }).success).toBe(false);
    }
  });
  it("turns the design surface, not the stock", () => {
    expect(designSize({ ...t40, rotated: true })).toEqual({ w: 30, h: 40 });
  });
  it("designs one piece of a perforated label", () => {
    const four = { ...t40, heightMm: 80, rows: 4 };
    expect(designSize(four)).toEqual({ w: 40, h: 20 });
    expect(designSize({ ...four, rotated: true })).toEqual({ w: 20, h: 40 });
  });
  it("opens templates saved before pieces existed", () => {
    const { rows: _rows, ...old } = t40;
    expect(templateSchema.parse(old).rows).toBe(1);
  });
});

describe("element position", () => {
  const el = { ...createElement("rect", t40), x: 5, y: 5, w: 10, h: 10 };
  it("aligns to margins and centre", () => {
    expect(alignElement(el, t40, "left").x).toBe(1.5);
    expect(alignElement(el, t40, "right").x).toBe(28.5);
    expect(alignElement(el, t40, "center").x).toBe(15);
    expect(alignElement(el, t40, "bottom").y).toBe(18.5);
  });
  it("tells label overflow from margin overlap", () => {
    expect(boundsIssue(el, t40)).toBeNull();
    expect(boundsIssue({ ...el, x: 0.5 }, t40)?.level).toBe("warning");
    expect(boundsIssue({ ...el, x: 31 }, t40)?.level).toBe("error");
    expect(boundsIssue({ ...el, y: -1 }, t40)?.level).toBe("error");
  });
  it("creates every element inside the label", () => {
    for (const t of BUILTIN_TEMPLATES) {
      for (const p of Object.keys(PRESETS) as Preset[]) {
        expect(boundsIssue(createElement(p, t), t)).toBeNull();
      }
      for (const e of t.elements) expect(boundsIssue(e, t)).toBeNull();
    }
  });
  it("reorders layers and stops at the ends", () => {
    const [a, b] = [{ ...el, id: "a" }, { ...el, id: "b" }];
    expect(moveLayer([a, b], "a", 1).map((e) => e.id)).toEqual(["b", "a"]);
    expect(moveLayer([a, b], "b", 1).map((e) => e.id)).toEqual(["a", "b"]);
  });
});

describe("product data", () => {
  const data = productData({
    id: "1", name: "Tansiyon Aleti", sku: "TA-1", barcode: null, vatRate: "10",
    unitPrice: "1250.5", availableStock: 1, brand: "Omron",
  });
  it("binds fields and leaves unknown ones visible", () => {
    expect(bindText("{{product.name}} {{ product.price }}", data)).toBe("Tansiyon Aleti ₺1.250,50");
    expect(bindText("{{product.brand}}/{{product.xyz}}", data)).toBe("Omron/{{product.xyz}}");
    expect(bindText("{{product.constructor}}", data)).toBe("{{product.constructor}}");
  });
  it("reports missing required fields even inside other text", () => {
    expect(missingField("Kod: {{product.barcode}}", data)).toBe("Barkod");
    expect(missingField("{{product.brand}}", EMPTY_DATA)).toBeNull();
  });
});

describe("text layout", () => {
  const measure = (s: string, size: number) => s.length * size * 0.5;
  const el = { fontPt: 10, autoFit: false, wrap: true };
  it("wraps words, keeps line breaks and splits long words", () => {
    expect(layoutText("aaa bbb\nc", 60, 200, el, 203, measure).lines).toEqual(["aaa", "bbb", "c"]);
    expect(layoutText("abcdefgh", 60, 200, el, 203, measure).lines).toEqual(["abcd", "efgh"]);
  });
  it("shrinks to fit only when asked", () => {
    const long = "uzun bir ürün adı burada";
    expect(layoutText(long, 100, 40, el, 203, measure).fits).toBe(false);
    const fit = layoutText(long, 100, 60, { ...el, autoFit: true }, 203, measure);
    expect(fit.fits).toBe(true);
    expect(fit.size).toBeLessThan(28);
  });
});

it("uses whole dots per barcode module", () => {
  // EAN-13 with quiet zones is 113 modules.
  expect(barcodeModule(encodeEan13("4006381333931"), 300)).toBe(2);
  expect(barcodeModule(encodeEan13("4006381333931"), 100)).toBe(0);
});

describe("TSPL", () => {
  const rgba = new Uint8ClampedArray(10 * 2 * 4).fill(255);
  rgba.set([0, 0, 0, 255], 0); // first dot
  rgba.set([0, 0, 0, 255], (10 + 9) * 4); // last dot
  const bitmap = packBitmap(rgba, 10, 2);

  it("packs black as 0 and pads rows with white", () => {
    expect([...bitmap.bytes]).toEqual([0x7f, 0xff, 0xff, 0xbf]);
  });
  it("wraps the picture in exactly the expected commands", () => {
    const job = buildLabelJob(bitmap, 40, 30, media, 3);
    const head =
      "SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\nDENSITY 8\r\nDIRECTION 0\r\nCLS\r\nBITMAP 0,0,2,2,0,";
    expect(ascii(job.slice(0, head.length))).toBe(head);
    expect([...job.slice(head.length, head.length + 4)]).toEqual([...bitmap.bytes]);
    expect(ascii(job.slice(head.length + 4))).toBe("\r\nPRINT 1,3\r\n");
  });
  it("refuses values that could smuggle a command or waste a roll", () => {
    const evil = "2 mm\r\nSELFTEST" as unknown as number;
    expect(() => buildLabelJob(bitmap, 40, 30, { ...media, gapMm: evil }, 1)).toThrow();
    expect(() => buildLabelJob(bitmap, evil, 30, media, 1)).toThrow();
    for (const copies of [0, 1.5, 1000, NaN]) {
      expect(() => buildLabelJob(bitmap, 40, 30, media, copies)).toThrow(/Kopya/);
    }
  });
  it("builds a sensor calibration job", () => {
    expect(ascii(buildCalibrationJob(40, 30, media))).toMatch(/GAPDETECT\r\n$/);
  });
});
