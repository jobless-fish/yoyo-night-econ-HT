// GitHub · 디스코드를 흉내 낸 가짜 서버로 병합 심사 흐름을 끝까지 돌려 봅니다 (네트워크 없음).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { judge, tally, type Ctx } from "./merge-gate.ts";
import { DiscordBot } from "./discord-bot.ts";
import { readState, writeState, type TeamConfig } from "./gate.ts";

const IDS = { A: "111111111111111111", B: "222222222222222222" };
const team: TeamConfig = {
  mainBranch: "main",
  members: [
    { part: "A", name: "박은서", branch: "eunseo" },
    { part: "B", name: "김형준", branch: "hyungjun" },
  ],
  vote: { expireHours: 3, remindAfterHours: 1, label: "merge-vote" },
  freezeAfter: "CP3",
};

interface Pr {
  number: number;
  head: string;
  sha: string;
  body: string;
  labels: string[];
  state: "open" | "closed";
  mergeable: boolean | null;
  merged?: boolean;
}

class Fake {
  branches: Record<string, string> = { main: "m0", eunseo: "e1", hyungjun: "h1" };
  ahead: Record<string, number> = { eunseo: 2, hyungjun: 0 };
  checks: Record<string, { name: string; status: string; conclusion: string | null }[]> = {};
  prs: Pr[] = [];
  comments: { n: number; body: string }[] = [];
  reactions: Record<string, Record<string, string[]>> = {};
  discord: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  mergeStatus = 200;
  nextMsg = 900;

  json(data: unknown, status = 200) {
    return new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  }
  rawPr(p: Pr) {
    return {
      number: p.number,
      title: `[병합] ${p.head}`,
      html_url: `https://github.com/o/r/pull/${p.number}`,
      state: p.state,
      merged_at: p.merged ? "2026-12-17T03:00:00Z" : null,
      head: { ref: p.head, sha: p.sha },
      body: p.body,
      labels: p.labels.map((name) => ({ name })),
      updated_at: "2026-12-17T03:00:00Z",
      mergeable: p.mergeable,
    };
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init.method ?? "GET").toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const path = decodeURIComponent(url.pathname);

    if (url.hostname === "discord.com") {
      this.discord.push({ method, path, body });
      let m: RegExpMatchArray | null;
      if (method === "POST" && /\/channels\/\w+\/messages$/.test(path)) return this.json({ id: String(this.nextMsg++), channel_id: "c1" });
      if ((m = path.match(/messages\/(\w+)\/reactions\/(.+?)(\/@me)?$/))) {
        if (method === "PUT") return this.json(null, 204);
        const users = this.reactions[m[1]]?.[m[2]] ?? [];
        return this.json([{ id: "bot", bot: true }, ...users.map((id) => ({ id }))]);
      }
      if (method === "GET") return this.json({ id: "x", content: "", embeds: [{ title: "🔀 병합 투표", description: "원래 내용", color: 1 }] });
      return this.json({});
    }

