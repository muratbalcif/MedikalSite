import { create } from "zustand";
import {
  BUILTIN_TEMPLATES,
  EMPTY_DATA,
  isBuiltin,
  templateSchema,
  type LabelData,
  type LabelTemplate,
} from "./label-model";
import { renderPrint } from "./label-render";
import {
  addHistory,
  loadHistory,
  loadSettings,
  loadTemplates,
  saveSettings,
  saveTemplates,
  type HistoryEntry,
  type LabelSettings,
} from "./label-storage";
import { printRaw } from "./printer";
import { buildLabelJob } from "./tspl";

export interface PrintJob {
  id: string;
  template: LabelTemplate;
  data: LabelData;
  copies: number;
  status: "pending" | "sending" | "sent" | "queued" | "failed";
  error: string | null;
}

export interface BatchRow {
  productId: string;
  data: LabelData;
  copies: number;
}

interface LabelState {
  templates: LabelTemplate[];
  /** The template on the design screen; survives switching screens. */
  draft: LabelTemplate;
  dirty: boolean;
  data: LabelData;
  batch: BatchRow[];
  settings: LabelSettings;
  history: HistoryEntry[];
  jobs: PrintJob[];
  running: boolean;
  openTemplate: (t: LabelTemplate) => void;
  editDraft: (patch: Partial<LabelTemplate>) => void;
  setData: (data: LabelData) => void;
  setBatch: (batch: BatchRow[]) => void;
  saveDraft: () => void;
  deleteTemplate: (id: string) => void;
  updateSettings: (patch: Partial<LabelSettings>) => void;
  enqueue: (items: Pick<PrintJob, "template" | "data" | "copies">[]) => void;
  retryJobs: () => void;
  clearJobs: () => void;
}

export const allTemplates = (saved: LabelTemplate[]) => [...BUILTIN_TEMPLATES, ...saved];

/** Printing a job failed at the printer, so the next one would fail too. */
class PrinterError extends Error {}

async function sendJob(job: PrintJob, settings: LabelSettings): Promise<"sent" | "queued"> {
  if (!settings.printer) throw new PrinterError("Önce Yazıcı Ayarları'ndan yazıcı seçin.");
  const { bitmap, issues } = renderPrint(job.template, job.data, {
    xMm: settings.offsetXMm,
    yMm: settings.offsetYMm,
  });
  const error = issues.find((i) => i.level === "error");
  if (error) throw new Error(error.message);
  const { widthMm, heightMm, name } = job.template;
  const bytes = buildLabelJob(bitmap, widthMm, heightMm, settings, job.copies);
  try {
    return await printRaw(settings.printer, `Etiket: ${name}`, bytes);
  } catch (e) {
    throw new PrinterError(e instanceof Error ? e.message : "Yazdırılamadı");
  }
}

export const useLabelStore = create<LabelState>((set, get) => {
  const patchJob = (id: string, patch: Partial<PrintJob>) =>
    set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }));

  async function run() {
    if (get().running) return;
    set({ running: true });
    try {
      for (;;) {
        const job = get().jobs.find((j) => j.status === "pending");
        if (!job) return;
        const { settings } = get();
        patchJob(job.id, { status: "sending", error: null });
        let status: "sent" | "queued" | "failed" = "failed";
        let error: string | null = null;
        let stop = false;
        try {
          status = await sendJob(job, settings);
        } catch (e) {
          error = e instanceof Error ? e.message : "Yazdırılamadı";
          stop = e instanceof PrinterError;
        }
        patchJob(job.id, { status, error });
        try {
          const history = addHistory({
            id: job.id,
            at: new Date().toISOString(),
            printer: settings.printer ?? "",
            template: job.template.name,
            product: job.data.name || "Elle girilen",
            copies: job.copies,
            status,
            error,
          });
          set({ history });
        } catch {
          // A full disk must not stop printing.
        }
        // The rest stays pending until the user fixes the printer and retries.
        if (stop) return;
      }
    } finally {
      set({ running: false });
    }
  }

  return {
    templates: loadTemplates(),
    draft: BUILTIN_TEMPLATES[0]!,
    dirty: false,
    data: EMPTY_DATA,
    batch: [],
    settings: loadSettings(),
    history: loadHistory(),
    jobs: [],
    running: false,

    openTemplate: (t) => set({ draft: t, dirty: false }),
    editDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch }, dirty: true })),
    setData: (data) => set({ data }),
    setBatch: (batch) => set({ batch }),

    saveDraft: () => {
      const { draft, templates } = get();
      const now = new Date().toISOString();
      const isNew = !templates.some((t) => t.id === draft.id);
      const parsed = templateSchema.safeParse({
        ...draft,
        id: isBuiltin(draft) ? crypto.randomUUID() : draft.id,
        createdAt: isNew ? now : draft.createdAt,
        updatedAt: now,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
      const saved = parsed.data;
      const next = isNew
        ? [...templates, saved]
        : templates.map((t) => (t.id === saved.id ? saved : t));
      saveTemplates(next);
      set({ templates: next, draft: saved, dirty: false });
    },
    deleteTemplate: (id) => {
      const next = get().templates.filter((t) => t.id !== id);
      saveTemplates(next);
      // The open design stays on screen and can be saved again.
      set((s) => ({ templates: next, dirty: s.dirty || s.draft.id === id }));
    },
    updateSettings: (patch) => {
      const settings = { ...get().settings, ...patch };
      saveSettings(settings);
      set({ settings });
    },

    enqueue: (items) => {
      set((s) => ({
        // Finished jobs are in the history; failed and waiting ones stay visible.
        jobs: [
          ...s.jobs.filter((j) => j.status !== "sent" && j.status !== "queued"),
          ...items.map((i) => ({
            ...i,
            id: crypto.randomUUID(),
            status: "pending" as const,
            error: null,
          })),
        ],
      }));
      void run();
    },
    retryJobs: () => {
      set((s) => ({
        jobs: s.jobs.map((j) => (j.status === "failed" ? { ...j, status: "pending" } : j)),
      }));
      void run();
    },
    clearJobs: () => set((s) => ({ jobs: s.jobs.filter((j) => j.status === "sending") })),
  };
});
