"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ModulePage } from "@/components/auth/module-page";
import { ApiError } from "@/lib/api-client";
import { fileHash, uploadResizedImage } from "@/lib/r2-image-upload";
import { catalogService, type ImageMatch } from "@/services/admin-api.service";

const MAX_FILES = 200;

type Row = ImageMatch & {
  file: File;
  contentHash: string;
  preview: string;
  isPrimary: boolean;
  state: "waiting" | "uploading" | "done" | "failed";
  error?: string;
};

const STATE_LABELS = {
  waiting: "Bekliyor",
  uploading: "Yükleniyor…",
  done: "Yüklendi",
  failed: "Yüklenemedi",
} as const;

function problem(row: Row): string {
  if (row.status === "DUPLICATE") {
    return `Aynı görsel bu üründe zaten var: ${row.products[0]?.name}`;
  }
  if (row.status === "AMBIGUOUS") {
    return `Birden fazla ürünle eşleşiyor: ${row.products
      .map((product) => product.sku)
      .join(", ")}. Dosyayı “${row.products[0]?.sku}-1” gibi adlandırın.`;
  }
  return "Bu SKU veya barkodla ürün bulunamadı";
}

/** The API allows a fixed number of requests a minute; large batches wait. */
async function whenAllowed<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const limited = error instanceof ApiError && error.status === 429;
      if (!limited || attempt >= 7) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }
}

async function matchFiles(files: File[]): Promise<Row[]> {
  const hashed: { file: File; contentHash: string }[] = [];
  for (const file of files) {
    hashed.push({ file, contentHash: await fileHash(file) });
  }
  const matches = await catalogService.matchImages(
    hashed.map(({ file, contentHash }) => ({
      filename: file.name,
      contentHash,
    })),
  );
  const rows = matches
    .map((match, index): Row => ({
      ...match,
      ...hashed[index]!,
      preview: URL.createObjectURL(hashed[index]!.file),
      isPrimary: false,
      state: "waiting",
    }))
    .sort(
      (a, b) =>
        (a.products[0]?.sku ?? "").localeCompare(b.products[0]?.sku ?? "") ||
        a.order - b.order,
    );
  // A product without images gets its first file as the primary image.
  const seen = new Set<string>();
  for (const row of rows) {
    const product = row.products[0];
    if (row.status !== "MATCHED" || !product || seen.has(product.id)) continue;
    seen.add(product.id);
    row.isPrimary = product.imageCount === 0;
  }
  return rows;
}

