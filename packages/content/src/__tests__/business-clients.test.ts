import { describe, expect, it } from 'vitest';
import { formatWhatsappDisplay } from '../public-site-settings';
import {
  LEAD_STAGES,
  accessRecordInputSchema,
  canMoveLead,
  clientInputSchema,
  contactInputSchema,
  followUpState,
  leadActivitySchema,
  leadPatchSchema,
  parseContact,
  quickLeadSchema,
  renewalInputSchema,
  type LeadStage,
  type z,
} from '../business';

const CLIENT_ID = '7f1d3a52-0c1b-4c53-9a35-2f3f5e0f8a11';

const quickLead = {
  clientName: 'PT Contoh Satu',
  contact: '0812-3456-7890',
  source: 'instagram',
  units: ['web-development'],
  need: 'Website perusahaan',
  nextActionOn: '2027-01-08',
};
const client = { name: 'PT Contoh Satu', kind: 'perusahaan', firstSource: 'referensi' };
const contact = { name: 'Budi Contoh' };
const activity = { happenedOn: '2027-01-08', channel: 'whatsapp', summary: 'Mengirim daftar pertanyaan.' };
const renewal = {
  clientId: null,
  kind: 'domain',
  name: 'contoh.co.id',
  expiresOn: '2027-06-01',
  payer: 'klien',
};
const access = {
  clientId: CLIENT_ID,
  serviceName: 'Google Analytics',
  holderName: 'Budi Contoh',
  grantedOn: '2027-01-08',
};

/** The fields a schema complains about; empty when it accepts the value. */
function refused(schema: z.ZodTypeAny, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' ? issue.keys : [issue.path.join('.')],
  );
}

describe('parseContact', () => {
  it('reads one WhatsApp number however it was typed or pasted', () => {
    for (const typed of [
      '0812-3456-7890',
      '081234567890',
      ' 0812 3456 7890 ',
      '0812.3456.7890',
      '(0812) 3456-7890',
      '+62 812-3456-7890',
      '+6281234567890',
      '6281234567890',
      '62 812 3456 7890',
      '+62 (0)812-3456-7890',
      '62 0812 3456 7890',
      '0062 812 3456 7890',
      '\u202a+62\u00a0812\u20113456\u20117890\u202c',
      '812-3456-7890',
      '81234567890',
      '(+62) 812 3456 7890',
      '081.234.567.890',
    ]) {
      expect(parseContact(typed), JSON.stringify(typed)).toEqual({ whatsappDigits: '6281234567890' });
    }
  });

  it('keeps the country code of a number from abroad', () => {
    expect(parseContact('+65 9123 4567')).toEqual({ whatsappDigits: '6591234567' });
    expect(parseContact('0065 9123 4567')).toEqual({ whatsappDigits: '6591234567' });
    expect(parseContact('+81 90-1234-5678')).toEqual({ whatsappDigits: '819012345678' });
    expect(parseContact('(+81) 90-1234-5678')).toEqual({ whatsappDigits: '819012345678' });
  });

  it('reads a stored number back as formatWhatsappDisplay shows it', () => {
    for (const whatsappDigits of ['6281234567890', '6591234567', '819012345678', '442079460958']) {
      expect(parseContact(formatWhatsappDisplay(whatsappDigits))).toEqual({ whatsappDigits });
    }
  });

  it('drops a 0 in brackets, which is only dialled inside that country', () => {
    expect(parseContact('+44 (0)20 7946 0958')).toEqual({ whatsappDigits: '442079460958' });
    expect(parseContact('0044 (0) 20 7946 0958')).toEqual({ whatsappDigits: '442079460958' });
  });

  it('does not take a foreign number without its +, because the country would be a guess', () => {
    expect(parseContact('9123 4567')).toBeNull();
    expect(parseContact('6591234567')).toBeNull();
  });

  it('does not take a date, a price or an IP address for a number', () => {
    for (const typed of [
      '2027-01-08',
      '20270108',
      '08-01-2027',
      '08.01.2027',
      '08 01 2027',
      '25.000.000',
      '62.000.000',
      '850.000.000',
      '1.000.000.000',
      '192.168.1.1',
      '192.168.100.200',
      '62.210.150.100',
      '81.100.100.100',
    ]) {
      expect(parseContact(typed), typed).toBeNull();
    }
  });

  it('reads an email address in lower case', () => {
    expect(parseContact('Nama@Contoh.co.id ')).toEqual({ email: 'nama@contoh.co.id' });
  });

  it('gives null for anything else', () => {
    for (const typed of [
      '',
      '   ',
      '---',
      'instagram @contoh',
      '@contoh',
      'nama@contoh',
      'a@contoh.test b@contoh.test',
      '0812',
      '08123',
      '+62 (0)81234',
      '0812345678901234',
      '+1234567890123456',
      '0812-3456-7890 ext 12',
      '0812-3456-7890 / 0813-3456-7890',
      `${'a'.repeat(250)}@contoh.test`,
    ]) {
      expect(parseContact(typed), JSON.stringify(typed)).toBeNull();
    }
  });
});

