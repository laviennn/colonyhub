/** Null when it is not a number as it is stored: only digits, with the country code. */
export function whatsappHref(digits: string | null): string | null {
  return digits && /^\d{8,15}$/.test(digits) ? `https://wa.me/${digits}` : null;
}

/** Opens WhatsApp with a text to send. Without a usable number it asks there whom to send it to. */
export const whatsappTextHref = (digits: string | null, text: string): string =>
  `${whatsappHref(digits) ?? 'https://wa.me/'}?text=${encodeURIComponent(text)}`;

/** Encoded, so an address can never add a subject, a text or more receivers to the message. */
export function mailtoHref(email: string | null): string | null {
  const match = /^([^\s@]+)@([^\s@]+)$/.exec(email ?? '');
  return match ? `mailto:${encodeURIComponent(match[1]!)}@${encodeURIComponent(match[2]!)}` : null;
}
