"use client";

import { useId, useState } from "react";
import { uploadResizedImage } from "@/lib/r2-image-upload";

/** Upload through the existing R2 presign flow, or paste an https address. */
export function ImageField({
  label,
  value,
  onChange,
  folder = "homepage",
  help,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  help?: string;
}) {
  const id = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      onChange((await uploadResizedImage({ file, folder })).publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Görsel yüklenemedi");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-1.5 text-sm">
      <label htmlFor={id} className="block font-medium text-slate-700">
        {label}
      </label>
      {value ? (
        <div className="flex items-start gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={value}
            alt=""
            className="h-20 max-w-[70%] rounded border bg-slate-50 object-contain"
          />
          <button
            type="button"
            className="text-xs text-red-700 underline"
            onClick={() => onChange("")}
          >
            Kaldır
          </button>
        </div>
      ) : null}
      <input
        type="file"
        aria-label={`${label}: dosya yükle`}
        accept="image/jpeg,image/png,image/webp"
        disabled={uploading}
        className="block w-full text-xs file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1.5"
        onChange={(event) => {
          void upload(event.target.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      <input
        id={id}
        className="w-full rounded border border-slate-300 px-3 py-2 text-xs"
        placeholder="veya https:// görsel adresi"
        value={value}
        onChange={(event) => onChange(event.target.value.trim())}
      />
      {uploading ? (
        <p role="status" className="text-xs text-slate-500">
          Görsel yükleniyor…
        </p>
      ) : null}
      {help ? <p className="text-xs text-slate-500">{help}</p> : null}
      {error ? (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
