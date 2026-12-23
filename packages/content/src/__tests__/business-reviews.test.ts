import { describe, expect, it } from 'vitest';
import { proposalInputSchema, reviewSubmissionSchema, type ProposalDraft } from '../business';

const answer = (more: Record<string, unknown> = {}) => ({
  itemRef: 'utama',
  decision: 'setuju',
  note: null,
  payload: null,
  ...more,
});
const submission = (more: Record<string, unknown> = {}) => ({ name: 'Budi Contoh', decisions: [answer()], ...more });
/** The fields the schema complains about; empty when it accepts the answer. */
const refused = (value: unknown) =>
  reviewSubmissionSchema.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('reviewSubmissionSchema', () => {
  it('cleans up the name and the note and keeps line breaks', () => {
    const decisions = [answer({ decision: 'revisi', note: " Line satu\r\nLine <b>dua</b> " })];
    expect(reviewSubmissionSchema.parse(submission({ name: '  Budi   Contoh ', decisions }))).toEqual({
      name: 'Budi Contoh',
      decisions: [{ itemRef: 'utama', decision: 'revisi', note: "Line satu\nLine <b>dua</b>", payload: null }],
    });
    expect(reviewSubmissionSchema.parse(submission({ decisions: [answer({ note: '  ' })] })).decisions[0]!.note).toBeNull();
  });

  it('gives the same result when it reads its own result', () => {
    const once = reviewSubmissionSchema.parse(submission({ decisions: [answer({ note: ' a\tb\r\n' })] }));
    expect(reviewSubmissionSchema.parse(once)).toEqual(once);
  });

  it('needs a name that can be read', () => {
    for (const name of ['', ' \u200b ', 'Bu\u202edi', 'x'.repeat(121), undefined]) {
      expect(refused(submission({ name })), String(name)).toEqual(['name']);
    }
  });

  it('writes the accents of a name in one way', () => {
    const nameOf = (name: string) => reviewSubmissionSchema.parse(submission({ name })).name;
    for (const name of ['Rene\u0301', 'Ren\u00e9', 'Rene\u200b\u0301']) expect(nameOf(name)).toBe('Ren\u00e9');
    expect(nameOf('e\u0301'.repeat(120))).toBe('\u00e9'.repeat(120));
  });

  it('needs a note for a revision and a rejection, not for an approval', () => {
    for (const decision of ['revisi', 'tolak']) {
      for (const note of [null, ' \n ']) {
        expect(refused(submission({ decisions: [answer({ decision, note })] }))).toEqual(['decisions.0.note']);
      }
    }
    expect(refused(submission())).toEqual([]);
  });

  it('takes 1 to 40 answers, each item once, and nothing it does not know', () => {
    const many = (count: number) => Array.from({ length: count }, (_, n) => answer({ itemRef: `butir-${n}` }));
    expect(refused(submission({ decisions: many(40) }))).toEqual([]);
    expect(refused(submission({ decisions: many(41) }))).toEqual(['decisions']);
    expect(refused(submission({ decisions: [] }))).toEqual(['decisions']);
    expect(refused(submission({ decisions: [answer(), answer()] }))).toEqual(['decisions.1.itemRef']);
    expect(refused(submission({ decisions: [answer({ decision: 'mungkin' })] }))).toEqual(['decisions.0.decision']);
    expect(refused(submission({ decisions: [answer({ itemRef: 'a b' })] }))).toEqual(['decisions.0.itemRef']);
    expect(refused(submission({ decisions: [answer({ extra: 1 })] }))).toEqual(['decisions.0']);
  });
});

describe('proposalInputSchema', () => {
  const clientId = '11111111-1111-4111-8111-11111111111A';
  const heading = { id: '22222222-2222-4222-8222-222222222222', title: 'Strategi', unit: 'strategy' as const };
  const draft: ProposalDraft = {
    title: 'Contoh',
    model: 'seed',
    locale: 'id',
    units: ['strategy'],
    summary: '',
    headings: [heading],
    scope: [{ id: '33333333-3333-4333-8333-333333333333', headingId: heading.id, text: 'Riset' }],
    exclusions: [],
    lines: [],
    milestones: [],
    installments: [],
    monthly: null,
    assumptions: '',
  };
  it('names the client, the lead and the date, also when there are none', () => {
    const input = { clientId, leadId: null, draft, validUntil: null };
    expect(proposalInputSchema.parse(input)).toEqual(input);
    for (const wrong of [{ clientId: 'x' }, { leadId: undefined }, { validUntil: '2027-02-30' }, { number: 'PRO-1' }]) {
      expect(proposalInputSchema.safeParse({ ...input, ...wrong }).success, JSON.stringify(wrong)).toBe(false);
    }
  });
});