describe('canMoveLead', () => {
  const open: LeadStage[] = ['baru', 'dihubungi', 'konsultasi', 'proposal'];

  it('moves freely between open stages and closes from any of them', () => {
    for (const from of open) {
      for (const to of LEAD_STAGES) expect(canMoveLead(from, to), `${from} > ${to}`).toBe(from !== to);
    }
  });

  it('reopens a closed lead only to dihubungi', () => {
    for (const from of ['menang', 'kalah'] as const) {
      for (const to of LEAD_STAGES) expect(canMoveLead(from, to), `${from} > ${to}`).toBe(to === 'dihubungi');
    }
  });
});

describe('followUpState', () => {
  it('compares the follow-up date with today', () => {
    expect(followUpState('2026-12-31', '2027-01-01')).toBe('terlambat');
    expect(followUpState('2027-01-01', '2027-01-01')).toBe('hari_ini');
    expect(followUpState('2027-01-02', '2027-01-01')).toBe('mendatang');
    expect(followUpState(null, '2027-01-01')).toBe('tanpa_tanggal');
  });
});

describe('input schemas', () => {
  it('refuse a field they do not know, so a password can never be sent along', () => {
    const cases: [string, z.ZodTypeAny, Record<string, unknown>][] = [
      ['quick lead', quickLeadSchema, quickLead],
      ['client', clientInputSchema, client],
      ['contact', contactInputSchema, contact],
      ['lead patch', leadPatchSchema, { title: 'Website' }],
      ['activity', leadActivitySchema, activity],
      ['renewal', renewalInputSchema, renewal],
      ['access record', accessRecordInputSchema, access],
    ];
    for (const [name, schema, valid] of cases) {
      expect(refused(schema, valid), name).toEqual([]);
      expect(refused(schema, { ...valid, password: 'rahasia' }), name).toEqual(['password']);
    }
  });

  it('refuse characters Postgres cannot store', () => {
    expect(refused(clientInputSchema, { ...client, name: 'PT\u0000Contoh' })).toEqual(['name']);
    expect(refused(clientInputSchema, { ...client, notes: 'a\u0000b' })).toEqual(['notes']);
  });

  it('tidy text: one line stays one line, notes keep their lines', () => {
    expect(clientInputSchema.parse({ ...client, name: '  PT  Contoh\nSatu ', notes: ' satu\r\ndua ' })).toMatchObject({
      name: 'PT Contoh Satu',
      notes: 'satu\ndua',
    });
  });
});

describe('quickLeadSchema', () => {
  it('needs a name, a readable contact, a known source, a need and a date', () => {
    expect(
      refused(quickLeadSchema, {
        ...quickLead,
        clientName: ' ',
        contact: 'instagram @contoh',
        source: 'whatsapp',
        need: '',
        nextActionOn: '2027-02-30',
      }),
    ).toEqual(['clientName', 'contact', 'source', 'need', 'nextActionOn']);
  });

  it('refuses unknown or repeated units, but a lead may not know its unit yet', () => {
    expect(refused(quickLeadSchema, { ...quickLead, units: ['seo'] })).toEqual(['units.0']);
    expect(refused(quickLeadSchema, { ...quickLead, units: ['social', 'social'] })).toEqual(['units']);
    expect(refused(quickLeadSchema, { ...quickLead, units: [] })).toEqual([]);
  });

  it('limits the length of the contact', () => {
    expect(refused(quickLeadSchema, { ...quickLead, contact: `0812${' '.repeat(300)}34567890` })).toEqual(['contact']);
  });

  it('accepts an existing client by id only', () => {
    expect(refused(quickLeadSchema, { ...quickLead, clientId: CLIENT_ID })).toEqual([]);
    expect(refused(quickLeadSchema, { ...quickLead, clientId: '1' })).toEqual(['clientId']);
  });
});

