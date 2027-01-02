/** A copy without some fields, e.g. the row count of a paged query. */
export function omit<T extends object, K extends keyof T>(
  row: T,
  ...keys: K[]
): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => !keys.includes(key as K)),
  ) as Omit<T, K>;
}
