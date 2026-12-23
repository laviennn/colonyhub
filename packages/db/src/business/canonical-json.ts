import { hashToken } from '../auth';

/**
 * JSON with sorted keys, so the same content always gives the same text, also after Postgres has put
 * the keys of a jsonb column in an order of its own. Like JSON it leaves out undefined fields. It throws
 * on anything JSON would flatten into something else, such as a Map or NaN, because two different
 * values would then look the same.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item ?? null)).join(',')}]`;
  if (typeof value === 'object') {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      const fields = Object.entries(value)
        .filter(([, field]) => field !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, field]) => `${JSON.stringify(key)}:${canonicalJson(field)}`);
      return `{${fields.join(',')}}`;
    }
  }
  throw new TypeError('Only plain JSON values and dates have a canonical form.');
}

/** SHA-256 in hex of the canonical form. */
export function contentHash(value: unknown): string {
  return hashToken(canonicalJson(value));
}
