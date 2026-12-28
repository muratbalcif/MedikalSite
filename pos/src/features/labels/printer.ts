import { invoke, isTauri } from "@tauri-apps/api/core";
import type { MediaSettings } from "./tspl";

export interface PrinterInfo {
  name: string;
  driver: string;
  port: string;
  isDefault: boolean;
  problem: string | null;
}

/** "sent": Windows handed the job to the printer. "queued": still waiting. */
export type PrintOutcome = "sent" | "queued";

/** Tauri rejects with the plain string returned by Rust. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw new Error("Yazdırma yalnızca Windows POS uygulamasında çalışır.");
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw new Error(typeof e === "string" ? e : "Yazıcı servisine ulaşılamadı.");
  }
}

export const listPrinters = () => call<PrinterInfo[]>("list_printers");

export const printRaw = (printer: string, title: string, data: Uint8Array) =>
  call<PrintOutcome>("print_raw", { printer, title, data: Array.from(data) });

export const printTestLabel = (
  printer: string,
  widthMm: number,
  heightMm: number,
  media: MediaSettings,
) => call<PrintOutcome>("print_test_label", { ...media, printer, widthMm, heightMm });

export const looksLikeXprinter = (p: PrinterInfo) =>
  /xprinter|xp-?\s?470/i.test(`${p.name} ${p.driver}`);
