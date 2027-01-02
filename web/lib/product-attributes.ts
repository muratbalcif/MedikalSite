type Attribute = { name: string; value: string; unit?: string | null };

/** "210 cm" */
export function attributeText({ value, unit }: Attribute): string {
  return unit ? `${value} ${unit}` : value;
}

export function filledAttributes<T extends Attribute>(attributes: T[]): T[] {
  return attributes.filter((attribute) => attribute.value.trim());
}

/** JSON for a <script> tag: text from the database cannot close the tag. */
export function scriptJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
