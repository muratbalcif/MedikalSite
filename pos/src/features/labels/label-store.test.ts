import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_TEMPLATES, EMPTY_DATA, isBuiltin } from "./label-model";
import { loadHistory, loadSettings, loadTemplates } from "./label-storage";
import { useLabelStore } from "./label-store";
import { printRaw } from "./printer";
import { renderPrint } from "./label-render";

vi.mock("./printer", () => ({ printRaw: vi.fn() }));
vi.mock("./label-render", () => ({ renderPrint: vi.fn() }));

const bitmap = { width: 8, height: 1, bytes: new Uint8Array([0]) };
const item = (name: string) => ({
  template: BUILTIN_TEMPLATES[0]!,
  data: { ...EMPTY_DATA, name },
  copies: 2,
});
const store = useLabelStore.getState;
const settled = () => vi.waitFor(() => expect(store().running).toBe(false));
const statuses = () => store().jobs.map((j) => j.status);

beforeEach(() => {
  localStorage.clear();
  vi.mocked(printRaw).mockReset().mockResolvedValue("sent");
  vi.mocked(renderPrint).mockReset().mockReturnValue({ bitmap, issues: [] });
  useLabelStore.setState({
    templates: [], jobs: [], history: [], running: false, dirty: false,
    draft: BUILTIN_TEMPLATES[0]!, settings: { ...loadSettings(), printer: "XP-470B" },
  });
});

describe("templates", () => {
  it("saves a ready template as a new one and loads it back", () => {
    store().editDraft({ name: "Raf etiketi" });
    store().saveDraft();
    const [saved] = loadTemplates();
    expect(saved!.name).toBe("Raf etiketi");
    expect(isBuiltin(saved!)).toBe(false);
    expect(saved).toEqual(store().draft);

    store().editDraft({ heightMm: 25 });
    store().saveDraft();
    expect(loadTemplates()).toHaveLength(1);
    expect(loadTemplates()[0]!.createdAt).toBe(saved!.createdAt);
  });
  it("does not save an invalid size", () => {
    store().editDraft({ widthMm: 500 });
    expect(() => store().saveDraft()).toThrow(/108 mm/);
    expect(loadTemplates()).toEqual([]);
  });
  it("keeps unreadable data aside instead of losing it", () => {
    store().saveDraft();
    const good = JSON.parse(localStorage.getItem("fs_pos_label_templates")!);
    const raw = JSON.stringify([...good, { id: "x" }]);
    localStorage.setItem("fs_pos_label_templates", raw);
    expect(loadTemplates()).toHaveLength(1);
    expect(localStorage.getItem("fs_pos_label_templates_bozuk")).toBe(raw);
  });
});

describe("print queue", () => {
  it("prints in order and writes the history", async () => {
    store().enqueue([item("A"), item("B")]);
    await settled();
    expect(statuses()).toEqual(["sent", "sent"]);
    expect(printRaw).toHaveBeenCalledTimes(2);
    expect(loadHistory().map((h) => h.product)).toEqual(["B", "A"]);
  });
  it("stops on a printer error and resumes on retry", async () => {
    vi.mocked(printRaw).mockRejectedValueOnce(new Error("Etiket bitmiş."));
    store().enqueue([item("A"), item("B")]);
    await settled();
    expect(statuses()).toEqual(["failed", "pending"]);
    expect(store().jobs[0]!.error).toBe("Etiket bitmiş.");
    expect(loadHistory()[0]).toMatchObject({ status: "failed", error: "Etiket bitmiş." });

    store().retryJobs();
    await settled();
    expect(statuses()).toEqual(["sent", "sent"]);
  });
  it("skips only the bad label when the label itself is wrong", async () => {
    vi.mocked(renderPrint).mockReturnValueOnce({
      bitmap,
      issues: [{ elementId: "e", level: "error", message: "Fiyat boş" }],
    });
    store().enqueue([item("A"), item("B")]);
    await settled();
    expect(statuses()).toEqual(["failed", "sent"]);
    expect(printRaw).toHaveBeenCalledTimes(1);
  });
  it("asks for a printer first", async () => {
    store().updateSettings({ printer: null });
    store().enqueue([item("A")]);
    await settled();
    expect(store().jobs[0]!.error).toMatch(/yazıcı seçin/);
    expect(printRaw).not.toHaveBeenCalled();
  });
});
