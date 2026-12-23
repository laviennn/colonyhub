import type { BillWhen, IsoDate, MilestoneInput } from '@colonyhub/content/business';

/*
 * Amounts are for people with `finance:view` only. Everything that leaves the server with one of these
 * fields goes through `moneyView`: the answer of a route, also of one that saves, and the props of a
 * page. A phase that adds an amount adds its field here.
 */

/**
 * The unit of a rate belongs to it: whoever changes it to another one changes what someone is paid. The
 * invoice of a milestone tells that it has an amount.
 */
const MONEY_FIELDS = [
  'amount',
  'defaultRate',
  'rateUnit',
  'invoiceId',
  // Creators: what they ask, what was agreed, and what a campaign may cost and has cost.
  'rates',
  'agreedFee',
  'budget',
  'agreed',
  'paid',
  'remaining',
] as const;
type MoneyField = (typeof MONEY_FIELDS)[number];

const isMoney = (field: string): field is MoneyField => (MONEY_FIELDS as readonly string[]).includes(field);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

/** `T` as a screen gets it: a field with money is there or it is not, and null still means "no amount". */
export type MoneyView<T> = T extends Date
  ? T
  : T extends readonly (infer Item)[]
    ? MoneyView<Item>[]
    : T extends object
      ? { [K in keyof T as K extends MoneyField ? never : K]: MoneyView<T[K]> } & {
          [K in keyof T as K extends MoneyField ? K : never]?: T[K];
        }
      : T;

function withoutMoney(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMoney);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([field, part]) => (isMoney(field) ? [] : [[field, withoutMoney(part)]])),
  );
}

/** Without permission the fields are absent, not null, however deep they are. */
export function moneyView<T>(value: T, canSeeMoney: boolean): MoneyView<T> {
  return (canSeeMoney ? value : withoutMoney(value)) as MoneyView<T>;
}

/**
 * The fields with money that a request wants to write, null included. Refuse it with
 * `finance_required` when there are any and the user has no `finance:view`. What was not sent keeps its
 * stored value.
 */
export function moneyFieldsIn(input: unknown): string[] {
  if (Array.isArray(input)) return [...new Set(input.flatMap(moneyFieldsIn))];
  if (!isRecord(input)) return [];
  const found = Object.entries(input).flatMap(([field, part]) =>
    isMoney(field) && part !== undefined ? [field] : moneyFieldsIn(part),
  );
  return [...new Set(found)];
}

/**
 * `moneyFieldsIn` for a milestone, where two more fields can decide when money is asked for: how it is
 * billed, and its date while it is billed by date. Those count only when they change, because a form
 * sends them back as they were. `stored` is null for a new one. It never looks at the stored amount, so
 * a refusal does not tell whether there is one.
 */
export function milestoneMoneyFields(
  input: Partial<MilestoneInput>,
  stored: { billWhen: BillWhen; dueOn: IsoDate | null } | null,
): string[] {
  const before = stored ?? { billWhen: 'selesai', dueOn: null };
  const { billWhen = before.billWhen, dueOn = before.dueOn } = input;
  const isByDate = billWhen === 'tanggal' || before.billWhen === 'tanggal';
  return [
    ...moneyFieldsIn(input),
    ...(billWhen !== before.billWhen ? ['billWhen'] : []),
    ...(isByDate && dueOn !== before.dueOn ? ['dueOn'] : []),
  ];
}