export default function BulkImagesPage() {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);
  const change = (contentRow: Row, patch: Partial<Row>) =>
    setRows((all) =>
      all.map((row) =>
        row.preview === contentRow.preview ? { ...row, ...patch } : row,
      ),
    );

  const match = useMutation({
    mutationFn: async (files: File[]) => {
      if (files.length > MAX_FILES) {
        throw new Error(`Bir seferde en çok ${MAX_FILES} görsel seçin.`);
      }
      return matchFiles(files);
    },
    onSuccess: (next) => {
      rows.forEach((row) => URL.revokeObjectURL(row.preview));
      setRows(next);
    },
  });

  const upload = useMutation({
    mutationFn: async (pending: Row[]) => {
      // One at a time: the order of the files is the order of the images.
      for (const row of pending) {
        const productId = row.products[0]!.id;
        change(row, { state: "uploading", error: undefined });
        try {
          const uploaded = await whenAllowed(() =>
            uploadResizedImage({
              file: row.file,
              folder: `products/${productId}`,
            }),
          );
          await whenAllowed(() =>
            catalogService.registerImage(productId, {
              url: uploaded.publicUrl,
              objectKey: uploaded.objectKey,
              alt: row.alt.trim() || undefined,
              isPrimary: row.isPrimary,
              contentHash: row.contentHash,
            }),
          );
          change(row, { state: "done" });
        } catch (error) {
          change(row, {
            state: "failed",
            error: error instanceof Error ? error.message : "Bilinmeyen hata",
          });
        }
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["admin-products"] }),
  });

  const busy = match.isPending || upload.isPending;
  useEffect(() => {
    if (!upload.isPending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [upload.isPending]);

  const matched = rows.filter((row) => row.status === "MATCHED");
  const problems = rows.filter((row) => row.status !== "MATCHED");
  const pending = matched.filter((row) => row.state !== "done");
  const count = (state: Row["state"]) =>
    matched.filter((row) => row.state === state).length;

  return (
    <ModulePage permission="product.update">
      <div className="space-y-4">
        <div>
          <Link href="/products" className="text-sm text-[#1b6b8f] underline">
            ← Ürünler
          </Link>
          <h2 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-semibold">
            Toplu görsel yükleme
          </h2>
          <p className="text-sm text-slate-600">
            Dosya adı ürünün SKU’su veya barkodu olmalı. Aynı ürünün diğer
            görselleri için sonuna numara ekleyin: TNS-001.jpg, TNS-001-2.jpg.
          </p>
        </div>

        <label className="block rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <span className="mb-2 block font-medium text-slate-700">
            Görselleri seçin (JPEG, PNG, WebP; en çok {MAX_FILES})
          </span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) match.mutate(files);
            }}
          />
        </label>
        {match.isPending ? (
          <p className="text-sm text-slate-600">Dosyalar eşleştiriliyor…</p>
        ) : null}
        {match.error ? (
          <p role="alert" className="text-sm text-red-700">
            {match.error.message}
          </p>
        ) : null}

        {rows.length ? (
          <p role="status" className="text-sm">
            {matched.length} görsel eşleşti, {problems.length} dosya
            yüklenmeyecek. Yüklenen: <strong>{count("done")}</strong>, hatalı:{" "}
            <strong>{count("failed")}</strong>.
          </p>
        ) : null}

        {problems.length ? (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
            <h3 className="font-medium text-amber-900">
              Yüklenmeyecek dosyalar
            </h3>
            <ul className="mt-2 max-h-64 space-y-1 overflow-auto">
              {problems.map((row) => (
                <li key={row.preview}>
                  <strong className="break-all">{row.filename}</strong>:{" "}
                  {problem(row)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {matched.length ? (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-3">Görsel</th>
                    <th className="px-3 py-3">Ürün</th>
                    <th className="px-3 py-3">Alt metin</th>
                    <th className="px-3 py-3">Ana görsel</th>
                    <th className="px-3 py-3">Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {matched.map((row) => {
                    const product = row.products[0]!;
                    const locked = busy || row.state === "done";
                    return (
                      <tr key={row.preview} className="border-t border-slate-100">
                        <td className="px-3 py-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={row.preview}
                            alt=""
                            className="h-12 w-12 rounded object-cover"
                          />
                          <span className="block max-w-40 truncate text-xs text-slate-500">
                            {row.filename}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <Link
                            href={`/products/${product.id}?tab=images`}
                            target="_blank"
                            className="underline"
                          >
                            {product.name}
                          </Link>
                          <span className="block font-mono text-xs text-slate-500">
                            {product.sku}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            aria-label={`${row.filename} alt metni`}
                            value={row.alt}
                            maxLength={200}
                            disabled={locked}
                            onChange={(e) => change(row, { alt: e.target.value })}
                            className="w-full min-w-48 rounded border border-slate-300 px-2 py-1"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="radio"
                            name={`primary-${product.id}`}
                            aria-label={`${row.filename} ana görsel olsun`}
                            checked={row.isPrimary}
                            disabled={locked}
                            onChange={() =>
                              setRows((all) =>
                                all.map((other) =>
                                  other.products[0]?.id === product.id
                                    ? {
                                        ...other,
                                        isPrimary: other.preview === row.preview,
                                      }
                                    : other,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              row.state === "failed"
                                ? "text-red-700"
                                : row.state === "done"
                                  ? "text-emerald-700"
                                  : "text-slate-600"
                            }
                          >
                            {STATE_LABELS[row.state]}
                            {row.error ? `: ${row.error}` : ""}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              disabled={busy || !pending.length}
              onClick={() => upload.mutate(pending)}
              className="rounded-md bg-[#16324f] px-4 py-2 text-sm text-white disabled:opacity-40"
            >
              {upload.isPending
                ? `Yükleniyor… ${count("done")} / ${matched.length}`
                : `${pending.length} görseli yükle`}
            </button>
          </>
        ) : null}
      </div>
    </ModulePage>
  );
}
