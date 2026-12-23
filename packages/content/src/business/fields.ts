import { z } from 'zod';
import { UNIT_SLUGS } from './common';

/* The fields the business schemas are made of. */

export const emailSchema = z.string().trim().toLowerCase().max(254).email();

/** Control characters, and halves of an emoji, which Postgres refuses inside jsonb. */
const UNSTORABLE = /[\u0000-\u0009\u000b-\u001f\u007f]|\p{Surrogate}/u;

function storable(max: number) {
  return z
    .string()
    .max(max, `Paling panjang ${max.toLocaleString('id-ID')} karakter.`)
    .refine((text) => !UNSTORABLE.test(text), 'Teks memuat karakter yang tidak bisa disimpan.');
}

/** One line of text: line breaks and repeated spaces become one space. */
export function line(max: number) {
  return z
    .string()
    .transform((text) => text.replace(/\s+/g, ' ').trim())
    .pipe(storable(max));
}

export function paragraph(max: number) {
  return z
    .string()
    .transform((text) => text.replace(/\r\n?/g, '\n').replaceAll('\t', ' ').trim())
    .pipe(storable(max));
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
