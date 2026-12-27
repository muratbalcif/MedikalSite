"use client";

import { useId } from "react";
import { RichHtmlEditor } from "@/components/catalog/rich-html-editor";
import { EntityPicker } from "@/components/storefront/entity-picker";
import { ImageField } from "@/components/storefront/image-field";
import { ICON_OPTIONS, type Field } from "@/lib/homepage-sections";
import { moveItem } from "@/lib/list";
import type { SectionConfig } from "@/services/homepage.service";

export const inputClass =
  "w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm";

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

/** Label + input for the simple kinds. */
export function TextField({
  label,
  value,
  onChange,
  help,
  multiline,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  multiline?: boolean;
  type?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  required?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const props = {
    id,
    className: inputClass,
    value,
    "aria-describedby": help ? `${id}-help` : undefined,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => onChange(event.target.value),
    ...input,
  };
  return (
    <div className="space-y-1 text-sm">
      <label htmlFor={id} className="block font-medium text-slate-700">
        {label}
      </label>
      {multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
      {help ? (
        <p id={`${id}-help`} className="text-xs text-slate-500">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  help,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
  help?: string;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="block font-medium text-slate-700">{label}</span>
      <select
        className={inputClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
      {help ? <span className="text-xs text-slate-500">{help}</span> : null}
    </label>
  );
}

function ItemsField({
  field,
  value,
  onChange,
}: {
  field: Extract<Field, { kind: "items" }>;
  value: SectionConfig[];
  onChange: (items: SectionConfig[]) => void;
}) {
  const small = "rounded border px-2 py-0.5 text-xs disabled:opacity-30";
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium text-slate-700">
        {field.label}
      </legend>
      {value.map((item, index) => {
        const name = `${index + 1}. ${field.itemLabel}`;
        return (
          <details
            key={index}
            className="rounded border border-slate-200 bg-slate-50"
            open={value.length === 1 || undefined}
          >
            <summary className="cursor-pointer px-3 py-2 text-sm">
              {name}
              {item.title ? `: ${String(item.title)}` : ""}
            </summary>
            <div className="space-y-3 border-t p-3">
              <div className="flex gap-1">
                <button
                  type="button"
                  className={small}
                  disabled={index === 0}
                  aria-label={`${name}: yukarı taşı`}
                  onClick={() => onChange(moveItem(value, index, index - 1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className={small}
                  disabled={index === value.length - 1}
                  aria-label={`${name}: aşağı taşı`}
                  onClick={() => onChange(moveItem(value, index, index + 1))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className={`${small} text-red-700`}
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                >
                  Sil
                </button>
              </div>
              <SectionFields
                fields={field.fields}
                values={item}
                onChange={(next) =>
                  onChange(value.map((old, i) => (i === index ? next : old)))
                }
              />
            </div>
          </details>
        );
      })}
      <button
        type="button"
        className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-40"
        disabled={value.length >= field.max}
        onClick={() => onChange([...value, field.empty])}
      >
        + {field.itemLabel} ekle
      </button>
    </fieldset>
  );
}

/** Renders registry fields; each kind maps to exactly one input. */
export function SectionFields({
  fields,
  values,
  onChange,
}: {
  fields: Field[];
  values: SectionConfig;
  onChange: (values: SectionConfig) => void;
}) {
  return fields
    .filter((field) => field.when?.(values) ?? true)
    .map((field) => {
      const set = (value: unknown) =>
        onChange({ ...values, [field.key]: value });
      const { key, label, help } = field;
      const value = values[key];
      const string = typeof value === "string" ? value : "";
      switch (field.kind) {
        case "toggle":
          return (
            <Toggle
              key={key}
              label={label}
              checked={Boolean(value)}
              onChange={set}
            />
          );
        case "number":
          return (
            <TextField
              key={key}
              label={label}
              help={help}
              type="number"
              min={field.min}
              max={field.max}
              value={value === undefined ? "" : String(value)}
              // An empty box is sent as null so the API names the field in its error.
              onChange={(next) => set(next === "" ? null : Number(next))}
            />
          );
        case "select":
        case "icon":
          return (
            <SelectField
              key={key}
              label={label}
              help={help}
              value={string}
              options={"options" in field ? field.options : ICON_OPTIONS}
              onChange={set}
            />
          );
        case "image":
          return (
            <ImageField
              key={key}
              label={label}
              help={help}
              value={string}
              onChange={set}
            />
          );
        case "html":
          return (
            <RichHtmlEditor
              key={key}
              label={label}
              value={string}
              onChange={set}
            />
          );
        case "entity":
          return (
            <EntityPicker
              key={key}
              single
              kind={field.entity}
              label={label}
              help={help}
              value={string ? [string] : []}
              onChange={(ids) => set(ids[0] ?? null)}
            />
          );
        case "entities":
          return (
            <EntityPicker
              key={key}
              kind={field.entity}
              label={label}
              help={help}
              value={Array.isArray(value) ? (value as string[]) : []}
              onChange={set}
            />
          );
        case "items":
          return (
            <ItemsField
              key={key}
              field={field}
              value={Array.isArray(value) ? (value as SectionConfig[]) : []}
              onChange={set}
            />
          );
        default:
          return (
            <TextField
              key={key}
              label={label}
              help={
                help ??
                (field.kind === "link"
                  ? "Site içi için /products gibi, dış adres için https:// ile yazın."
                  : undefined)
              }
              multiline={field.kind === "textarea"}
              value={string}
              onChange={set}
            />
          );
      }
    });
}
