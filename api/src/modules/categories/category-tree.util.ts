import { Prisma } from '@prisma/client';

/**
 * Matches a category by slug or any product category nested under it.
 * shortcut: three levels deep, switch to a recursive query if the tree grows deeper.
 */
export function categoryTreeWhere(slug: string): Prisma.CategoryWhereInput {
  return {
    active: true,
    OR: [
      { slug },
      { parent: { slug, active: true } },
      { parent: { active: true, parent: { slug, active: true } } },
    ],
  };
}
