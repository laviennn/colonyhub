import { z } from '@colonyhub/content/business';
import { SEARCH_MAX } from '@/lib/search-header';

/**
 * The filters of a list: each is optional, an empty one means no filter, and an unknown one is
 * refused. Every list can be searched, so `q` is always among them.
 */
export function filterSchema<T extends z.ZodRawShape>(filters: T) {
  const optional = Object.fromEntries(
    Object.entries(filters).map(([name, schema]) => [name, z.preprocess((value) => value || undefined, schema.optional())]),
  ) as unknown as { [K in keyof T]: z.ZodOptional<T[K]> };
  return z.object({ ...optional, q: z.string().max(SEARCH_MAX).optional() }).strict();
}
