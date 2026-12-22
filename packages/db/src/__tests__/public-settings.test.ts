import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CONTACT_WHATSAPP_DIGITS,
  publicSettingsPatchSchema,
  resolvePublicSettings,
} from '@colonyhub/content';
import {
  getTrackingSettings,
  listSettingsAudit,
  listSettingsVersions,
  markSettingsVersionSync,
  publishSettings,
  readPublishedSettings,
  readSettingsDraft,
  recordSettingsAudit,
  restoreSettings,
  saveSettingsDraft,
  saveTrackingSettings,
} from '../index';
import { resetBusinessTestDatabase } from '../business/testing';
import { getPostgresDb } from '../client';

const ctx = { actorId: 'editor@colonyhub.test', correlationId: 'test-correlation' };
const patch = (p: unknown) => publicSettingsPatchSchema.parse(p);

/**
 * The same contract runs against the local JSON adapter and, when BUSINESS_TEST_DATABASE_URL
 * names the disposable test database, against Postgres to prove transactions.
 */
function contractSuite(label: string, setup: () => Promise<void> | void, teardown: () => Promise<void> | void) {
  describe(`public settings storage — ${label}`, () => {
    beforeEach(setup);
    afterEach(teardown);

    it('empty store reads defaults: no overrides, no published version, revision 0', async () => {
      const published = await readPublishedSettings();
      expect(published).toEqual({ overrides: {}, version: null });
      const draft = await readSettingsDraft();
      expect(draft.revision).toBe(0);
      expect(draft.overrides).toEqual({});
      expect(resolvePublicSettings(published.overrides).contact.whatsappDigits).toBe(CONTACT_WHATSAPP_DIGITS);
    });

    it('saving a draft has no public effect until published', async () => {
      const saved = await saveSettingsDraft(patch({ contact: { email: 'team@colonyhub.id' } }), 0, ctx);
      expect(saved.ok).toBe(true);
      expect((await readPublishedSettings()).overrides).toEqual({});
      const published = await publishSettings(1, 'op-1', ctx);
      expect(published.ok).toBe(true);
      expect((await readPublishedSettings()).overrides.contact?.email).toBe('team@colonyhub.id');
    });

    it('two editors on the same revision: one wins, one gets a recoverable conflict', async () => {
      const a = await saveSettingsDraft(patch({ seo: { en: { home: { title: 'Editor A title' } } } }), 0, ctx);
      const b = await saveSettingsDraft(patch({ seo: { en: { home: { title: 'Editor B title' } } } }), 0, {
        actorId: 'other@colonyhub.test',
      });
      expect(a.ok).toBe(true);
      expect(b).toEqual({ ok: false, reason: 'conflict', currentRevision: 1 });
      expect((await readSettingsDraft()).overrides.seo?.en?.home?.title).toBe('Editor A title');
    });

    it('concurrent saves on one revision produce exactly one success', async () => {
      const results = await Promise.all([
        saveSettingsDraft(patch({ contact: { email: 'a@colonyhub.id' } }), 0, ctx),
        saveSettingsDraft(patch({ contact: { email: 'b@colonyhub.id' } }), 0, ctx),
        saveSettingsDraft(patch({ contact: { email: 'c@colonyhub.id' } }), 0, ctx),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect((await readSettingsDraft()).revision).toBe(1);
    });

    it('retrying an identical publish yields one version (idempotent operationId)', async () => {
      await saveSettingsDraft(patch({ contact: { whatsapp: '+62 812-3456-7890' } }), 0, ctx);
      const first = await publishSettings(1, 'op-same', ctx);
      const replay = await publishSettings(1, 'op-same', ctx);
      expect(first.ok && replay.ok).toBe(true);
      if (first.ok && replay.ok) {
        expect(replay.value.id).toBe(first.value.id);
        expect(replay.replayed).toBe(true);
      }
      expect(await listSettingsVersions()).toHaveLength(1);
    });

    it('publishing a stale revision is rejected (concurrent publish protection)', async () => {
      await saveSettingsDraft(patch({ contact: { email: 'x@colonyhub.id' } }), 0, ctx);
      const first = await publishSettings(1, 'op-a', ctx);
      const second = await publishSettings(1, 'op-b', ctx);
      expect(first.ok).toBe(true);
      expect(second).toMatchObject({ ok: false, reason: 'conflict' });
      expect(await listSettingsVersions()).toHaveLength(1);
    });

    it('restore writes a new version and resets the draft; restoring defaults clears overrides', async () => {
      await saveSettingsDraft(patch({ contact: { email: 'v1@colonyhub.id' } }), 0, ctx);
      const v1 = await publishSettings(1, 'op-v1', ctx);
      await saveSettingsDraft(patch({ contact: { email: 'v2@colonyhub.id' } }), 2, ctx);
      await publishSettings(3, 'op-v2', ctx);
      expect((await readPublishedSettings()).overrides.contact?.email).toBe('v2@colonyhub.id');

      if (!v1.ok) throw new Error('v1 publish failed');
      const restored = await restoreSettings(v1.value.id, 4, 'op-restore', ctx);
      expect(restored.ok).toBe(true);
      if (restored.ok) {
        expect(restored.value.kind).toBe('restore');
        expect(restored.value.restoredFrom).toBe(v1.value.id);
        expect(restored.value.versionNo).toBe(3);
      }
      expect((await readPublishedSettings()).overrides.contact?.email).toBe('v1@colonyhub.id');
      expect((await readSettingsDraft()).overrides.contact?.email).toBe('v1@colonyhub.id');

      const toDefaults = await restoreSettings('defaults', 5, 'op-defaults', ctx);
      expect(toDefaults.ok).toBe(true);
      expect((await readPublishedSettings()).overrides).toEqual({});
      expect(await listSettingsVersions()).toHaveLength(4);
    });

    it('restoring an unknown version is not_found and changes nothing', async () => {
      const res = await restoreSettings('00000000-0000-4000-8000-00000000dead', 0, 'op-x', ctx);
      expect(res).toEqual({ ok: false, reason: 'not_found' });
      expect(await listSettingsVersions()).toHaveLength(0);
    });

    it('sync status records failures and retries; audit captures actor, action and fields', async () => {
      await saveSettingsDraft(patch({ contact: { email: 'sync@colonyhub.id' } }), 0, ctx);
      const pub = await publishSettings(1, 'op-sync', ctx);
      if (!pub.ok) throw new Error('publish failed');
      expect(pub.value.syncStatus).toBe('pending');
      const failed = await markSettingsVersionSync(pub.value.id, { ok: false, error: 'web unreachable' }, ctx);
      expect(failed).toMatchObject({ syncStatus: 'failed', syncAttempts: 1, lastSyncError: 'web unreachable' });
      const synced = await markSettingsVersionSync(pub.value.id, { ok: true }, ctx);
      expect(synced).toMatchObject({ syncStatus: 'synced', syncAttempts: 2, lastSyncError: null });
      await recordSettingsAudit({
        actorId: ctx.actorId,
        action: 'sync_alert',
        result: 'ok',
        fields: ['webhook'],
        versionId: pub.value.id,
        revision: null,
        correlationId: ctx.correlationId,
      });

      const audit = await listSettingsAudit();
      const publishEntry = audit.find((a) => a.action === 'publish');
      expect(publishEntry).toMatchObject({ actorId: ctx.actorId, result: 'ok', correlationId: 'test-correlation' });
      expect(publishEntry?.fields).toContain('contact.email');
      expect(audit.some((a) => a.action === 'save_draft' && a.fields.includes('contact.email'))).toBe(true);
      expect(audit.some((a) => a.action === 'sync_alert' && a.fields.includes('webhook'))).toBe(true);
      expect(audit.filter((a) => a.action === 'sync').map((a) => a.result).sort()).toEqual(['error', 'ok']);
    });

    it('tracking settings are unaffected by public settings', async () => {
      await saveTrackingSettings({ enabled: true, ga4MeasurementId: 'G-ABC1234567' }, 'admin');
      await saveSettingsDraft(patch({ contact: { email: 'track@colonyhub.id' } }), 0, ctx);
      await publishSettings(1, 'op-track', ctx);
      expect((await getTrackingSettings()).ga4MeasurementId).toBe('G-ABC1234567');
    });
  });
}

/* ---------------- local JSON adapter ---------------- */

let tempFile = '';
contractSuite(
  'local adapter',
  () => {
    tempFile = path.join(os.tmpdir(), `colonyhub-settings-${Date.now()}-${Math.random()}.json`);
    process.env.COLONYHUB_LOCAL_DB_PATH = tempFile;
    delete process.env.DATABASE_URL;
  },
  () => {
    if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
  },
);

describe('public settings storage — local adapter edge cases', () => {
  beforeEach(() => {
    tempFile = path.join(os.tmpdir(), `colonyhub-settings-edge-${Date.now()}-${Math.random()}.json`);
    process.env.COLONYHUB_LOCAL_DB_PATH = tempFile;
    delete process.env.DATABASE_URL;
  });
  afterEach(() => {
    if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
  });

  it('a legacy store without the public-site key reads defaults', async () => {
    await getTrackingSettings(); // creates the store file the way older builds did
    const raw = JSON.parse(fs.readFileSync(tempFile, 'utf8'));
    delete raw.publicSettings;
    delete raw.publicSettingsVersions;
    fs.writeFileSync(tempFile, JSON.stringify(raw));
    expect(await readPublishedSettings()).toEqual({ overrides: {}, version: null });
    expect((await readSettingsDraft()).revision).toBe(0);
  });

  it('a corrupt draft fails publish before commit: the active version stays intact', async () => {
    await saveSettingsDraft(patch({ contact: { email: 'good@colonyhub.id' } }), 0, ctx);
    const good = await publishSettings(1, 'op-good', ctx);
    expect(good.ok).toBe(true);
    const raw = JSON.parse(fs.readFileSync(tempFile, 'utf8'));
    raw.publicSettings.draft = { contact: { email: 'not-an-email' }, injected: true };
    fs.writeFileSync(tempFile, JSON.stringify(raw));
    await expect(publishSettings(2, 'op-bad', ctx)).rejects.toThrow();
    expect((await readPublishedSettings()).overrides.contact?.email).toBe('good@colonyhub.id');
    expect(await listSettingsVersions()).toHaveLength(1);
  });
});

/* ---------------- disposable PostgreSQL ---------------- */

const pgUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';

describe.skipIf(!pgUrl)('Postgres', () => {
  contractSuite(
    'postgres',
    async () => {
      // Resets first: it refuses anything but a local _test database before DATABASE_URL points there.
      await resetBusinessTestDatabase(pgUrl);
      process.env.DATABASE_URL = pgUrl;
    },
    () => {
      delete process.env.DATABASE_URL;
    },
  );
  afterAll(async () => {
    process.env.DATABASE_URL = pgUrl;
    await getPostgresDb().$client.end();
    delete process.env.DATABASE_URL;
  });
});
