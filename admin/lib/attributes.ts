export type AttributeType =
  | "TEXT"
  | "NUMBER"
  | "BOOLEAN"
  | "SELECT"
  | "MULTI_SELECT";

export type TemplateField = {
  id: string;
  key: string;
  name: string;
  type: AttributeType;
  unit: string | null;
  options: string[];
  required: boolean;
  active: boolean;
  sortOrder: number;
};

/** `key` is missing on rows typed by hand; the API builds it from the name. */
export type AttributeRow = {
  key?: string;
  name: string;
  value: string;
  unit: string;
};

const norm = (text: string) => text.trim().toLocaleLowerCase("tr");

export function findField(
  fields: TemplateField[],
  row: AttributeRow,
): TemplateField | undefined {
  return fields.find((field) =>
    row.key ? field.key === row.key : norm(field.name) === norm(row.name),
  );
}

export function hasAttribute(
  rows: AttributeRow[],
  other: { key?: string; name: string },
): boolean {
  return rows.some(
    (row) =>
      (row.key !== undefined && row.key === other.key) ||
      norm(row.name) === norm(other.name),
  );
}

/** Adds an empty row for the field where the template has it. */
export function addField(
  rows: AttributeRow[],
  field: TemplateField,
  fields: TemplateField[],
): AttributeRow[] {
  const position = (row: AttributeRow) => {
    const own = findField(fields, row);
    return own ? fields.indexOf(own) : Infinity;
  };
  const row = {
    key: field.key,
    name: field.name,
    value: "",
    unit: field.unit ?? "",
  };
  const next = rows.findIndex((other) => position(other) > fields.indexOf(field));
  return next < 0
    ? [...rows, row]
    : [...rows.slice(0, next), row, ...rows.slice(next)];
}

/** Template fields first and in their order, other rows after them. */
export function inTemplateOrder(
  rows: AttributeRow[],
  fields: TemplateField[],
): AttributeRow[] {
  const known = fields.flatMap(
    (field) => rows.find((row) => findField([field], row)) ?? [],
  );
  return [...known, ...rows.filter((row) => !known.includes(row))];
}

/** Rows without a value are not stored. */
export function attributesToPayload(rows: AttributeRow[]) {
  return rows
    .map((row) => ({
      key: row.key,
      name: row.name.trim(),
      value: row.value.trim(),
      unit: row.unit.trim() || null,
    }))
    .filter((row) => row.name && row.value)
    .map((row, sortOrder) => ({ ...row, sortOrder }));
}
