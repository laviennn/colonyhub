import { expect, it, vi } from 'vitest';
import { oneAtATime } from '../one-at-a-time';

it('runs once for a double click and is free again afterwards', async () => {
  const busy: boolean[] = [];
  let finish!: (value: string) => void;
  const run = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
  const guarded = oneAtATime(run, (value) => busy.push(value));
  const first = guarded();
  expect(await guarded()).toBeNull();
  finish('selesai');
  expect(await first).toBe('selesai');
  void guarded();
  expect(run).toHaveBeenCalledTimes(2);
  expect(busy).toEqual([true, false, true]);
});

it('is free again after an error', async () => {
  const busy: boolean[] = [];
  const guarded = oneAtATime(() => Promise.reject(new Error('rusak')), (value) => busy.push(value));
  await expect(guarded()).rejects.toThrow('rusak');
  await expect(guarded()).rejects.toThrow('rusak');
  expect(busy).toEqual([true, false, true, false]);
});
