import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { maxDuration } from '@/app/api/cron/business-daily/route';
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

describe('time limits', () => {
  const START = now.getTime();
  const SECOND = 1000;
  const hangs = () => new Promise<never>(() => {});

  beforeEach(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.useFakeTimers({ now });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function runWithClock(jobs: DailyJob[], startedAt = now) {
    let endedAt = 0;
    const running = runDailyJobs(jobs, startedAt).then((result) => {
      endedAt = Date.now();
      return result;
    });
    await vi.runAllTimersAsync();
    return { result: await running, seconds: (endedAt - START) / SECOND };
  }

  it('gives up on a job that hangs after 8 seconds and runs the next one', async () => {
    const { result, seconds } = await runWithClock([job('macet', 'business', hangs), job('sehat', 'cleanup')]);
    expect(result).toEqual({ failedJobs: ['macet'], jobs: { macet: { error: 'TimeoutError' }, sehat: { done: 1 } } });
    expect(seconds).toBe(8);
  });

  it('survives a job that fails after it was given up', async () => {
    const late = job('terlambat', 'business', async () => {
      await new Promise((resolve) => setTimeout(resolve, 12 * SECOND));
      throw new Error('terlambat');
    });
    const { result } = await runWithClock([late, job('sehat', 'cleanup')]);
    expect(result.failedJobs).toEqual(['terlambat']);
  });

  it('starts files for 20 seconds from the start of the request, not of the jobs', async () => {
    let stopAt = 0;
    const files = job('berkas', 'cleanup', async (context) => {
      stopAt = context.stopAt;
      return {};
    });
    vi.setSystemTime(START + 3 * SECOND);
    await runWithClock([files]);
    expect(stopAt).toBe(START + 20 * SECOND);
  });

  it('lets the file job finish a removal of 30 seconds that began just in time', async () => {
    const files = DAILY_JOBS.at(-1)!;
    const slow: DailyJob = {
      ...files,
      run: async ({ stopAt }) => {
        await new Promise((resolve) => setTimeout(resolve, stopAt - Date.now() + 30 * SECOND));
        return { removed: 1, failed: 0 };
      },
    };
    const { result, seconds } = await runWithClock([slow]);
    expect(result).toEqual({ failedJobs: [], jobs: { 'stored-files': { removed: 1, failed: 0 } } });
    expect(seconds).toBe(50);
  });

  it('ends within the time of the route even when every job hangs, and says what it did not start', async () => {
    const names = Array.from({ length: 9 }, (_, n) => `macet-${n}`);
    const { result, seconds } = await runWithClock(names.map((name) => job(name, 'business', hangs)));
    // The log may still need 3 seconds after this.
    expect(seconds).toBeLessThanOrEqual(maxDuration - 7);
    expect(result.failedJobs).toEqual(names);
    expect(result.jobs['macet-0']).toEqual({ error: 'TimeoutError' });
    expect(result.jobs['macet-8']).toEqual({ error: 'NotStarted' });
  });
});

it('has names that are used once, and removes files last', () => {
  const names = DAILY_JOBS.map((entry) => entry.name);
  expect(new Set(names).size).toBe(names.length);
  expect(names.at(-1)).toBe('stored-files');
});
