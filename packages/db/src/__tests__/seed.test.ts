import { describe, expect, it } from 'vitest';
import { planSeed } from '../seed';

const remote = 'postgres://app:rahasia-uji@db.example.com/x';
const confirm = 'app@db.example.com';
const local = 'postgres://localhost:5432/colonyhub_dev';
const credentials = {
  INITIAL_ADMIN_EMAIL: ' Pemilik@Contoh.test ',
  INITIAL_ADMIN_PASSWORD: 'sandi-contoh-panjang',
};

describe('planSeed', () => {
  it('di host selain localhost gagal bila salah satu nilai kosong', () => {
    for (const env of [
      {},
      { INITIAL_ADMIN_EMAIL: credentials.INITIAL_ADMIN_EMAIL },
      { INITIAL_ADMIN_PASSWORD: credentials.INITIAL_ADMIN_PASSWORD },
      { ...credentials, INITIAL_ADMIN_PASSWORD: '   ' },
    ]) {
      expect(() => planSeed(remote, env, confirm)).toThrow(/INITIAL_ADMIN_EMAIL.*INITIAL_ADMIN_PASSWORD/);
    }
  });

  it('di host selain localhost hanya merencanakan akun pertama', () =>
    expect(planSeed(remote, credentials, confirm)).toEqual({
      accounts: 'initial',
      email: 'pemilik@contoh.test',
      password: 'sandi-contoh-panjang',
      referenceData: false,
    }));

  it('di host selain localhost menuntut --confirm pengguna@host yang sama persis', () => {
    for (const wrong of [undefined, '', 'db.example.com', 'lain@db.example.com', 'app@lain.example.com']) {
      expect(() => planSeed(remote, credentials, wrong)).toThrow(/--confirm/);
    }
    expect(() => planSeed(remote, credentials, confirm)).not.toThrow();
  });

  it('menolak kata sandi pendek', () =>
    expect(() => planSeed(remote, { ...credentials, INITIAL_ADMIN_PASSWORD: 'pendek' }, confirm)).toThrow(/12/));

  it('di localhost tetap membuat akun pengembangan dan data acuan', () => {
    expect(planSeed(local, {})).toEqual({ accounts: 'development', referenceData: true });
    expect(planSeed(local, credentials)).toMatchObject({ accounts: 'initial', referenceData: true });
    expect(planSeed(local, { NODE_ENV: 'production' })).toEqual({ accounts: 'none', referenceData: true });
  });
});