    // GitHub
    let m: RegExpMatchArray | null;
    if (path === "/repos/o/r/branches") return this.json(Object.entries(this.branches).map(([name, sha]) => ({ name, commit: { sha } })));
    if (path === "/repos/o/r/pulls" && method === "GET") {
      return this.json(this.prs.filter((p) => url.searchParams.get("state") === "all" || p.state === "open").map((p) => this.rawPr(p)));
    }
    if (path === "/repos/o/r/pulls" && method === "POST") {
      const p: Pr = { number: this.prs.length + 1, head: body.head, sha: this.branches[body.head], body: body.body, labels: [], state: "open", mergeable: true };
      this.prs.push(p);
      return this.json(this.rawPr(p), 201);
    }
    if ((m = path.match(/^\/repos\/o\/r\/pulls\/(\d+)$/))) {
      const p = this.prs.find((x) => x.number === Number(m![1]))!;
      if (method === "PATCH" && body.body !== undefined) p.body = body.body;
      return this.json(this.rawPr(p));
    }
    if ((m = path.match(/^\/repos\/o\/r\/pulls\/(\d+)\/merge$/))) {
      const p = this.prs.find((x) => x.number === Number(m![1]))!;
      if (this.mergeStatus !== 200) return this.json({ message: "nope" }, this.mergeStatus);
      if (body.sha !== p.sha) return this.json({ message: "Head branch was modified" }, 409);
      p.merged = true;
      p.state = "closed";
      return this.json({ sha: "mergedsha1", merged: true });
    }
    if ((m = path.match(/^\/repos\/o\/r\/compare\/main\.\.\.(.+)$/))) {
      const n = this.ahead[m[1]] ?? 0;
      return this.json({
        ahead_by: n,
        behind_by: 0,
        commits: Array.from({ length: n }, (_, i) => ({ sha: `c${i}`, commit: { message: `W1-9: 손님 홈 ${i}` } })),
        files: [{ filename: "apps/web/src/home.tsx", status: "modified", additions: 3, deletions: 1, patch: "+hi" }],
      });
    }
    if ((m = path.match(/^\/repos\/o\/r\/commits\/(\w+)\/check-runs$/))) return this.json({ check_runs: this.checks[m[1]] ?? [] });
    if (path.match(/^\/repos\/o\/r\/commits\/\w+\/status$/)) return this.json({ statuses: [] });
    if ((m = path.match(/^\/repos\/o\/r\/issues\/(\d+)\/comments$/))) {
      this.comments.push({ n: Number(m[1]), body: body.body });
      return this.json({}, 201);
    }
    if ((m = path.match(/^\/repos\/o\/r\/issues\/(\d+)\/labels(?:\/(.+))?$/))) {
      const p = this.prs.find((x) => x.number === Number(m![1]))!;
      if (method === "POST") p.labels.push(...body.labels);
      if (method === "DELETE") {
        if (!p.labels.includes(m[2])) return this.json({ message: "Label does not exist" }, 404);
        p.labels = p.labels.filter((l) => l !== m![2]);
      }
      return this.json([]);
    }
    return this.json({ message: `가짜 서버에 없는 경로 ${method} ${path}` }, 500);
  };
}

let fake: Fake;
let logs: string[];
const realFetch = globalThis.fetch;

