/** State outside React, so what a hook does can be tested without a browser. For `useSyncExternalStore`. */
export function createStore<S extends object>(initial: S) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    update: (change: Partial<S>) => {
      state = { ...state, ...change };
      listeners.forEach((listener) => listener());
    },
  };
}
