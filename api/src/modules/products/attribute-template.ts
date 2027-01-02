import { AttributeType } from '@prisma/client';
import { slugifyTr } from '../../common/utils/slug.util';

/** Stored as words, so every client shows them without knowing the type. */
export const YES = 'Evet';
export const NO = 'Hayır';

export type TemplateField = {
  key: string;
  name: string;
  type: AttributeType;
  unit: string | null;
  options: string[];
  required: boolean;
  sortOrder: number;
};

export type AttributeRow = {
  key: string;
  name: string;
  value: string;
  unit: string | null;
};

/** "Tek kullanımlık" -> "tek_kullanimlik" */
export function attributeKey(name: string): string {
  return slugifyTr(name).replace(/-/g, '_');
}

/** Why a value does not fit its field, or null. */
export function valueError(field: TemplateField, value: string): string | null {
  const wrong = (reason: string) => `${field.name}: ${reason}`;
  switch (field.type) {
    case 'NUMBER':
      return /^-?\d+([.,]\d+)?$/.test(value)
        ? null
        : wrong(`"${value}" sayı değil`);
    case 'BOOLEAN':
      return value === YES || value === NO
        ? null
        : wrong(`değer ${YES} veya ${NO} olmalı`);
    case 'SELECT':
    case 'MULTI_SELECT': {
      const chosen =
        field.type === 'SELECT'
          ? [value]
          : value.split(',').map((part) => part.trim());
      const unknown = chosen.filter((part) => !field.options.includes(part));
      return unknown.length
        ? wrong(
            `"${unknown.join(', ')}" seçeneklerde yok (${field.options.join(', ')})`,
          )
        : null;
    }
    default:
      return null;
  }
}

/** Spelling of spreadsheets: "steril" -> "Steril", "evet" -> "Evet". */
export function canonicalValue(field: TemplateField, value: string): string {
  const known = field.type === 'BOOLEAN' ? [YES, NO] : field.options;
  const spell = (part: string) =>
    known.find((option) => slugifyTr(option) === slugifyTr(part)) ?? part;
  if (field.type === 'MULTI_SELECT') {
    return value
      .split(',')
      .map((part) => spell(part.trim()))
      .join(', ');
  }
  return field.type === 'SELECT' || field.type === 'BOOLEAN'
    ? spell(value)
    : value;
}

/** Puts a new row where the template has it; unknown rows go to the end. */
export function insertInOrder<T extends { key: string }>(
  rows: T[],
  row: T,
  fields: { key: string }[],
): T[] {
  const order = new Map(fields.map((field, index) => [field.key, index]));
  const own = order.get(row.key);
  const next =
    own === undefined
      ? -1
      : rows.findIndex((other) => (order.get(other.key) ?? Infinity) > own);
  return next < 0
    ? [...rows, row]
    : [...rows.slice(0, next), row, ...rows.slice(next)];
}
