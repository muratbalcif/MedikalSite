"use client";

import { importJobStatusLabel } from "@/lib/enum-labels";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api-client";
import { authStorage } from "@/lib/auth-storage";
import { ImportMapping } from "@/components/catalog/import-mapping";
import {
  importsService,
  type AdminImportJob,
  type ImportUnmatched,
  type ProductImportOptions,
} from "@/services/admin-api.service";

type ImportKind = "products" | "prices" | "stock" | "attributes";

const SAMPLE_BY_KIND: Record<
  ImportKind,
  { href: string; label: string; columns: string }
> = {
  products: {
    href: "/samples/ornek-urun-aktarimi.xlsx",
    label: "Örnek ürün Excel indir",
    columns:
      "Ürün Kodu (boşsa otomatik), Ürün Adı, Marka, Kategori, KDV Oranı, Perakende Fiyatı, Kampanya Fiyatı, Toptan Fiyatı, Kurumsal Fiyatı, Stok, Minimum Stok, Aktif (Evet | Hayır), URL Adresi, Barkod, Açıklama",
  },
  prices: {
    href: "/samples/ornek-fiyat-guncelleme.xlsx",
    label: "Örnek fiyat Excel indir",
    columns:
      "Ürün Kodu, Fiyat Tipi (Perakende | Kampanya | Toptan | Kurumsal), Fiyat, Başlangıç Tarihi, Bitiş Tarihi (YYYY-AA-GG)",
  },
  stock: {
    href: "/samples/ornek-stok-guncelleme.xlsx",
    label: "Örnek stok Excel indir",
    columns: "Ürün Kodu, Miktar, İşlem (Eşitle | Artır | Azalt), Neden",
  },
  attributes: {
    href: "/samples/ornek-teknik-ozellik.xlsx",
    label: "Örnek teknik özellik Excel indir",
    columns:
      "Ürün Kodu, Özellik Adı, Değer (Evet | Hayır; çoklu seçim virgülle), Birim (boşsa şablondaki)",
  },
};

/** The API lets another request take over a job after this long. */
const STALE_JOB_MS = 15 * 60 * 1000;

/** A proxy may cut a long import off while the API keeps working on it. */
async function confirmImport(
  id: string,
  kind: ImportKind,
): Promise<AdminImportJob> {
  try {
    return await importsService.confirm(id, kind);
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500)
      throw error;
    const job = await importsService.get(id).catch(() => null);
    if (!job || job.status === "READY") throw error;
    return job;
  }
}

