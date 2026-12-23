import { expect, it, vi } from 'vitest';
import { createPanelGuard } from '../panel-guard';

it('asks before it drops what was typed, until that is saved or cancelled', () => {
  const guard = createPanelGuard(() => {});
  expect(guard.whenClosing()).toBe('close');
  guard.touch();
  expect(guard.whenClosing()).toBe('ask');
  guard.clean();
  expect(guard.whenClosing()).toBe('close');
});

it('stays open while something in it is being saved, so a failure is seen', () => {
  const onFree = vi.fn();
  const guard = createPanelGuard(onFree);
  const releaseForm = guard.hold();
  const releaseRequest = guard.hold();
  releaseRequest();
  releaseRequest();
  expect(guard.whenClosing()).toBe('wait');
  expect(onFree).not.toHaveBeenCalled();
  releaseForm();
  expect(onFree).toHaveBeenCalledTimes(1);
  expect(guard.whenClosing()).toBe('close');
});
