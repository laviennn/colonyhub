/**
 * Lets `run` start only when the previous one is done; until then a call gives null, for example the
 * second click of a double click. React shows a busy button too late to stop that one by itself.
 */
export function oneAtATime<A extends unknown[], R>(run: (...args: A) => Promise<R>, onBusy: (busy: boolean) => void) {
  let isRunning = false;
  return async (...args: A): Promise<R | null> => {
    if (isRunning) return null;
    isRunning = true;
    onBusy(true);
    try {
      return await run(...args);
    } finally {
      isRunning = false;
      onBusy(false);
    }
  };
}