async function downloadErrors(id: string): Promise<void> {
  const token = authStorage.getAccessToken();
  const response = await fetch(importsService.errorsXlsxUrl(id), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new Error("Hata dosyası indirilemedi");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `aktarim-hatalari-${id}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}

const hasErrors = (row: Record<string, unknown>) =>
  Array.isArray(row.errors) && row.errors.length > 0;

export function ImportFlow({
  kind,
  title,
  previewFn,
}: {
  kind: ImportKind;
  title: string;
  previewFn: (
    file: File,
    options: ProductImportOptions,
  ) => Promise<AdminImportJob>;
}) {
  const queryClient = useQueryClient();
  const [job, setJob] = useState<AdminImportJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [options, setOptions] = useState<ProductImportOptions>({
    existing: "update",
    brandMap: {},
    categoryMap: {},
  });
  const sample = SAMPLE_BY_KIND[kind];

  const previewMutation = useMutation({
    mutationFn: (input: { file: File; options: ProductImportOptions }) =>
      previewFn(input.file, input.options),
    onSuccess: (data) => {
      setJob(data);
      setError(null);
    },
    onError: (err: Error) => setError(err.message),
  });

  const confirmMutation = useMutation({
    mutationFn: (id: string) => confirmImport(id, kind),
    onSuccess: (data) => {
      setJob(data);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-imports"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  // Opened from the history: an earlier import, to follow or finish it.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("job");
    if (!id) return;
    importsService
      .get(id)
      .then(setJob)
      .catch((err: Error) => setError(err.message));
  }, []);

  const runningId = job?.status === "PROCESSING" ? job.id : null;
  useEffect(() => {
    if (!runningId) return;
    const timer = window.setInterval(() => {
      // A missed answer is asked again three seconds later.
      importsService
        .get(runningId)
        .then((next) =>
          setJob((current) => (current?.id === runningId ? next : current)),
        )
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [runningId]);

  function preview(nextFile: File | null, nextOptions: ProductImportOptions) {
    setFile(nextFile);
    setOptions(nextOptions);
    if (nextFile) {
      previewMutation.mutate({ file: nextFile, options: nextOptions });
    }
  }

  const unmatched =
    kind === "products" && job?.status === "READY"
      ? (job.preview as { unmatched?: ImportUnmatched } | undefined)?.unmatched
      : undefined;

  const previewRows = (() => {
    // After the import only the rows that still need attention matter.
    if (job?.summary) return job.errorRows ?? [];
    if (!job?.preview) return [];
    if (Array.isArray(job.preview)) {
      return job.preview as Array<Record<string, unknown>>;
    }
    if (
      typeof job.preview === "object" &&
      job.preview !== null &&
      Array.isArray((job.preview as { rows?: unknown }).rows)
    ) {
      return (job.preview as { rows: Array<Record<string, unknown>> }).rows;
    }
    return [];
  })();

  const shownRows = [
    ...previewRows.filter(hasErrors),
    ...previewRows.filter((row) => !hasErrors(row)),
  ].slice(0, 100);

  const canRetry =
    (job?.status === "PARTIAL" || job?.status === "FAILED") &&
    !!job.summary &&
    job.summary.failed > job.summary.invalid;
  // `waiting` rows of a job nobody works on any more, e.g. after a restart.
  const canResume =
    job?.status === "PROCESSING" &&
    !!job.startedAt &&
    Date.parse(job.startedAt) < Date.now() - STALE_JOB_MS;
  const canImport =
    !!job &&
    (canRetry ||
      canResume ||
      (job.status === "READY" &&
        (kind === "products"
          ? job.newRows + job.updateRows > 0
          : job.validRows > 0)));
  const running = confirmMutation.isPending || (!!runningId && !canResume);

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6">
        <p className="mb-2 text-sm text-slate-600">
          Desteklenen formatlar: CSV, XLSX
        </p>
        <p className="mb-3 text-xs text-slate-500">
          Beklenen kolonlar:{" "}
          <span className="font-mono">{sample.columns}</span>
        </p>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <a
            href={sample.href}
            download
            className="inline-flex min-h-11 items-center rounded-md border border-[#1b6b8f] bg-[#f0f5f8] px-4 py-2 text-sm font-medium text-[#16324f] hover:bg-[#d9e8ef]"
          >
            {sample.label}
          </a>
          <span className="text-xs text-slate-500">
            Örnek dosyayı indirip düzenleyerek yükleyebilirsiniz.
          </span>
        </div>
        <input
          type="file"
          accept=".csv,.xlsx,.xls"
          aria-label="İçe aktarım dosyası seç"
          onChange={(e) => {
            const next = e.target.files?.[0];
            if (next)
              preview(next, { ...options, brandMap: {}, categoryMap: {} });
            // Lets the corrected file be picked again under the same name.
            e.target.value = "";
          }}
        />
        {file ? (
          <p className="mt-2 text-sm text-slate-600">{file.name}</p>
        ) : null}
        {kind === "products" ? (
          <label className="mt-4 block text-sm">
            <span className="mb-1 block font-medium text-slate-700">
              Ürün kodu sistemde zaten varsa
            </span>
            <select
              value={options.existing}
              disabled={previewMutation.isPending || confirmMutation.isPending}
              onChange={(e) =>
                preview(job?.status === "READY" ? file : null, {
                  ...options,
                  existing: e.target.value as ProductImportOptions["existing"],
                })
              }
              className="rounded-md border border-slate-300 px-3 py-2"
            >
              <option value="update">
                Güncelle (yalnız dolu hücreler değişir)
              </option>
              <option value="skip">Atla, mevcut ürüne dokunma</option>
            </select>
          </label>
        ) : null}
        {previewMutation.isPending ? (
          <p role="status" className="mt-2 text-sm text-slate-600">
            Dosya kontrol ediliyor…
          </p>
        ) : null}
      </div>
      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800">
          {error}
        </p>
      )}
      {job && (
        <>
          <div className="grid gap-3 sm:grid-cols-5">
            <Stat label="Toplam" value={job.totalRows} />
            <Stat label="Geçerli" value={job.validRows} />
            <Stat label="Hatalı" value={job.invalidRows} />
            <Stat label="Yeni" value={job.newRows} />
            <Stat label="Güncelleme" value={job.updateRows} />
          </div>
          <p className="text-sm text-slate-600">
            Durum:{" "}
            <strong>
              {confirmMutation.isPending
                ? importJobStatusLabel("PROCESSING")
                : canResume
                  ? "Yarım kaldı"
                  : importJobStatusLabel(job.status)}
              {job.status === "COMPLETED" && job.failedRows > 0
                ? `, ${job.failedRows} hatalı satır aktarılmadı`
                : ""}
            </strong>{" "}
            — {job.filename}
          </p>
          {canResume ? (
            <p role="alert" className="text-sm text-amber-800">
              Bu aktarım yarım kalmış. Tamamlanan satırlar korunur; kalan
              satırlar için aktarımı sürdürün.
            </p>
          ) : running ? (
            <p role="status" className="text-sm text-slate-600">
              Satırlar işleniyor
              {runningId && job.summary
                ? `: ${job.summary.waiting} satır kaldı`
                : "…"}{" "}
              Sayfadan ayrılabilirsiniz, sonuç aktarım geçmişinde görünür.
            </p>
          ) : null}
          {unmatched &&
          unmatched.brands.length + unmatched.categories.length > 0 ? (
            <ImportMapping
              key={job.id}
              unmatched={unmatched}
              options={options}
              busy={previewMutation.isPending}
              onApply={(next) => preview(file, next)}
            />
          ) : null}
          {previewRows.length > 0 && (
            <div className="overflow-x-auto rounded-lg border bg-white">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-2 py-2">Satır</th>
                    <th className="px-2 py-2">Ürün Kodu</th>
                    <th className="px-2 py-2">Ürün Adı</th>
                    {kind === "attributes" ? (
                      <th className="px-2 py-2">Özellik: değer</th>
                    ) : null}
                    <th className="px-2 py-2">Durum</th>
                    <th className="px-2 py-2">Hatalar</th>
                  </tr>
                </thead>
                <tbody>
                  {(shownRows as Array<Record<string, unknown>>).map((row, idx) => (
                    <tr key={idx} className="border-t">
                      <td className="px-2 py-1">
                        {String(row.rowNumber ?? idx + 1)}
                      </td>
                      <td className="px-2 py-1 font-mono">
                        {String(row.sku ?? "")}
                      </td>
                      <td className="px-2 py-1">{String(row.name ?? "")}</td>
                      {kind === "attributes" ? (
                        <td className="px-2 py-1">
                          {String(row.attribute ?? "")}: {String(row.value ?? "")}{" "}
                          {String(row.unit ?? "")}
                        </td>
                      ) : null}
                      <td className="px-2 py-1">
                        {hasErrors(row)
                          ? "Hatalı"
                          : row.status === "SKIPPED"
                            ? "Atlanacak"
                            : row.isUpdate || kind === "stock"
                            ? "Güncelleme"
                            : "Yeni"}
                      </td>
                      <td className="px-2 py-1 text-red-700">
                        {Array.isArray(row.errors)
                          ? (row.errors as string[]).join("; ")
                          : ""}
                        {Array.isArray(row.warnings) ? (
                          <span className="text-amber-800">
                            {(row.warnings as string[]).join("; ")}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!canImport || running}
              onClick={() => confirmMutation.mutate(job.id)}
              className="rounded-md bg-[#16324f] px-4 py-2 text-sm text-white disabled:opacity-40"
            >
              {running
                ? "İşleniyor…"
                : canResume
                  ? "Yarım kalan aktarımı sürdür"
                  : canRetry
                    ? "Başarısız satırları yeniden dene"
                  : "Aktarımı Başlat"}
            </button>
            {(job.failedRows > 0 || job.invalidRows > 0) && (
              <button
                type="button"
                className="rounded-md border px-4 py-2 text-sm"
                onClick={() =>
                  void downloadErrors(job.id).catch((err: Error) =>
                    setError(err.message),
                  )
                }
              >
                Hatalı satırları Excel indir
              </button>
            )}
          </div>
          {job.summary && job.status !== "PROCESSING" ? (
            <div
              role="status"
              className="space-y-2 rounded-xl border border-slate-200 bg-white p-4"
            >
              <h4 className="font-semibold">Aktarım sonucu</h4>
              <div className="grid gap-3 sm:grid-cols-5">
                <Stat label="Toplam" value={job.totalRows} />
                <Stat label="Oluşturulan" value={job.summary.created} />
                <Stat label="Güncellenen" value={job.summary.updated} />
                <Stat label="Atlanan" value={job.summary.skipped} />
                <Stat label="Hatalı" value={job.summary.failed} />
              </div>
              {job.summary.failed > 0 ? (
                <p className="text-sm text-slate-600">
                  Hatalı satırlar diğerlerini etkilemedi. Nedenleri tabloda; Excel
                  dosyasında düzeltip yeniden yükleyebilirsiniz.
                </p>
              ) : null}
              {kind === "products" ? (
              <p className="text-sm text-slate-600">
                Yeni ürünler POS’ta satışa açık, web mağazasında taslaktır.
                Görsel ve açıklama ekledikten sonra{" "}
                <Link href="/products" className="text-[#1b6b8f] underline">
                  ürün listesinden
                </Link>{" "}
                yayınlayın.
              </p>
              ) : null}
            </div>
          ) : (job.status === "COMPLETED" || job.status === "PARTIAL") && (
            <p className="text-sm">
              Başarılı: <strong>{job.successRows}</strong> — Hatalı:{" "}
              <strong>{job.failedRows}</strong>
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-xl font-semibold">{value}</p>
    </div>
  );
}
