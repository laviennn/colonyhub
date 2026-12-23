import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  businessAudit,
  createRole,
  dailyDigests,
  getPostgresDb,
  isDigestEnabled,
  listRoles,
  sendDailyDigests,
  setDigestEnabled,
  users,
  type Mailer,
  type RenderDigest,
} from '../../index';
import { databaseUrl, useClientDatabase } from './client-fixtures';
import { line, useFinanceDatabase } from './finance-fixture-f1';

const TODAY = '2027-01-06';
const at = (time: string) => new Date(`${TODAY}T${time}:00+07:00`);

describe.skipIf(!databaseUrl)('morning digest', () => {
  const { state, addLead, draft } = useFinanceDatabase(useClientDatabase());
  const db = () => getPostgresDb();
  const send = vi.fn<Mailer['send']>();
  const render: RenderDigest = ({ items }) => ({ subject: String(items.length), text: items.map(({ kind }) => kind).join(' '), html: '' });
  const run = (time = '08:00') =>
    sendDailyDigests({ today: TODAY, now: at(time), mailer: { send }, adminUrl: 'https://admin.contoh.test', render });
  const rows = () => db().select().from(dailyDigests);
  const user = (id: string, values: Partial<typeof users.$inferInsert>) => db().update(users).set(values).where(eq(users.id, id));

  beforeEach(async () => {
    send.mockReset();
    send.mockImplementation(async () => ({ id: 'surat-1' }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Makes the built-in roles, which only happens while there are none.
    await listRoles();
    const role = await createRole({ name: 'Klien saja', permissions: { clients: { view: true } } });
    await user(state.actor.userId!, { digestEnabled: true, roleId: role.id });
    // Wants it too, but is disabled.
    await user(state.disabledId, { digestEnabled: true, roleId: role.id });
    await addLead({ nextActionOn: TODAY });
  });

  it('sends one email per person per day, also when runs overlap', async () => {
    const results = await Promise.all([run(), run(), run()]);
    expect(results.reduce((sum, { sent }) => sum + sent, 0)).toBe(1);
    expect(await run('08:20')).toEqual({ sent: 0, empty: 0, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ to: 'satu@contoh.test', idempotencyKey: `digest-${TODAY}-${state.actor.userId}` });
    expect(await rows()).toMatchObject([{ status: 'terkirim', attempts: 1, providerId: 'surat-1', sentAt: at('08:00') }]);
  });

  it('follows the permissions of each reader', async () => {
    const lead = await addLead({ nextActionOn: TODAY, contact: 'lain@contoh.test' });
    await draft(lead.clientId, [line(1_000_000)]);
    const admin = (await listRoles()).find(({ slug }) => slug === 'superadmin')!;
    await user(state.other.userId!, { digestEnabled: true, roleId: admin.id });
    expect(await run()).toEqual({ sent: 2, empty: 0, failed: 0 });
    const textFor = (to: string) => send.mock.calls.find(([mail]) => mail.to === to)![0].text;
    expect(textFor('satu@contoh.test')).toBe('follow_up follow_up');
    expect(textFor('dua@contoh.test')).toContain('invoice_draft');
  });

  it('sends nothing when there is nothing to do', async () => {
    const role = await createRole({ name: 'Project saja', permissions: { projects: { view: true } } });
    await user(state.actor.userId!, { roleId: role.id });
    expect(await run()).toEqual({ sent: 0, empty: 1, failed: 0 });
    expect(await run('08:20')).toEqual({ sent: 0, empty: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(await rows()).toMatchObject([{ status: 'kosong', sentAt: null }]);
  });

  it('tries again after a failure, three times a day at most', async () => {
    send.mockRejectedValue(new Error('satu@contoh.test ditolak'));
    for (const time of ['08:00', '08:20', '08:40']) expect(await run(time)).toEqual({ sent: 0, empty: 0, failed: 1 });
    expect(await run('09:00')).toEqual({ sent: 0, empty: 0, failed: 0 });
    expect(send).toHaveBeenCalledTimes(3);
    expect(await rows()).toMatchObject([{ status: 'gagal', attempts: 3 }]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('contoh.test');
  });

  it('takes over from a run that died, after 10 minutes and with the same key', async () => {
    await db().insert(dailyDigests).values({ digestOn: TODAY, recipientId: state.actor.userId!, status: 'mengirim', updatedAt: at('08:00') });
    expect(await run('08:09')).toEqual({ sent: 0, empty: 0, failed: 0 });
    expect(await run('08:10')).toEqual({ sent: 1, empty: 0, failed: 0 });
    expect(send.mock.calls[0]![0].idempotencyKey).toBe(`digest-${TODAY}-${state.actor.userId}`);
    expect(await rows()).toMatchObject([{ status: 'terkirim', attempts: 2 }]);
  });

  it('is off until someone switches it on for themselves', async () => {
    const id = state.other.userId!;
    expect(await isDigestEnabled(id)).toBe(false);
    await setDigestEnabled(id, true);
    await setDigestEnabled(id, true);
    expect(await isDigestEnabled(id)).toBe(true);
    expect(await db().select().from(businessAudit).where(eq(businessAudit.action, 'account.change_digest'))).toMatchObject([
      { actorId: id, entityId: id, fields: ['digest_enabled'] },
    ]);
    await setDigestEnabled(id, false);
    expect(await isDigestEnabled(id)).toBe(false);
  });
});
