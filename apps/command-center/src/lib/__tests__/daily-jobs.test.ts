import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAILY_JOBS, runDailyJobs, type DailyJob } from '../daily-jobs';

const now = new Date('2027-01-10T01:00:00.000Z');
const job = (name: string, kind: DailyJob['kind'], run: DailyJob['run'] = async () => ({ done: 1 })): DailyJob => ({
  name,
  kind,
  run,
});

describe('runDailyJobs', () => {
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('runs the jobs one after another and keeps their counts', async () => {
    const order: string[] = [];
    const slow = job('lambat', 'business', async (context) => {
      expect(context.now).toBe(now);
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push('lambat');
      return { expired: 3 };
    });
    const fast = job('cepat', 'cleanup', async () => {
      order.push('cepat');
      return { removed: 0, failed: 0 };
    });
    expect(await runDailyJobs([slow, fast], now)).toEqual({
      failedJobs: [],
      jobs: { lambat: { expired: 3 }, cepat: { removed: 0, failed: 0 } },
    });
    expect(order).toEqual(['lambat', 'cepat']);
  });

  it('goes on after a job that throws, and never repeats its message', async () => {
    const broken = job('rusak', 'business', async () => {
      throw new RangeError('ibu@contoh.test, token rahasia');
    });
    const result = await runDailyJobs([broken, job('sehat', 'cleanup')], now);
    expect(result).toEqual({ failedJobs: ['rusak'], jobs: { rusak: { error: 'RangeError' }, sehat: { done: 1 } } });
    const output = logged.mock.calls.flat().join('\n');
    expect(output).toContain('rusak');
    expect(output).not.toContain('contoh.test');
  });

  it('counts a job with failed items as failed, with its counts', async () => {
    const partly = job('sebagian', 'business', async () => ({ removed: 4, failed: 1 }));
    expect(await runDailyJobs([partly], now)).toEqual({
      failedJobs: ['sebagian'],
      jobs: { sebagian: { removed: 4, failed: 1 } },
    });
  });

  it('runs only the cleanup while the business switch is off', async () => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '');
    const { jobs } = await runDailyJobs([job('bisnis', 'business'), job('bersih', 'cleanup')], now);
    expect(Object.keys(jobs)).toEqual(['bersih']);
  });
});

it('has names that are used once, and removes files last', () => {
  const names = DAILY_JOBS.map((entry) => entry.name);
  expect(new Set(names).size).toBe(names.length);
  expect(names.at(-1)).toBe('stored-files');
});
