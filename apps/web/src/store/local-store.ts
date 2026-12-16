import type { Store, StoreListener } from "./types.ts";

type Reducer<State, Action> = (state: Readonly<State>, action: Action) => State;
type Persistence<State> = Pick<Storage, "getItem" | "setItem">;

export function createLocalStore<State, Action>(options: {
  initialState: State;
  reduce: Reducer<State, Action>;
  persistence?: Persistence<State>;
  storageKey: string;
  decode: (stored: unknown) => State;
}): Store<State, Action> {
  const { persistence, storageKey, decode, reduce } = options;
  const saved = persistence?.getItem(storageKey);
  let state = saved == null ? options.initialState : decode(JSON.parse(saved));
  const listeners = new Set<StoreListener<State>>();

  return {
    async getSnapshot() {
      return state;
    },
    async dispatch(action) {
      const next = reduce(state, action);
      persistence?.setItem(storageKey, JSON.stringify(next));
      state = next;
      for (const listener of listeners) listener(next);
      return next;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
