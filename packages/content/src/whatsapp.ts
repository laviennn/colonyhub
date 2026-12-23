/*
 * On its own, because the business screens need these two in the browser and public-site-settings
 * brings the copy of the whole public site along.
 */

export function normalizeWhatsappNumber(input: string): string {
  const raw = input.trim();
  if (!/^[+\d\s().-]+$/.test(raw)) {
    throw new Error('Use digits only, with an optional leading +, spaces, dashes or brackets. Extensions are not allowed.');
  }
  let digits = raw.replace(/\D/g, '');
  // Local Indonesian format (0812…) becomes international (62812…): colonyhub serves Indonesia first.
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  if (digits.length < 8 || digits.length > 15) {
    throw new Error('A WhatsApp number has 8 to 15 digits including the country code.');
  }
  return digits;
}

export function formatWhatsappDisplay(digits: string): string {
  if (digits.startsWith('62')) {
    const rest = digits.slice(2);
    const parts = [rest.slice(0, 3), rest.slice(3, 7), rest.slice(7)].filter(Boolean);
    return `+62 ${parts.join('-')}`;
  }
  return `+${digits}`;
}
