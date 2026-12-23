/** Decides whether a panel may close. `onFree` is called when the last save in it has ended. */
export function createPanelGuard(onFree: () => void) {
  let isDirty = false;
  const saves = new Set<symbol>();
  return {
    touch: () => {
      isDirty = true;
    },
    /** What was typed is saved, or dropped by the user. */
    clean: () => {
      isDirty = false;
    },
    /** While something is being saved. Call what it returns when that has ended, well or not. */
    hold: () => {
      const save = Symbol();
      saves.add(save);
      return () => {
        if (saves.delete(save) && saves.size === 0) onFree();
      };
    },
    /** `wait`: closed now, nobody would see whether the save failed. */
    whenClosing: (): 'close' | 'ask' | 'wait' => (saves.size > 0 ? 'wait' : isDirty ? 'ask' : 'close'),
  };
}
