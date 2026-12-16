export type StoreListener<State> = (state: Readonly<State>) => void;

export interface Store<State, Action> {
  getSnapshot(): Promise<Readonly<State>>;
  dispatch(action: Action): Promise<Readonly<State>>;
  subscribe(listener: StoreListener<State>): () => void;
}
