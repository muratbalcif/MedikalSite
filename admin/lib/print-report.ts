import type { Report } from "@/services/purchasing.service";

const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

export function reportCell(
  value: string | number | null,
  kind: Report["columns"][number]["kind"],
): string {
  if (value === null || value === "") return "";
  if (kind === "money") {
    return Number(value).toLocaleString("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (kind === "number") return Number(value).toLocaleString("tr-TR");
  if (kind === "date") return String(value).split("-").reverse().join(".");
  return String(value);
}

/** Opens the print dialog, where "save as PDF" is a printer. */
export function printReport(report: Report, subtitle: string): void {
  const side = (kind: string) =>
    kind === "money" || kind === "number" ? ' class="n"' : "";
  const row = (cells: string[], tag: string) =>
    `<tr>${cells
      .map((cell, i) => `<${tag}${side(report.columns[i]!.kind)}>${escape(cell)}</${tag}>`)
      .join("")}</tr>`;
  const frame = document.createElement("iframe");
  frame.title = "Yazdırma";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.srcdoc = `<!doctype html><html lang="tr"><head><meta charset="utf-8">
<title>${escape(report.title)}</title><style>
@page{size:A4 landscape;margin:12mm}
body{font:11px system-ui,sans-serif;color:#111}h1{font-size:16px;margin:0}
p{margin:4px 0 10px;color:#555}table{width:100%;border-collapse:collapse}
thead{display:table-header-group}tr{break-inside:avoid}
th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}
th{background:#eee}.n{text-align:right;white-space:nowrap}
</style></head><body><h1>${escape(report.title)}</h1><p>${escape(subtitle)}</p>
<table><thead>${row(
    report.columns.map((column) => column.label),
    "th",
  )}</thead><tbody>${report.rows
    .map((cells) =>
      row(
        cells.map((cell, i) => reportCell(cell, report.columns[i]!.kind)),
        "td",
      ),
    )
    .join("")}</tbody></table></body></html>`;
  frame.onload = () => {
    const view = frame.contentWindow!;
    view.onafterprint = () => frame.remove();
    view.focus();
    view.print();
  };
  document.body.append(frame);
}
