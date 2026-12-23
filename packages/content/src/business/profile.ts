import { z } from 'zod';
import { emailSchema, line, paragraph, requiredLine, requiredParagraph } from './fields';

/** `number` holds letters and digits only, so two ways to write one account number are the same. */
export type BankAccount = { bank: string; number: string; holder: string };

/** What proposals, invoices and reports say about colonyhub itself. */
export type BusinessProfile = {
  legalName: string;
  address: string;
  email: string;
  phone: string;
  taxId: string | null;
  /** Empty until someone enters one. An invoice cannot be issued without. */
  bankAccounts: BankAccount[];
  /** Printed at the end of a document in that language. May be empty. */
  documentFooter: { id: string; en: string };
  /** 0 is a profile that was never saved. */
  revision: number;
};
export type BusinessProfileInput = Omit<BusinessProfile, 'revision'>;

/** The form in which an account number is stored and compared. */
export function plainAccountNumber(typed: string): string {
  return typed.replace(/[\s.-]+/g, '').toUpperCase();
}

/** Some countries put letters in it, but a number always has digits. */
const ACCOUNT_NUMBER = /^(?=(?:.*\d){5})[0-9A-Z]{5,34}$/;

const bankAccountSchema = z
  .object({
    bank: requiredLine(100),
    number: z
      .string()
      .transform(plainAccountNumber)
      .pipe(z.string().regex(ACCOUNT_NUMBER, 'The account number is not valid. Enter at least 5 digits.')),
    holder: requiredLine(160),
  })
  .strict();

const isPhone = (text: string) => {
  const digits = text.replace(/\D/g, '').length;
  return /^\+?[\d\s().-]+$/.test(text) && digits >= 5 && digits <= 15;
};

/** Always the whole profile. A missing field is refused, so nothing is kept or cleared unseen. */
export const businessProfileInputSchema = z
  .object({
    legalName: requiredLine(160),
    address: requiredParagraph(500),
    email: z.string().pipe(emailSchema),
    /** Printed as it was typed. */
    phone: line(40).refine(isPhone, 'The phone number is not valid.'),
    taxId: z
      .string()
      .nullable()
      .transform((text) => text?.trim() || null)
      .pipe(line(40).nullable())
      .transform((text) => text || null),
    bankAccounts: z
      .array(bankAccountSchema)
      .max(10, 'At most 10 bank accounts.')
      .superRefine((accounts, context) => {
        const seen = new Set<string>();
        accounts.forEach(({ bank, number }, index) => {
          const key = `${bank.toLowerCase()} ${number}`;
          if (seen.has(key)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, 'number'],
              message: 'This account is already listed above.',
            });
          }
          seen.add(key);
        });
      }),
    documentFooter: z.object({ id: paragraph(500), en: paragraph(500) }).strict(),
  })
  .strict() satisfies z.ZodType<BusinessProfileInput, z.ZodTypeDef, unknown>;
