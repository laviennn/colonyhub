import { describe, expect, it, vi } from 'vitest';
import { enqueuePublicSync, flushPublicSync, getPostgresDb, publicSyncJobs } from '../../index';
import { databaseUrl, useClientDatabase } from './client-fixtures';

describe.skipIf(!databaseUrl)('telling the public site', () => {
  useClientDatabase();
  const jobs = () => getPostgresDb().select().from(publicSyncJobs);
  const add = () =>
    getPostgresDb().transaction(async (tx) => {
      await enqueuePublicSync(tx, 'portofolio');
      await enqueuePublicSync(tx, 'testimoni');
    });

  it('keeps jobs while the site does not answer, and closes all of them with one call', async () => {
    const send = vi.fn(async () => ({ ok: true }));
    expect(await flushPublicSync(send)).toEqual({ sent: 0, failed: 0, attempts: 0 });
    expect(send).not.toHaveBeenCalled();
    await add();
    expect(await flushPublicSync(async () => ({ ok: false }))).toEqual({ sent: 0, failed: 2, attempts: 1 });
    const broken = async () => {
      throw new TypeError('x');
    };
    expect(await flushPublicSync(broken)).toEqual({ sent: 0, failed: 2, attempts: 2 });
    expect(await jobs()).toEqual(Array(2).fill(expect.objectContaining({ status: 'gagal', attempts: 2, lastError: 'TypeError', sentAt: null })));
    await add();
    expect(await flushPublicSync(send)).toEqual({ sent: 4, failed: 0, attempts: 3 });
    expect(send).toHaveBeenCalledTimes(1);
    expect((await jobs()).every(({ status, lastError, sentAt }) => status === 'terkirim' && !lastError && sentAt)).toBe(true);
    expect(await flushPublicSync(send)).toEqual({ sent: 0, failed: 0, attempts: 0 });
  });

  it('goes with the change it belongs to', async () => {
    await expect(
      getPostgresDb().transaction(async (tx) => {
        await enqueuePublicSync(tx, 'anonimkan');
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    expect(await jobs()).toEqual([]);
  });
});
