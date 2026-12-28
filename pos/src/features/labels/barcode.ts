/** Encoders return modules, true = black bar, quiet zones excluded. */
export interface Barcode {
  bars: boolean[];
  /** Blank modules needed on the left and right. */
  quiet: [number, number];
}

const EAN_L = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
];
const EAN_PARITY = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
];

const flip = (s: string) => s.replace(/[01]/g, (b) => (b === "0" ? "1" : "0"));
const reverse = (s: string) => [...s].reverse().join("");
const toBars = (s: string) => [...s].map((b) => b === "1");

export function isEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  const sum = [...value].reduce((acc, d, i) => acc + Number(d) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

export function encodeEan13(value: string): Barcode {
  if (!/^\d{13}$/.test(value)) throw new Error("EAN-13 barkodu 13 rakam olmalı");
  if (!isEan13(value)) throw new Error("EAN-13 kontrol hanesi hatalı");
  const parity = EAN_PARITY[Number(value[0])]!;
  const left = [...value.slice(1, 7)].map((d, i) => {
    const l = EAN_L[Number(d)]!;
    return parity[i] === "L" ? l : reverse(flip(l));
  });
  const right = [...value.slice(7)].map((d) => flip(EAN_L[Number(d)]!));
  return {
    bars: toBars(`101${left.join("")}01010${right.join("")}101`),
    quiet: [11, 7],
  };
}

// Bar and space widths for code values 0-105 plus stop (106).
const C128 = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 " +
  "221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 " +
  "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
  "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 " +
  "231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 " +
  "231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 " +
  "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 " +
  "112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 " +
  "114131 311141 411131 211412 211214 211232 2331112"
).split(" ");
const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const STOP = 106;

/** Symbol values including start and checksum, without the stop symbol. */
export function code128Values(value: string): number[] {
  if (!value) throw new Error("Barkod değeri boş");
  if (!/^[\x20-\x7e]+$/.test(value)) {
    throw new Error("CODE128 yalnız İngilizce harf, rakam ve işaret alır");
  }
  const b = (s: string) => [...s].map((c) => c.charCodeAt(0) - 32);
  let values: number[];
  if (/^\d{4,}$/.test(value)) {
    // Digit pairs make the code half as wide; an odd last digit goes in set B.
    const pairs = value.match(/\d\d/g)!.map(Number);
    values = [START_C, ...pairs];
    if (value.length % 2) values.push(CODE_B, ...b(value.slice(-1)));
  } else {
    values = [START_B, ...b(value)];
  }
  const sum = values.reduce((acc, v, i) => acc + v * Math.max(i, 1), 0);
  return [...values, sum % 103];
}

export function encodeCode128(value: string): Barcode {
  const widths = [...code128Values(value), STOP].map((v) => C128[v]!).join("");
  return {
    bars: [...widths].flatMap((w, i) => Array<boolean>(Number(w)).fill(i % 2 === 0)),
    quiet: [10, 10],
  };
}

export function encodeBarcode(value: string, format: "AUTO" | "EAN13" | "CODE128"): Barcode {
  if (!value) throw new Error("Barkod değeri boş");
  if (format === "EAN13" || (format === "AUTO" && isEan13(value))) return encodeEan13(value);
  return encodeCode128(value);
}