beforeEach(() => {
  fake = new Fake();
  logs = [];
  globalThis.fetch = fake.fetch as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const ctx = (now: string, extra: Partial<Ctx> = {}): Ctx => ({
  repo: "o/r",
  token: "t",
  team,
  voters: [
    { part: "A", id: IDS.A },
    { part: "B", id: IDS.B },
  ],
  bot: new DiscordBot("bot-token", fake.fetch),
  channelId: "c1",
  now: new Date(now),
  dryRun: false,
  ciIgnore: ["next-task"],
  log: (m) => logs.push(m),
  pollMs: 0,
  ...extra,
});

const mergeReview = async (cands: { member: { branch: string }; sha: string }[]) =>
  cands.map((c) => ({ branch: c.member.branch, sha: c.sha, verdict: "merge" as const, summary: "손님 홈 화면", wps: ["W1-9"], risks: [], blockers: [] }));

test("심사 → 투표 → 전원 ✅ → 병합", async () => {
  const lines = await judge(ctx("2026-12-17T12:00:00+09:00"), { cfg: {}, review: mergeReview });
  assert.equal(lines.find((l) => l.member.part === "B")?.status, "main에 넣을 새 커밋 없음");
  assert.equal(fake.prs.length, 1, "eunseo PR을 만듦");
  const pr = fake.prs[0];
  const st = readState(pr.body)!;
  assert.equal(st.verdict, "vote");
  assert.equal(st.sha, "e1");
  assert.deepEqual(pr.labels, ["merge-vote"]);
  const vote = fake.discord.find((d) => d.method === "POST" && (d.body?.embeds as unknown[] | undefined)?.length);
  assert.deepEqual((vote?.body?.allowed_mentions as { users: string[] }).users, [IDS.A, IDS.B]);
  assert.equal(fake.discord.filter((d) => d.method === "PUT").length, 2, "✅ · ❌ 반응을 달아 둠");

  // 한 명만 눌렀을 때는 대기, 1시간 지나면 안 누른 사람만 부름
  fake.reactions[st.messageId!] = { "✅": [IDS.A] };
  await tally(ctx("2026-12-17T12:20:00+09:00"));
  assert.equal(pr.merged, undefined);
  await tally(ctx("2026-12-17T13:05:00+09:00"));
  const remind = fake.discord.at(-1)!;
  assert.match(String(remind.body?.content), /아직/);
  assert.deepEqual((remind.body?.allowed_mentions as { users: string[] }).users, [IDS.B]);
  assert.equal(readState(pr.body)?.reminded, true);

  fake.reactions[st.messageId!] = { "✅": [IDS.A, IDS.B] };
  await tally(ctx("2026-12-17T13:10:00+09:00"));
  assert.equal(pr.merged, true);
  assert.equal(readState(pr.body)?.verdict, "merged");
  assert.deepEqual(pr.labels, []);
  assert.ok(fake.discord.some((d) => d.method === "PATCH"), "투표 메시지를 결과로 고침");
  assert.match(fake.comments.at(-1)!.body, /병합했습니다/);
});

test("투표 중 새 커밋이 오면 취소하고, 다음 심사에서 새 커밋으로 다시 투표", async () => {
  await judge(ctx("2026-12-17T12:00:00+09:00"), { cfg: {}, review: mergeReview });
  const pr = fake.prs[0];
  fake.branches.eunseo = "e2";
  pr.sha = "e2";
  fake.reactions[readState(pr.body)!.messageId!] = { "✅": [IDS.A, IDS.B] };
  await tally(ctx("2026-12-17T12:10:00+09:00"));
  assert.equal(pr.merged, undefined, "옛 커밋에 대한 찬성으로는 병합하지 않음");
  assert.equal(readState(pr.body)?.verdict, "cancelled");

  await judge(ctx("2026-12-17T13:00:00+09:00"), { cfg: {}, review: mergeReview });
  assert.equal(readState(pr.body)?.verdict, "vote");
  assert.equal(readState(pr.body)?.sha, "e2");
  assert.equal(fake.prs.length, 1, "PR은 그대로 재사용");
});

test("❌ 하나면 취소, 같은 커밋은 다시 심사하지 않음", async () => {
  let calls = 0;
  const review = async (c: Parameters<typeof mergeReview>[0]) => (calls++, mergeReview(c));
  await judge(ctx("2026-12-17T12:00:00+09:00"), { cfg: {}, review });
  const pr = fake.prs[0];
  fake.reactions[readState(pr.body)!.messageId!] = { "✅": [IDS.A], "❌": [IDS.B] };
  await tally(ctx("2026-12-17T12:10:00+09:00"));
  assert.equal(readState(pr.body)?.verdict, "rejected");
  await judge(ctx("2026-12-17T13:00:00+09:00"), { cfg: {}, review });
  assert.equal(calls, 1, "같은 커밋이라 에이전트를 다시 부르지 않음");
});

test("CI 실패 · 충돌은 에이전트 없이 보류, CI 진행 중이면 다음 정시로", async () => {
  let calls = 0;
  const review = async (c: Parameters<typeof mergeReview>[0]) => (calls++, mergeReview(c));
  fake.checks.e1 = [{ name: "test", status: "in_progress", conclusion: null }, { name: "next-task", status: "completed", conclusion: "failure" }];
  const l1 = await judge(ctx("2026-12-17T12:00:00+09:00"), { cfg: {}, review });
  assert.match(l1[0].status, /CI 진행 중/);
  assert.equal(fake.prs.length, 0);

  fake.checks.e1 = [{ name: "test", status: "completed", conclusion: "failure" }];
  const l2 = await judge(ctx("2026-12-17T13:00:00+09:00"), { cfg: {}, review });
  assert.match(l2[0].status, /보류 — CI 실패: test/);
  assert.equal(calls, 0);
  assert.equal(readState(fake.prs[0].body)?.verdict, "hold");
  const summary = fake.discord.at(-1)!;
  assert.match(String(summary.body?.content), new RegExp(`<@${IDS.A}>`), "보류는 브랜치 주인을 부름");
});

test("에이전트가 보류하면 PR에 할 일을 남기고 투표하지 않음", async () => {
  const review = async (c: Parameters<typeof mergeReview>[0]) =>
    c.map((x) => ({ branch: x.member.branch, sha: x.sha, verdict: "hold" as const, summary: "점수가 응답에 들어감", wps: ["W1-3"], risks: [], blockers: ["ranking 응답에 score 필드"], ask: "score를 빼세요" }));
  await judge(ctx("2026-12-17T12:00:00+09:00"), { cfg: {}, review });
  assert.equal(readState(fake.prs[0].body)?.verdict, "hold");
  assert.deepEqual(fake.prs[0].labels, []);
  assert.match(fake.comments.at(-1)!.body, /score를 빼세요/);
  assert.equal(fake.discord.filter((d) => d.method === "PUT").length, 0, "투표 반응 없음");
});

test("에이전트 실패 시 기록을 남기지 않아 다음 정시에 다시 심사", async () => {
  const lines = await judge(ctx("2026-12-17T12:00:00+09:00"), {
    cfg: {},
    review: async () => {
      throw new Error("세션 실패");
    },
  });
  assert.match(lines.find((l) => l.member.part === "A")!.status, /심사 결과 없음 \(세션 실패\)/);
  assert.equal(readState(fake.prs[0].body), undefined);
});

test("GitHub가 병합을 거절하면 실패로 기록하고 주인을 부름", async () => {
  await judge(ctx("2026-12-17T12:00:00+09:00"), { cfg: {}, review: mergeReview });
  const pr = fake.prs[0];
  fake.reactions[readState(pr.body)!.messageId!] = { "✅": [IDS.A, IDS.B] };
  fake.mergeStatus = 405;
  await tally(ctx("2026-12-17T12:10:00+09:00"));
  assert.equal(readState(pr.body)?.verdict, "failed");
  const reply = fake.discord.at(-1)!;
  assert.match(String(reply.body?.content), /병합 실패/);
});

test("DRY_RUN은 아무것도 쓰지 않음", async () => {
  fake.prs.push({ number: 1, head: "eunseo", sha: "e1", body: writeState("", { sha: "e1", verdict: "vote", at: "2026-12-17T03:00:00Z", channelId: "c1", messageId: "m1" }), labels: ["merge-vote"], state: "open", mergeable: true });
  fake.reactions.m1 = { "✅": [IDS.A, IDS.B] };
  const before = fake.prs[0].body;
  const out = await tally(ctx("2026-12-17T12:10:00+09:00", { dryRun: true }));
  assert.match(out[0], /DRY_RUN/);
  assert.equal(fake.prs[0].body, before);
  assert.equal(fake.prs[0].merged, undefined);
  assert.equal(fake.discord.filter((d) => d.method !== "GET").length, 0);
});

test("병합 마감(제출 전) 이후에는 전원 ✅여도 병합하지 않고 투표를 취소, 심사도 멈춤", async () => {
  await judge(ctx("2026-12-19T04:00:00+09:00"), { cfg: {}, review: mergeReview });
  const pr = fake.prs[0];
  fake.reactions[readState(pr.body)!.messageId!] = { "✅": [IDS.A, IDS.B] };
  const late = { ...team, mergeUntil: "2026-12-19T05:30:00+09:00" };
  const out = await tally(ctx("2026-12-19T05:40:00+09:00", { team: late }));
  assert.match(out[0], /병합 마감/);
  assert.equal(pr.merged, undefined);
  assert.equal(readState(pr.body)?.verdict, "cancelled");
  assert.deepEqual(pr.labels, []);

  let calls = 0;
  fake.branches.eunseo = "e9";
  pr.sha = "e9";
  const lines = await judge(ctx("2026-12-19T06:07:00+09:00", { team: late }), {
    cfg: {},
    review: async (c) => (calls++, mergeReview(c)),
  });
  assert.deepEqual(lines, []);
  assert.equal(calls, 0);
});
