// W0-3·W2-6 배포 스모크: 같은 오리진에서 웹·REST·WSS와 동시 접속을 확인한다.
//   node apps/server/scripts/smoke.ts https://심사도메인 [--clients 50] [--write]
// 기본은 읽기만 한다. --write는 시연 매장에 매칭요청 1건을 발행하고 손님 1명이 수락한다(홀드는 시간이 지나면 만료).
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { api, type Role, type Snapshot } from "../../../packages/contracts/index.ts";

const args = process.argv.slice(2);
const base = new URL(args.find(arg => !arg.startsWith("--") && !/^\d+$/.test(arg)) ?? "http://127.0.0.1:3000");
const origin = base.origin;
const clientsIndex = args.indexOf("--clients");
const clientCount = clientsIndex >= 0 ? Number(args[clientsIndex + 1]) : 50;
const write = args.includes("--write");
const wsUrl = `${base.protocol === "https:" ? "wss:" : "ws:"}//${base.host}${api.ws}`;

let failures = 0;
function check(ok: boolean, label: string, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` · ${detail}` : ""}`);
}

async function session(role: Role) {
  const response = await fetch(new URL(api.session, base), {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ role }),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!response.ok || !cookie) throw new Error(`session ${role} ${response.status}`);
  return { role, cookie };
}
type Client = Awaited<ReturnType<typeof session>>;

async function call(client: Client, path: string, init: RequestInit = {}) {
  return fetch(new URL(path, base), {
    ...init,
    headers: { Cookie: client.cookie, "X-Yoyo-Role": client.role, Origin: origin, "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined) },
  });
}

async function snapshot(client: Client): Promise<Snapshot> {
  const response = await call(client, api.snapshot);
  if (!response.ok) throw new Error(`snapshot ${client.role} ${response.status}`);
  return response.json() as Promise<Snapshot>;
}

function socket(client: Client, wsOrigin = origin) {
  return new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(`${wsUrl}?role=${client.role}`, { headers: { Cookie: client.cookie, Origin: wsOrigin } });
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_request, response) => reject(new Error(`ws ${response.statusCode}`)));
    ws.once("error", reject);
  });
}

function nextChange(ws: WebSocket, timeoutMs = 3000) {
  const started = performance.now();
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    ws.once("message", data => {
      clearTimeout(timer);
      if (String(data) === "snapshot.changed") resolve(performance.now() - started);
      else reject(new Error(`unexpected ${String(data)}`));
    });
  });
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? NaN);
};

console.log(`요요 스모크 → ${origin} · 동시 ${clientCount}명 · ${write ? "쓰기 포함" : "읽기만"}`);

const health = await fetch(new URL("/health", base));
check(health.ok, "GET /health", String(health.status));
for (const page of ["/", "/guest", "/owner", "/admin"]) {
  const response = await fetch(new URL(page, base));
  const html = await response.text();
  check(response.ok && html.includes("<script"), `웹 ${page} 로그인 없이 열림`, String(response.status));
}

const owner = await session("owner");
const dashboard = await session("dashboard");
check(Array.isArray((await snapshot(owner)).tables), "사장님 스냅샷 REST");

await socket(dashboard, "https://evil.example").then(
  ws => { ws.close(); check(false, "다른 Origin WS 거절"); },
  () => check(true, "다른 Origin WS 거절"),
);

const started = performance.now();
const guests = await Promise.all(Array.from({ length: clientCount }, () => session("guest")));
const sockets = await Promise.allSettled(guests.map(guest => socket(guest)));
const open = sockets.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
check(open.length === clientCount, `손님 WSS 동시 연결`, `${open.length}/${clientCount}`);
const reads = await Promise.allSettled(guests.map(guest => snapshot(guest)));
const readOk = reads.filter(result => result.status === "fulfilled").length;
check(readOk === clientCount, "손님 스냅샷 동시 조회", `${readOk}/${clientCount} · ${Math.round(performance.now() - started)}ms`);

if (write) {
  const ownerSocket = await socket(owner);
  const table = (await snapshot(owner)).tables.find(candidate => candidate.available);
  if (!table) check(false, "발행할 빈 테이블", "시연 매장에 빈 테이블 없음 — 시드 초기화 필요");
  else {
    const fanout = open.map(ws => nextChange(ws));
    const publish = await call(owner, api.offers, { method: "POST",
      body: JSON.stringify({ tableId: table.id, partySize: 2, benefit: "preset" }) });
    check(publish.status === 201, "사장님 매칭요청 발행", String(publish.status));
    const delays = (await Promise.allSettled(fanout)).flatMap(r => r.status === "fulfilled" ? [r.value] : []);
    check(delays.length === open.length && percentile(delays, 0.95) < 1000, "발행 → 손님 전원 WS 갱신",
      `${delays.length}/${open.length} · p50 ${percentile(delays, 0.5)}ms · p95 ${percentile(delays, 0.95)}ms`);

    const offer = (await snapshot(guests[0])).offers.find(candidate => candidate.tableId === table.id && !candidate.held);
    const ownerChange = nextChange(ownerSocket);
    const accept = offer && await call(guests[0], api.accept(offer.id), {
      method: "POST", headers: { "Idempotency-Key": randomUUID() }, body: "{}" });
    check(accept?.status === 200, "손님 수락", String(accept?.status));
    const delay = await ownerChange.catch(() => NaN);
    check(delay < 1000, "수락 → 사장님 WS 갱신", `${Math.round(delay)}ms`);
  }
  ownerSocket.close();
}

for (const ws of open) ws.close();
console.log(failures ? `실패 ${failures}건` : "모두 통과");
process.exit(failures ? 1 : 0);
