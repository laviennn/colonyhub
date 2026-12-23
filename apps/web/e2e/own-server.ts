import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect } from '@playwright/test';

export type OwnServer = { url: string; stop: () => void };

type Settings = Record<string, string | undefined>;

/**
 * A second Command Center from the same build, for specs that need other settings than the shared
 * server. It has a free port and a JSON store of its own.
 */
export const startCommandCenter = (name: string, overrides: Settings) =>
  startApp('command-center', '/login', name, overrides);

/** The same for the public site. */
export const startWeb = (name: string, overrides: Settings) => startApp('web', '/', name, overrides);

async function startApp(app: string, readyPath: string, name: string, overrides: Settings): Promise<OwnServer> {
  const dbPath = path.join(os.tmpdir(), `colonyhub-e2e-${name}-${process.pid}.json`);
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const free = (probe.address() as AddressInfo).port;
      probe.close(() => resolve(free));
    });
  });
  const url = `http://127.0.0.1:${port}`;
  // Its own process group, so that stopping it also stops the server that pnpm starts.
  const server = spawn(
    'pnpm',
    ['--filter', `@colonyhub/${app}`, 'exec', 'next', 'start', '--hostname', '127.0.0.1', '--port', `${port}`],
    {
      env: { ...process.env, DATABASE_URL: '', COLONYHUB_LOCAL_DB_PATH: dbPath, ...overrides },
      detached: true,
      stdio: 'ignore',
    },
  );
  const stop = () => {
    if (server.pid) process.kill(-server.pid, 'SIGTERM');
    fs.rmSync(dbPath, { force: true });
  };
  try {
    await expect
      .poll(() => fetch(`${url}${readyPath}`).then((res) => res.status, () => 0), { timeout: 30_000 })
      .toBe(200);
  } catch (error) {
    stop();
    throw error;
  }
  return { url, stop };
}
