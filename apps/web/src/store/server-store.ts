import { api, type Arrival, type Publish, type Role, type Snapshot } from "../../../../packages/contracts/index.ts";
import type { Store, StoreListener } from "./types.ts";

export type ServerAction =
  | { type: "publish"; input: Publish }
  | { type: "accept"; id: string; key: string }
  | { type: "arrive"; id: string; input: Arrival }
  | { type: "seat"; id: string };

export async function createServerStore(role: Role, status: (online: boolean) => void) {
  async function request<T>(url: string, options?: { body?: unknown; key?: string }): Promise<T> {
    const headers: Record<string, string> = { "X-Yoyo-Role": role };
    if (options?.body) headers["Content-Type"] = "application/json";
    if (options?.key) headers["Idempotency-Key"] = options.key;
    const response = await fetch(url, {
      method: options ? "POST" : "GET",
      headers,
      credentials: "same-origin",
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? "잠시 후 다시 시도해 주세요.");
    return data as T;
  }

  await request(api.session, { body: { role } });
  let snapshot = await request<Snapshot>(api.snapshot);
  let fingerprint = JSON.stringify(snapshot);
  let inFlight: Promise<Snapshot> | undefined;
  let closed = false;
  let retry: number | undefined;
  let socket: WebSocket | undefined;
  const listeners = new Set<StoreListener<Snapshot>>();

  function fetchSnapshot(): Promise<Snapshot> {
    if (!inFlight) {
      inFlight = request<Snapshot>(api.snapshot).then(next => {
        const encoded = JSON.stringify(next);
        snapshot = next;
        if (encoded !== fingerprint) {
          fingerprint = encoded;
          for (const listener of listeners) listener(next);
        }
        return next;
      }).finally(() => { inFlight = undefined; });
    }
    return inFlight;
  }

  async function refresh() {
    // If a change arrives during a fetch, read once more after it settles.
    const pending = inFlight;
    if (pending) await pending.catch(() => undefined);
    return fetchSnapshot();
  }

  function connect() {
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    const connection = new WebSocket(`${scheme}//${location.host}${api.ws}?role=${role}`);
    socket = connection;
    function sync() {
      void refresh().catch(() => connection.close());
    }
    connection.addEventListener("open", () => {
      status(true);
      sync();
    });
    connection.addEventListener("message", sync);
    connection.addEventListener("close", () => {
      if (closed) return;
      status(false);
      retry = window.setTimeout(connect, 1500);
    });
  }

  const store: Store<Snapshot, ServerAction> & { close(): void; refresh(): Promise<Snapshot> } = {
    async getSnapshot() { return snapshot; },
    async dispatch(action) {
      switch (action.type) {
        case "publish": await request(api.offers, { body: action.input }); break;
        case "accept": await request(api.accept(action.id), { key: action.key }); break;
        case "arrive": await request(api.arrive(action.id), { body: action.input }); break;
        case "seat": await request(api.seat(action.id), {}); break;
      }
      return refresh();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    close() {
      closed = true;
      window.clearTimeout(retry);
      socket?.close();
    },
  };
  connect();
  return store;
}
