"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Fragment, useState, type FormEvent } from "react";
import { ModulePage } from "@/components/auth/module-page";
import { ExternalRowForm } from "@/components/catalog/external-row-form";
import { usePermissions } from "@/hooks/use-permissions";
import {
  externalProductsService,
  type ExternalFilter,
  type ExternalProduct,
  type ExternalStatus,
} from "@/services/external-products.service";

const STATUS: Record<ExternalStatus, { label: string; tone: string }> = {
  PENDING: { label: "Bekliyor", tone: "bg-amber-100 text-amber-900" },
  IMPORTED: { label: "İçe aktarıldı", tone: "bg-green-100 text-green-900" },
  DUPLICATE: { label: "Yinelenen", tone: "bg-slate-200 text-slate-800" },
  FAILED: { label: "Hatalı", tone: "bg-red-100 text-red-900" },
};
const input = "rounded border border-slate-300 bg-white px-3 py-2 text-sm";
const button =
  "rounded border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50";
const primary =
  "rounded bg-[#16324f] px-3 py-2 text-sm text-white disabled:opacity-50";

const canImport = (row: ExternalProduct) =>
  row.importStatus === "PENDING" || row.importStatus === "FAILED";

export default function ExternalProductsPage() {
  return (
    <ModulePage permission="import.read">
      <ExternalProducts />
    </ModulePage>
  );
}

