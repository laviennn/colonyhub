/**
 * A record as a component gets it. A page hands over `Date` objects and the API the same moments as
 * text, so timestamps are left out of the type. Business dates are text in both.
 */
export type WithoutTimestamps<T> = T extends (infer Item)[]
  ? WithoutTimestamps<Item>[]
  : T extends object
    ? { [K in keyof T as Extract<T[K], Date> extends never ? K : never]: WithoutTimestamps<T[K]> }
    : T;