describe('leadPatchSchema', () => {
  it('needs a reason to lose a lead', () => {
    expect(refused(leadPatchSchema, { stage: 'kalah' })).toEqual(['lostReason']);
    expect(refused(leadPatchSchema, { stage: 'kalah', lostReason: '  ' })).toEqual(['lostReason']);
    expect(refused(leadPatchSchema, { stage: 'kalah', lostReason: 'Anggaran ditunda' })).toEqual([]);
    expect(refused(leadPatchSchema, { stage: 'menang' })).toEqual([]);
  });

  it('keeps apart what is missing and what is cleared', () => {
    const cleared = { nextAction: null, nextActionOn: null, ownerId: null };
    expect(leadPatchSchema.parse(cleared)).toEqual(cleared);
    expect(leadPatchSchema.parse({ nextAction: '', nextActionOn: '', ownerId: '' })).toEqual(cleared);
    expect(clientInputSchema.parse({ ...client, ownerId: '' })).toEqual({ ...client, ownerId: null });
    expect(refused(leadPatchSchema, { nextActionOn: '2027-02-30', ownerId: '1' })).toEqual(['nextActionOn', 'ownerId']);
  });

  it('refuses an unknown stage and a patch that changes nothing', () => {
    expect(refused(leadPatchSchema, { stage: 'selesai' })).toEqual(['stage']);
    expect(refused(leadPatchSchema, {})).toEqual(['']);
  });
});

describe('clientInputSchema and contactInputSchema', () => {
  it('store the number and address of a contact in the form duplicates are searched by', () => {
    expect(
      contactInputSchema.parse({ ...contact, email: ' Budi@Contoh.test', whatsappDigits: '0812 3456 7890' }),
    ).toEqual({ ...contact, email: 'budi@contoh.test', whatsappDigits: '6281234567890' });
    expect(contactInputSchema.parse({ ...contact, whatsappDigits: '812-3456-7890' }).whatsappDigits).toBe('6281234567890');
    expect(refused(contactInputSchema, { ...contact, whatsappDigits: '2027-01-08' })).toEqual(['whatsappDigits']);
    expect(contactInputSchema.parse({ ...contact, email: '', whatsappDigits: null })).toEqual({
      ...contact,
      email: null,
      whatsappDigits: null,
    });
    expect(refused(contactInputSchema, { ...contact, email: '0812 3456 7890', whatsappDigits: 'a@contoh.test' })).toEqual([
      'email',
      'whatsappDigits',
    ]);
  });

  it('add no defaults, so saving again never resets a field that was not sent', () => {
    expect(clientInputSchema.parse(client)).toEqual(client);
    expect(contactInputSchema.parse(contact)).toEqual(contact);
    expect(renewalInputSchema.parse(renewal)).toEqual(renewal);
  });

  it('accept a plain https website only', () => {
    expect(refused(clientInputSchema, { ...client, website: 'https://contoh.test' })).toEqual([]);
    expect(refused(clientInputSchema, { ...client, website: 'javascript:alert(1)' })).toEqual(['website']);
    expect(clientInputSchema.parse({ ...client, website: '' })).toEqual({ ...client, website: null });
  });
});

describe('renewalInputSchema', () => {
  it('needs to hear who the renewal belongs to; null means colonyhub', () => {
    const { clientId: _clientId, ...withoutClient } = renewal;
    expect(refused(renewalInputSchema, withoutClient)).toEqual(['clientId']);
  });

  it('refuses reminder days that cannot work and amounts that are not whole Rupiah', () => {
    expect(refused(renewalInputSchema, { ...renewal, remindDays: [30, 14, 7], cost: 250_000 })).toEqual([]);
    expect(refused(renewalInputSchema, { ...renewal, remindDays: [0, 366, 365, 1] })).toEqual([
      'remindDays.0',
      'remindDays.1',
    ]);
    expect(refused(renewalInputSchema, { ...renewal, remindDays: [7, 7] })).toEqual(['remindDays']);
    expect(refused(renewalInputSchema, { ...renewal, remindDays: [] })).toEqual(['remindDays']);
    expect(refused(renewalInputSchema, { ...renewal, cost: 1.5 })).toEqual(['cost']);
  });
});
