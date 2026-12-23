import { ATTENTION_STATE_LABELS, ATTENTION_STATES, dueText, plural, withoutPrivateText, type IsoDate } from '@colonyhub/content/business';
import type { AttentionItem, DigestContent } from '@colonyhub/db';

/** The admin shows the rest. */
const MAX_ITEMS = 40;

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => ENTITIES[character]!);

/** Email programs know no CSS variables, so these are the brand colours themselves. */
const NAVY = '#0B1230';
const SLATE = '#5A6178';

/** What needs one person today, with one link. No amounts, phone numbers or email addresses of clients. */
export function renderDigest({
  today,
  items,
  adminUrl,
}: {
  today: IsoDate;
  items: AttentionItem[];
  adminUrl: string;
}): DigestContent {
  const shown = items.slice(0, MAX_ITEMS);
  const left = items.length - shown.length;
  const groups = ATTENTION_STATES.map((state) => ({
    label: ATTENTION_STATE_LABELS[state],
    lines: shown
      .filter((item) => item.state === state)
      .map((item) => {
        const what = [item.title, item.clientName].filter((part) => part !== null).join(' · ');
        // On one line, whatever someone typed as a name.
        return `${dueText(item, today)}: ${withoutPrivateText(what)}`.replace(/\s+/g, ' ');
      }),
  })).filter(({ lines }) => lines.length > 0);
  const heading = `${plural(items.length, 'thing')} to handle`;
  const rest = left > 0 ? `And ${left} more in the Command Center.` : null;
  const footer = 'You get this email because you turned on the morning summary. You can turn it off on the Account page.';

  const text = [
    `${heading} today.`,
    ...groups.map(({ label, lines }) => [label, ...lines.map((line) => `- ${line}`)].join('\n')),
    ...(rest ? [rest] : []),
    `Open Command Center: ${adminUrl}`,
    footer,
  ].join('\n\n');

  const html = `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;font-family:Inter,Arial,sans-serif;color:${NAVY};line-height:1.6">
<h1 style="font-size:20px;margin:0 0 16px">${heading} today</h1>
${groups
  .map(
    ({ label, lines }) => `<h2 style="font-size:16px;margin:16px 0 4px">${label}</h2>
<ul style="margin:0;padding-left:20px">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`,
  )
  .join('\n')}
${rest ? `<p>${rest}</p>` : ''}
<p style="margin:24px 0"><a href="${escapeHtml(adminUrl)}" style="color:${NAVY};font-weight:600">Open Command Center</a></p>
<p style="font-size:13px;color:${SLATE}">${footer}</p>
</body></html>`;

  return { subject: `${heading}, ${dayMonth.format(new Date(`${today}T00:00:00Z`))}`, text, html };
}
