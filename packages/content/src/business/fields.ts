import { z } from 'zod';
import { UNIT_SLUGS } from './common';

/* The fields the business schemas are made of. */

/** The id of a record that someone picked. */
export const idSchema = z.string().uuid('Data yang dipilih tidak valid.');

export const emailSchema = z.string().trim().toLowerCase().max(254).email();

/** Control characters, and halves of an emoji, which Postgres refuses inside jsonb. */
const UNSTORABLE = /[\u0000-\u0009\u000b-\u001f\u007f]|\p{Surrogate}/u;

/**
 * Control characters, and signs that turn the direction of the text around. With the second kind a name
 * can be made to look like another one, so these are refused, not cleaned up.
 */
const DECEPTIVE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u206f]|\p{Surrogate}/u;

/** Characters without a width, such as soft hyphens. They come along with text from websites and chats. */
const WIDTHLESS = /[\u00ad\u061c\u180e\u200b\u200c\u200e\u200f\u2060-\u2065\ufeff]/g;
/** The joiner has no width either, but inside an emoji it makes several signs one, such as a family. */
const JOINER = /(\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)\u200d(?=\p{Extended_Pictographic})|\u200d/gu;

function withoutWidthless(text: string): string {
  return text.replace(WIDTHLESS, '').replace(JOINER, (joiner, emoji?: string) => (emoji ? joiner : ''));
}

function textWithout(refused: RegExp, max: number) {
  return z
    .string()
    .max(max, `Paling panjang ${max.toLocaleString('id-ID')} karakter.`)
    .refine((text) => !refused.test(text), 'Teks memuat karakter yang tidak terlihat atau rusak. Ketik ulang teksnya.');
}

/**
 * A name or another line of text: line breaks and repeated spaces become one space, and what has no
 * width is taken out, so that two names that look the same are the same.
 */
export function line(max: number) {
  return z
    .string()
    .transform((text) => withoutWidthless(text).replace(/\s+/g, ' ').trim())
    .pipe(textWithout(DECEPTIVE, max));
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
    // What was only characters without a width is empty by now.
    .transform((text) => text || null)
    .optional();
}

export const unitsSchema = z
  .array(z.enum(UNIT_SLUGS))
  .refine((units) => new Set(units).size === units.length, 'Unit tidak boleh berulang.');
