import { z } from 'zod';
import { UNIT_SLUGS } from './common';

/* The fields the business schemas are made of. */

export const emailSchema = z.string().trim().toLowerCase().max(254).email();

/** Control characters, and halves of an emoji, which Postgres refuses inside jsonb. */
const UNSTORABLE = /[\u0000-\u0009\u000b-\u001f\u007f]|\p{Surrogate}/u;

/**
 * What nobody sees: control characters, signs that turn the direction of the text around, and
 * characters without a width. With them two different names can look the same.
 */
const UNSEEN =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|\p{Surrogate}/u;

function textWithout(refused: RegExp, max: number) {
  return z
    .string()
    .max(max, `Paling panjang ${max.toLocaleString('id-ID')} karakter.`)
    .refine((text) => !refused.test(text), 'Teks memuat karakter yang tidak terlihat atau rusak. Ketik ulang teksnya.');
}

/** A name or another line of text: line breaks and repeated spaces become one space. */
export function line(max: number) {
  return z
    .string()
    .transform((text) => text.replace(/\s+/g, ' ').trim())
    .pipe(textWithout(UNSEEN, max));
}

export function paragraph(max: number) {
  return z
    .string()
    .transform((text) => text.replace(/\r\n?/g, '\n').replaceAll('\t', ' ').trim())
    .pipe(textWithout(UNSTORABLE, max));
}

const REQUIRED = 'Wajib diisi.';
export const requiredLine = (max: number) => line(max).refine((text) => text !== '', REQUIRED);
export const requiredParagraph = (max: number) => paragraph(max).refine((text) => text !== '', REQUIRED);

/** An emptied field arrives as '' and is stored as null. Left out means: keep what is stored. */
export function clearable<T extends z.ZodType<string, z.ZodTypeDef, string>>(schema: T) {
  return z
    .string()
    .nullable()
    .transform((text) => text?.trim() || null)
    .pipe(schema.nullable())
    .optional();
}

export const unitsSchema = z
  .array(z.enum(UNIT_SLUGS))
  .refine((units) => new Set(units).size === units.length, 'Unit tidak boleh berulang.');