function ExternalProducts() {
  const { can } = usePermissions();
  const mayImport = can("import.create") && can("product.create");
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ExternalFilter & { status?: string }>(
    {},
  );
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const list = useQuery({
    queryKey: ["external-products", "list", page, filter],
    queryFn: () => externalProductsService.list(page, filter),
  });
  const report = useQuery({
    queryKey: ["external-products", "report", filter.source],
    queryFn: () => externalProductsService.report(filter.source),
  });
  const refresh = () => {
    setSelected([]);
    return queryClient.invalidateQueries({ queryKey: ["external-products"] });
  };

  const upload = useMutation({
    mutationFn: (form: FormData) =>
      externalProductsService.upload(
        form.get("file") as File,
        String(form.get("source")),
      ),
    onMutate: () => setMessage(""),
    onSuccess: (result) =>
      setMessage(
        `${result.added} yeni kayıt eklendi, ${result.alreadyKnown} kayıt zaten vardı, ${result.rejected} satır okunamadı.` +
          result.errors
            .slice(0, 5)
            .map((error) => ` Satır ${error.row}: ${error.message}.`)
            .join(""),
      ),
    onSettled: refresh,
  });

  const runImport = useMutation({
    mutationFn: async (ids?: string[]) => {
      if (ids) return externalProductsService.importIds(ids);
      const { q, brand, category, source } = filter;
      const total = { imported: 0, duplicates: 0, failed: 0, remaining: 0 };
      do {
        const step = await externalProductsService.importNext({
          q,
          brand,
          category,
          source,
        });
        total.imported += step.imported;
        total.duplicates += step.duplicates;
        total.failed += step.failed;
        total.remaining = step.remaining;
        setMessage(
          `${total.imported} ürün aktarıldı, ${step.remaining} ürün kaldı…`,
        );
      } while (total.remaining > 0);
      return total;
    },
    onMutate: () => setMessage(""),
    onSuccess: (result) =>
      setMessage(
        `${result.imported} ürün pasif olarak aktarıldı, ${result.duplicates} yinelenen, ${result.failed} hatalı.`,
      ),
    onSettled: refresh,
  });

  const rows = list.data?.items ?? [];
  const selectable = rows.filter(canImport).map((row) => row.id);
  const busy = upload.isPending || runImport.isPending;
  const error = list.error ?? report.error ?? upload.error ?? runImport.error;
  const changeFilter = (patch: typeof filter) => {
    setFilter({ ...filter, ...patch });
    setPage(1);
    setSelected([]);
  };

  return (
    <div className="space-y-4">
      <Link href="/imports" className="text-sm text-[#1b6b8f] underline">
        ← Toplu işlemler
      </Link>
      <div>
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold">
          Kaynak Katalogdan Aktarım
        </h2>
        <p className="text-sm text-slate-500">
          Ürünler pasif, fiyatsız ve stoksuz açılır. Fiyat verip onayladığınızda
          POS’ta satışa açılır; web mağazası için ürün sayfasından yayınlayın.
          Kaynak fiyatı yalnızca bilgi içindir.
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(
          [
            ["Bekleyen", report.data?.pending],
            ["İçe aktarılan", report.data?.imported],
            ["Yinelenen", report.data?.duplicates],
            ["Hatalı", report.data?.failed],
            ["Ana kategori", report.data?.mainCategories],
            ["Alt kategori", report.data?.subCategories],
            ["Marka", report.data?.brands],
            ["Toplam ürün", report.data?.products],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-white p-3">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="text-xl font-semibold">{value ?? "–"}</dd>
          </div>
        ))}
      </dl>

      {mayImport ? (
        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            upload.mutate(new FormData(event.currentTarget));
          }}
        >
          <label className="text-sm">
            <span className="mb-1 block">Kaynak adı</span>
            <input
              name="source"
              required
              minLength={2}
              maxLength={100}
              placeholder="Örn. tedarikçi adı"
              className={input}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block">CSV veya Excel dosyası</span>
            <input name="file" type="file" required accept=".csv,.xlsx,.xls" />
          </label>
          <button className={primary} disabled={busy}>
            {upload.isPending ? "Yükleniyor…" : "Dosyayı yükle"}
          </button>
          <a
            href="/samples/ornek-kaynak-katalog.csv"
            download
            className="py-2 text-sm text-[#1b6b8f] underline"
          >
            Örnek dosya indir
          </a>
          <p className="w-full text-xs text-slate-500">
            Yalnızca kullanma izniniz olan kataloğu yükleyin. Açıklama ve
            görseller ürüne kopyalanmaz.
          </p>
        </form>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {(
          [
            ["q", "Ürün adı"],
            ["brand", "Marka"],
            ["category", "Kategori"],
            ["source", "Kaynak"],
          ] as const
        ).map(([key, label]) => (
          <input
            key={key}
            type="search"
            aria-label={label}
            placeholder={label}
            className={input}
            value={filter[key] ?? ""}
            onChange={(event) => changeFilter({ [key]: event.target.value })}
          />
        ))}
        <select
          aria-label="Durum"
          className={input}
          value={filter.status ?? ""}
          onChange={(event) => changeFilter({ status: event.target.value })}
        >
          <option value="">Tüm durumlar</option>
          {Object.entries(STATUS).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {mayImport ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={primary}
            disabled={busy || !selected.length}
            onClick={() => runImport.mutate(selected)}
          >
            Seçilenleri aktar ({selected.length})
          </button>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Filtreye uyan bütün bekleyen ürünler pasif olarak aktarılsın mı?",
                )
              )
                runImport.mutate(undefined);
            }}
          >
            Filtredeki tüm bekleyenleri aktar
          </button>
        </div>
      ) : null}

      <p role="status" className="text-sm text-slate-700">
        {message}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error.message}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Sayfadakilerin tümünü seç"
                  disabled={!mayImport || !selectable.length}
                  checked={
                    selectable.length > 0 &&
                    selectable.length === selected.length
                  }
                  onChange={(event) =>
                    setSelected(event.target.checked ? selectable : [])
                  }
                />
              </th>
              <th className="px-3 py-2">Ürün</th>
              <th className="px-3 py-2">Marka</th>
              <th className="px-3 py-2">Kategori</th>
              <th className="px-3 py-2">Kaynak fiyatı</th>
              <th className="px-3 py-2">Durum</th>
              <th className="px-3 py-2">
                <span className="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.id}>
                <tr className="border-t align-top">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`${row.name || "Adsız ürün"} seç`}
                      disabled={!mayImport || !canImport(row)}
                      checked={selected.includes(row.id)}
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? [...selected, row.id]
                            : selected.filter((id) => id !== row.id),
                        )
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <p className="font-medium">{row.name || "Adsız ürün"}</p>
                    <p className="text-xs text-slate-500">
                      {row.sku ?? "Kod yok"} · {row.source}
                      {row.sourceUrl ? (
                        <>
                          {" · "}
                          <a
                            href={row.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                          >
                            Kaynak
                          </a>
                        </>
                      ) : null}
                    </p>
                  </td>
                  <td className="px-3 py-2">{row.brand ?? "–"}</td>
                  <td className="px-3 py-2">{row.category ?? "–"}</td>
                  <td className="px-3 py-2">{row.referencePrice ?? "–"}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${STATUS[row.importStatus].tone}`}
                    >
                      {row.importedProduct?.active &&
                      row.importStatus === "IMPORTED"
                        ? "Satışta"
                        : STATUS[row.importStatus].label}
                    </span>
                    {row.statusReason ? (
                      <p className="mt-1 text-xs text-slate-600">
                        {row.statusReason}
                      </p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {row.importedProduct ? (
                      <Link
                        href={`/products/${row.importedProduct.id}`}
                        className="mr-3 text-[#1b6b8f] underline"
                      >
                        {row.importStatus === "DUPLICATE"
                          ? "Mevcut ürün"
                          : "Ürünü düzenle"}
                      </Link>
                    ) : null}
                    {rowAction(row, can) ? (
                      <button
                        type="button"
                        className="text-[#1b6b8f] underline"
                        aria-expanded={openRow === row.id}
                        onClick={() =>
                          setOpenRow(openRow === row.id ? null : row.id)
                        }
                      >
                        {rowAction(row, can)}
                      </button>
                    ) : null}
                  </td>
                </tr>
                {openRow === row.id && rowAction(row, can) ? (
                  <tr className="bg-slate-50">
                    <td colSpan={7} className="px-3 py-3">
                      <ExternalRowForm
                        row={row}
                        onDone={() => {
                          setOpenRow(null);
                          void refresh();
                        }}
                      />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
        {!rows.length ? (
          <p className="p-6 text-center text-sm text-slate-500">
            {list.isLoading ? "Yükleniyor…" : "Kayıt yok."}
          </p>
        ) : null}
      </div>

      {(list.data?.meta.totalPages ?? 0) > 1 ? (
        <div className="flex items-center gap-3 text-sm">
          <button
            type="button"
            className={button}
            disabled={page <= 1}
            onClick={() => {
              setPage(page - 1);
              setSelected([]);
            }}
          >
            Önceki
          </button>
          <span>
            {page} / {list.data?.meta.totalPages}
          </span>
          <button
            type="button"
            className={button}
            disabled={page >= (list.data?.meta.totalPages ?? 1)}
            onClick={() => {
              setPage(page + 1);
              setSelected([]);
            }}
          >
            Sonraki
          </button>
        </div>
      ) : null}
    </div>
  );
}

function rowAction(
  row: ExternalProduct,
  can: (code: string | string[]) => boolean,
): string | null {
  if (row.importStatus !== "IMPORTED") {
    return can("import.create") ? "Düzelt" : null;
  }
  const mayApprove =
    can("product.update") && can("pricing.create") && can("stock.update");
  return mayApprove &&
    !row.approvedAt &&
    row.importedProduct &&
    !row.importedProduct.active
    ? "Fiyat ver ve onayla"
    : null;
}
