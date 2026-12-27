/** Returns a copy with the item at `from` moved to `to`. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item === undefined) return items;
  next.splice(to, 0, item);
  return next;
}

/**
 * Reorders only the visible ids and keeps every other id in its slot, so a page
 * that lists some section types cannot shuffle the rest of the homepage.
 */
export function reorderVisible(
  all: string[],
  visible: string[],
  from: number,
  to: number,
): string[] {
  const queue = moveItem(visible, from, to);
  const shown = new Set(visible);
  let next = 0;
  return all.map((id) => (shown.has(id) ? queue[next++]! : id));
}

/** Walks a paginated endpoint; the API caps a page at 100 rows. */
export async function fetchAllPages<T>(
  fetchPage: (
    page: number,
    limit: number,
  ) => Promise<{ items: T[]; meta: { totalPages: number } }>,
): Promise<T[]> {
  const first = await fetchPage(1, 100);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.meta.totalPages - 1) }, (_, i) =>
      fetchPage(i + 2, 100),
    ),
  );
  return [first, ...rest].flatMap((page) => page.items);
}
