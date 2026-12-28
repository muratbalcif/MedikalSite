import { useLabelStore } from "./label-store";

const STATUS = {
  sent: ["Yazıcıya gönderildi", "text-[var(--success)]"],
  queued: ["Windows kuyruğunda", "text-amber-700"],
  failed: ["Hata", "text-[var(--error)]"],
} as const;

export function PrintHistory() {
  const history = useLabelStore((s) => s.history);
  if (history.length === 0) return <p className="p-5 text-slate-500">Henüz baskı yok.</p>;
  return (
    <div className="p-5">
      <table className="w-full rounded-xl bg-white text-left text-sm">
        <caption className="pb-2 text-left text-xs text-slate-500">
          Bu bilgisayardaki son 200 baskı. &quot;Yazıcıya gönderildi&quot;, etiketin çıktığını kanıtlamaz.
        </caption>
        <thead>
          <tr className="border-b border-[var(--border)] text-xs text-slate-500">
            {["Tarih", "Ürün", "Şablon", "Kopya", "Yazıcı", "Durum"].map((h) => (
              <th key={h} scope="col" className="px-3 py-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {history.map((h, i) => (
            <tr key={`${h.id}-${i}`} className="border-b border-[var(--border)]">
              <td className="whitespace-nowrap px-3 py-2">{new Date(h.at).toLocaleString("tr-TR")}</td>
              <td className="px-3 py-2">{h.product}</td>
              <td className="px-3 py-2">{h.template}</td>
              <td className="px-3 py-2 tabular-nums">{h.copies}</td>
              <td className="px-3 py-2">{h.printer || "—"}</td>
              <td className={`px-3 py-2 ${STATUS[h.status][1]}`}>
                {STATUS[h.status][0]}
                {h.error ? `: ${h.error}` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
