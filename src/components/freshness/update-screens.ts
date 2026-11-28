/**
 * Which update screens (the error pages' "Bindex was updated" with Reload) are
 * on the page now. The notice dialog uses it to keep from saying the same
 * thing twice. A tiny store for useSyncExternalStore, with no React in it.
 */
export type UpdateScreens = {
  /** An update screen has appeared. Returns what to call when it goes. */
  add(): () => void;
  /** How many are on the page. */
  count(): number;
  subscribe(listener: () => void): () => void;
};

export function createUpdateScreens(): UpdateScreens {
  let open = 0;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    add() {
      open += 1;
      tell();
      let gone = false;
      return () => {
        if (gone) return;
        gone = true;
        open -= 1;
        tell();
      };
    },
    count: () => open,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The one store of the page, shared by the update screen and the notice. */
export const updateScreens = createUpdateScreens();
