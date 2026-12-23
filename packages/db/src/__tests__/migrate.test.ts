import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertDisposableDatabase, resetBusinessTestDatabase } from '../business/testing';
import {
  assertMigrationAllowed,
  isLocalDatabase,
  parseCliArgs,
  readConnectionTarget,
  redactSecrets,
} from '../migrate';

afterEach(() => vi.unstubAllEnvs());

describe('assertMigrationAllowed', () => {
  it('local menolak host selain localhost', () =>
    expect(() =>
      assertMigrationAllowed({ target: 'local', databaseUrl: 'postgres://u@db.example.com/x' }),
    ).toThrow(/localhost/));

  it('local menerima localhost dan menolak daftar host yang memuat host lain', () => {
    expect(() =>
      assertMigrationAllowed({ target: 'local', databaseUrl: 'postgres://localhost:5432/x' }),
    ).not.toThrow();
    expect(() =>
      assertMigrationAllowed({
        target: 'local',
        databaseUrl: 'postgres://u@localhost,db.example.com/x',
      }),
    ).toThrow(/localhost/);
  });

  it('preview dan production menuntut pengguna dan host yang sama persis', () => {
    const databaseUrl = 'postgres://app.satu@db.example.com/x';
    expect(() => assertMigrationAllowed({ target: 'production', databaseUrl })).toThrow(/--confirm/);
    expect(() =>
      assertMigrationAllowed({
        target: 'production',
        databaseUrl,
        confirm: 'app.dua@db.example.com',
      }),
    ).toThrow(/--confirm/);
    expect(() =>
      assertMigrationAllowed({
        target: 'production',
        databaseUrl,
        confirm: 'app.satu@db.example.com',
      }),
    ).not.toThrow();
    expect(() => assertMigrationAllowed({ target: 'preview', databaseUrl })).toThrow(/--confirm/);
    expect(() =>
      assertMigrationAllowed({ target: 'preview', databaseUrl, confirm: 'app.satu@db.example.com' }),
    ).not.toThrow();
  });

  it('memakai pengguna yang benar-benar dikirim driver', () => {
    const databaseUrl = 'postgres://app.satu@db.example.com/x?user=app.dua';
    expect(() =>
      assertMigrationAllowed({
        target: 'production',
        databaseUrl,
        confirm: 'app.satu@db.example.com',
      }),
    ).toThrow(/--confirm/);
  });

  it('menolak target yang tidak dikenal', () =>
    expect(() =>
      assertMigrationAllowed({ target: 'staging' as never, databaseUrl: 'postgres://localhost/x' }),
    ).toThrow(/--target/));

  it('pesan galat tidak memuat URL, kata sandi, atau nilai konfirmasi yang benar', () => {
    const urls = ['postgres://app:rahasia-uji@db.example.com/x', 'postgres://app:rahasia-uji@:bad:/x'];
    for (const databaseUrl of urls) {
      let error: unknown;
      try {
        assertMigrationAllowed({ target: 'production', databaseUrl });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(Error);
      expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(
        /rahasia-uji|postgres:\/\/|app@db/,
      );
    }
  });
});

describe('assertDisposableDatabase', () => {
  it('tes hanya boleh memakai database lokal berakhiran _test', () => {
    expect(() => assertDisposableDatabase('postgres://localhost/colonyhub_dev')).toThrow();
    expect(() => assertDisposableDatabase('postgres://db.example.com/colonyhub_test')).toThrow();
    expect(() => assertDisposableDatabase('postgres://localhost:5432/colonyhub_test')).not.toThrow();
  });

  it('memeriksa database yang benar-benar dibuka driver', () => {
    expect(() =>
      assertDisposableDatabase('postgres://localhost/colonyhub_test?database=colonyhub_dev'),
    ).toThrow();
    expect(() => assertDisposableDatabase('')).toThrow();
  });

  it('satu suite bisa meminta akhiran yang lebih panjang, untuk database miliknya sendiri', () => {
    const refusal = /_e2e_test/;
    expect(() => assertDisposableDatabase('postgres://localhost/colonyhub_e2e_test', '_e2e_test')).not.toThrow();
    expect(() => assertDisposableDatabase('postgres://localhost/colonyhub_test', '_e2e_test')).toThrow(refusal);
    expect(() =>
      assertDisposableDatabase('postgres://localhost/x_e2e_test?database=colonyhub_test', '_e2e_test'),
    ).toThrow(refusal);
  });
});

describe('resetBusinessTestDatabase', () => {
  it('menolak host lain sebelum membuka koneksi', () =>
    expect(resetBusinessTestDatabase('postgres://u@db.example.invalid/colonyhub_test')).rejects.toThrow(
      /_test/,
    ));
});

describe('bentuk URL yang tidak biasa', () => {
  it('?host= tidak mengubah host yang dinilai', () => {
    expect(isLocalDatabase('postgres://u@db.example.com/x?host=localhost')).toBe(false);
    expect(readConnectionTarget('postgres://u@localhost/x?host=db.example.com').hosts).toEqual(['localhost']);
  });

  it('IPv6, huruf besar, dan host yang di-encode tidak dianggap lokal', () => {
    for (const host of [
      '[::1]:5432',
      '[2001:db8::5]',
      'LOCALHOST',
      '%6cocalhost',
      'localhost%2Cdb.example.com',
      'localhost%2F.example.com',
      'localhost.example.com',
      'localhost@db.example.com',
    ]) {
      let local = false;
      try {
        local = isLocalDatabase(`postgres://${host}/colonyhub_test`);
      } catch {
        // Refusing to parse is as safe as judging it remote.
      }
      expect(local, host).toBe(false);
      expect(() => assertDisposableDatabase(`postgres://${host}/colonyhub_test`), host).toThrow();
    }
  });

  it('pengguna yang di-encode dibandingkan dalam bentuk aslinya', () => {
    const databaseUrl = 'postgres://app%2Esatu%40tim@db.example.com/x';
    expect(() =>
      assertMigrationAllowed({ target: 'preview', databaseUrl, confirm: 'app.satu@tim@db.example.com' }),
    ).not.toThrow();
    expect(() =>
      assertMigrationAllowed({ target: 'preview', databaseUrl, confirm: 'app%2Esatu%40tim@db.example.com' }),
    ).toThrow(/--confirm/);
  });

  it('tanpa pengguna di URL, konfirmasi memakai pengguna bawaan driver', () => {
    vi.stubEnv('PGUSERNAME', '');
    vi.stubEnv('PGUSER', 'app.satu');
    const databaseUrl = 'postgres://db.example.com/x';
    for (const confirm of ['db.example.com', '@db.example.com', 'undefined@db.example.com']) {
      expect(() => assertMigrationAllowed({ target: 'preview', databaseUrl, confirm })).toThrow(/--confirm/);
    }
    expect(() =>
      assertMigrationAllowed({ target: 'preview', databaseUrl, confirm: 'app.satu@db.example.com' }),
    ).not.toThrow();
  });

  it('host kosong mengikuti PGHOST', () => {
    vi.stubEnv('PGHOST', 'db.example.com');
    expect(readConnectionTarget('postgres:///colonyhub_test').hosts).toEqual(['db.example.com']);
    expect(() => assertDisposableDatabase('postgres:///colonyhub_test')).toThrow();
    expect(() => assertMigrationAllowed({ target: 'local', databaseUrl: 'postgres:///x' })).toThrow(/localhost/);
  });
});

describe('command line', () => {
  it('membaca opsi migrasi', () => {
    expect(parseCliArgs(['--target=production', '--confirm=a@b', '--baseline=0004'])).toEqual({
      target: 'production',
      confirm: 'a@b',
      baseline: '0004',
    });
    expect(() => parseCliArgs([])).toThrow(/--target/);
    expect(() => parseCliArgs(['--target=prod'])).toThrow(/--target/);
  });

  it('menyamarkan URL dan kata sandi di pesan apa pun', () => {
    const url = 'postgres://app:p%40ss-uji@db.example.com/x';
    expect(readConnectionTarget(url).password).toBe('p@ss-uji');
    expect(redactSecrets(`gagal: ${url} lalu p@ss-uji lalu p%40ss-uji`, url)).not.toMatch(
      /ss-uji|postgres:\/\//,
    );
  });
});
