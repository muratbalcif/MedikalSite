import { z } from "zod";
import { templateSchema, type LabelTemplate } from "./label-model";

const TEMPLATES = "fs_pos_label_templates";
const SETTINGS = "fs_pos_label_settings";
const HISTORY = "fs_pos_label_history";
const HISTORY_LIMIT = 200;

export const settingsSchema = z.object({
  printer: z.string().nullable().default(null),
  /** Printer the user has seen a correct test label from. */
  verifiedPrinter: z.string().nullable().default(null),
  gapMm: z.number().min(0).max(20).default(2),
  density: z.number().int().min(0).max(15).default(8),
  direction: z.union([z.literal(0), z.literal(1)]).default(0),
  offsetXMm: z.number().min(-10).max(10).default(0),
  offsetYMm: z.number().min(-10).max(10).default(0),
});
export type LabelSettings = z.infer<typeof settingsSchema>;

const historySchema = z.object({
  id: z.string(),
  at: z.string(),
  printer: z.string(),
  template: z.string(),
  product: z.string(),
  copies: z.number(),
  status: z.enum(["sent", "queued", "failed"]),
  error: z.string().nullable(),
});
export type HistoryEntry = z.infer<typeof historySchema>;

function read(key: string): unknown {
  const raw = localStorage.getItem(key);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** Unreadable entries are skipped, and the original text is kept aside. */
function readList<T>(key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T[] {
  const value = read(key);
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [];
  const good = list.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  if (!Array.isArray(value) || good.length < list.length) {
    localStorage.setItem(`${key}_bozuk`, localStorage.getItem(key)!);
  }
  return good;
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error("Bilgisayara kaydedilemedi: depolama alanı dolu.");
  }
}

// shortcut: templates live on this computer; move them to the API when several tills must share them.
export const loadTemplates = () => readList<LabelTemplate>(TEMPLATES, templateSchema);
export const saveTemplates = (list: LabelTemplate[]) => write(TEMPLATES, list);

export function loadSettings(): LabelSettings {
  const parsed = settingsSchema.safeParse(read(SETTINGS) ?? {});
  return parsed.success ? parsed.data : settingsSchema.parse({});
}
export const saveSettings = (s: LabelSettings) => write(SETTINGS, settingsSchema.parse(s));

export const loadHistory = () => readList<HistoryEntry>(HISTORY, historySchema);
export function addHistory(entry: HistoryEntry): HistoryEntry[] {
  const next = [entry, ...loadHistory()].slice(0, HISTORY_LIMIT);
  write(HISTORY, next);
  return next;
}
