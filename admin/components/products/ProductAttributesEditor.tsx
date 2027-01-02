"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  addField,
  findField,
  hasAttribute,
  inTemplateOrder,
  type AttributeRow,
  type TemplateField,
} from "@/lib/attributes";
import { moveItem } from "@/lib/list";
import { attributeTemplatesService } from "@/services/admin-api.service";

const inputClass = "w-full rounded-md border border-slate-300 px-2 py-1.5";
const smallButton = "rounded border border-slate-300 px-1.5 py-1 text-xs disabled:opacity-40";

export function ProductAttributesEditor({
  categoryId,
  categoryChanged,
  value,
  onChange,
}: {
  categoryId: string;
  /** The category was changed and is not saved yet. */
  categoryChanged: boolean;
  value: AttributeRow[];
  onChange: (next: AttributeRow[]) => void;
}) {
  const [draft, setDraft] = useState({ name: "", value: "", unit: "" });
  const [error, setError] = useState<string | null>(null);
  const [keptFor, setKeptFor] = useState<string | null>(null);
  const templateQuery = useQuery({
    queryKey: ["attribute-template", categoryId],
    queryFn: () => attributeTemplatesService.forCategory(categoryId),
    enabled: Boolean(categoryId),
  });
  const template = templateQuery.data?.template ?? null;
  const fields = template?.fields ?? [];
  const missing = fields.filter((field) => !hasAttribute(value, field));
  const foreign = template
    ? value.filter((row) => !findField(fields, row))
    : [];
  const ordered = inTemplateOrder(value, fields);
  const empty = value.filter((row) => !row.value.trim()).length;

  function updateRow(index: number, patch: Partial<AttributeRow>) {
    onChange(value.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addManual() {
    const name = draft.name.trim();
    if (!name || !draft.value.trim()) {
      setError("Özellik adı ve değer zorunludur.");
      return;
    }
    const row = { name, value: draft.value.trim(), unit: draft.unit.trim() };
    const field = findField(fields, row);
    if (hasAttribute(value, field ?? row)) {
      setError(`“${name}” zaten listede.`);
      return;
    }
    onChange(
      field
        ? addField(value, field, fields).map((item) =>
            item.key === field.key
              ? { ...item, value: row.value, unit: row.unit || item.unit }
              : item,
          )
        : [...value, row],
    );
    setDraft({ name: "", value: "", unit: "" });
    setError(null);
  }

  return (
    <div className="space-y-4">
      {templateQuery.isLoading ? (
        <p role="status" className="text-sm text-slate-500">
          Kategori şablonu yükleniyor…
        </p>
      ) : templateQuery.isError ? (
        <p role="alert" className="text-sm text-red-700">
          Şablon alınamadı: {templateQuery.error.message}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void templateQuery.refetch()}
          >
            Yeniden dene
          </button>
        </p>
      ) : template ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-600">
              Şablon: <strong className="text-slate-900">{template.name}</strong>
              {templateQuery.data?.inheritedFrom
                ? ` (${templateQuery.data.inheritedFrom} üst kategorisinden)`
                : ""}
            </p>
            {missing.length > 1 ? (
              <button
                type="button"
                className="text-xs text-[#1b6b8f] underline"
                onClick={() =>
                  onChange(
                    missing.reduce(
                      (rows, field) => addField(rows, field, fields),
                      value,
                    ),
                  )
                }
              >
                Tümünü ekle ({missing.length})
              </button>
            ) : null}
          </div>
          {missing.length ? (
            <div className="flex flex-wrap gap-1.5">
              {missing.map((field) => (
                <button
                  key={field.key}
                  type="button"
                  className={`rounded-full border px-2.5 py-1 text-xs ${
                    field.required
                      ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                      : "border-[#d9e8ef] bg-[#f0f5f8] text-[#16324f] hover:bg-[#d9e8ef]"
                  }`}
                  onClick={() => onChange(addField(value, field, fields))}
                >
                  + {field.name}
                  {field.required ? " (zorunlu)" : ""}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Şablondaki tüm özellikler listede.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          Bu kategori için etkin şablon yok. Özellikleri aşağıdan elle
          ekleyebilirsiniz.
        </p>
      )}

      {categoryChanged && foreign.length > 0 && keptFor !== categoryId ? (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <p>
            Kategori değişti. Yeni şablonda olmayan {foreign.length} özellik
            korunuyor: {foreign.map((row) => row.name).join(", ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded border border-amber-400 bg-white px-2 py-1 text-xs"
              onClick={() => setKeptFor(categoryId)}
            >
              Hepsini koru
            </button>
            <button
              type="button"
              className="rounded border border-red-200 bg-white px-2 py-1 text-xs text-red-700"
              onClick={() =>
                onChange(value.filter((row) => !foreign.includes(row)))
              }
            >
              Hepsini listeden çıkar
            </button>
          </div>
        </div>
      ) : null}

      {ordered.some((row, index) => row !== value[index]) ? (
        <button
          type="button"
          className="text-xs text-[#1b6b8f] underline"
          onClick={() => onChange(ordered)}
        >
          Şablon sırasına diz
        </button>
      ) : null}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[440px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-[30%] px-2 py-2 font-medium">Özellik</th>
              <th className="px-2 py-2 font-medium">Değer</th>
              <th className="w-20 px-2 py-2 font-medium">Birim</th>
              <th className="w-32 px-2 py-2 text-right font-medium">İşlem</th>
            </tr>
          </thead>
          <tbody>
            {value.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                  Henüz teknik özellik eklenmedi.
                </td>
              </tr>
            ) : (
              value.map((row, index) => {
                const field = findField(fields, row);
                const label = row.name || `${index + 1}. özellik`;
                return (
                  <tr key={index} className="border-t border-slate-100">
                    <td className="px-2 py-1.5">
                      {field ? (
                        <span className="font-medium text-slate-800">
                          {field.name}
                          {field.required ? (
                            <span className="text-red-700" title="Zorunlu">
                              {" "}
                              *
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <>
                          <input
                            className={inputClass}
                            value={row.name}
                            maxLength={120}
                            onChange={(e) =>
                              // Another name is another attribute.
                              updateRow(index, {
                                name: e.target.value,
                                key: undefined,
                              })
                            }
                            aria-label={`Özellik adı ${index + 1}`}
                          />
                          {template ? (
                            <span className="text-xs text-amber-800">
                              Şablonda yok
                            </span>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <ValueInput
                        field={field}
                        label={`${label} değeri`}
                        value={row.value}
                        onChange={(next) => updateRow(index, { value: next })}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      {field?.type === "BOOLEAN" ? null : (
                        <input
                          className={inputClass}
                          value={row.unit}
                          maxLength={30}
                          onChange={(e) =>
                            updateRow(index, { unit: e.target.value })
                          }
                          aria-label={`${label} birimi`}
                        />
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          className={smallButton}
                          disabled={index === 0}
                          onClick={() =>
                            onChange(moveItem(value, index, index - 1))
                          }
                          aria-label={`${label}: yukarı taşı`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={smallButton}
                          disabled={index === value.length - 1}
                          onClick={() =>
                            onChange(moveItem(value, index, index + 1))
                          }
                          aria-label={`${label}: aşağı taşı`}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className={`${smallButton} text-red-700`}
                          onClick={() =>
                            onChange(value.filter((_, i) => i !== index))
                          }
                          aria-label={`${label}: sil`}
                        >
                          Sil
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {empty > 0 ? (
        <p className="text-xs text-amber-800">
          Değeri boş {empty} özellik kaydedilmez.
        </p>
      ) : null}

      <form
        className="grid gap-2 sm:grid-cols-[1fr_1fr_6rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          addManual();
        }}
      >
        <input
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          placeholder="Başka özellik adı"
          aria-label="Yeni özellik adı"
          maxLength={120}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
        <input
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          placeholder="Değer"
          aria-label="Yeni özellik değeri"
          maxLength={255}
          value={draft.value}
          onChange={(e) => setDraft({ ...draft, value: e.target.value })}
        />
        <input
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          placeholder="Birim"
          aria-label="Yeni özellik birimi"
          maxLength={30}
          value={draft.unit}
          onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
        />
        <button
          type="submit"
          className="rounded-md border border-[#1b6b8f] px-3 py-2 text-sm text-[#16324f]"
        >
          Elle ekle
        </button>
      </form>
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ValueInput({
  field,
  label,
  value,
  onChange,
}: {
  field: TemplateField | undefined;
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  if (field?.type === "BOOLEAN" && ["", "Evet", "Hayır"].includes(value)) {
    return (
      <label className="inline-flex items-center gap-2 py-1.5">
        <input
          type="checkbox"
          className="h-4 w-4"
          aria-label={label}
          checked={value === "Evet"}
          ref={(box) => {
            if (box) box.indeterminate = value === "";
          }}
          onChange={() => onChange(value === "Evet" ? "Hayır" : "Evet")}
        />
        <span className={value ? "" : "text-slate-500"}>
          {value || "Seçilmedi"}
        </span>
      </label>
    );
  }
  if (field?.type === "SELECT") {
    return (
      <select
        className={inputClass}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Seçin</option>
        {value && !field.options.includes(value) ? (
          <option value={value}>{value} (seçeneklerde yok)</option>
        ) : null}
        {field.options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    );
  }
  if (field?.type === "MULTI_SELECT") {
    const chosen = value.split(",").flatMap((part) => part.trim() || []);
    const all = [
      ...field.options,
      ...chosen.filter((option) => !field.options.includes(option)),
    ];
    return (
      <div role="group" aria-label={label} className="flex flex-wrap gap-x-3 gap-y-1">
        {all.map((option) => (
          <label key={option} className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={chosen.includes(option)}
              onChange={(e) =>
                onChange(
                  all
                    .filter((other) =>
                      other === option
                        ? e.target.checked
                        : chosen.includes(other),
                    )
                    .join(", "),
                )
              }
            />
            {option}
          </label>
        ))}
      </div>
    );
  }
  const notNumber =
    field?.type === "NUMBER" &&
    value !== "" &&
    !/^-?\d+([.,]\d+)?$/.test(value.trim());
  return (
    <>
      <input
        // type="number" would hide an older value such as "210 cm".
        inputMode={field?.type === "NUMBER" ? "decimal" : undefined}
        className={`${inputClass} ${notNumber ? "border-red-400" : ""}`}
        aria-label={label}
        aria-invalid={notNumber || undefined}
        maxLength={255}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {notNumber ? (
        <span className="text-xs text-red-700">Yalnız sayı yazın</span>
      ) : null}
    </>
  );
}
