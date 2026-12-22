import { describe, expect, it } from 'vitest';
import { assertDisposableDatabase } from '../business/testing';
import { assertMigrationAllowed, parseCliArgs, readConnectionTarget, redactSecrets } from '../migrate';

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
