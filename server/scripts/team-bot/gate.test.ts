import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alreadyJudged,
  buildJudgeDescription,
  candidateBlock,
  decide,
  normalizeReview,
  parseReviews,
  parseVoters,
  readState,
  voteEmbed,
  writeState,
  type Candidate,
  type GateState,
  type Member,
} from "./gate.ts";

const A: Member = { part: "A", name: "프론트 담당", branch: "front" };
const voters = parseVoters("A=111111111111111111, B=222222222222222222,C=333333333333333333");

test("PR 본문 상태 기록을 쓰고 다시 읽는다", () => {
  const s: GateState = { sha: "abc", verdict: "vote", at: "2026-12-17T10:00:00.000Z", channelId: "1", messageId: "2", wps: ["W1-4"] };
  const body = writeState("설명", s);
  assert.deepEqual(readState(body), s);
  const again = writeState(body, { ...s, verdict: "merged" });
  assert.equal(again.match(/merge-gate/g)?.length, 1, "기록은 하나만");
  assert.equal(readState(again)?.verdict, "merged");
  assert.ok(again.startsWith("설명"));
  assert.equal(readState("기록 없음"), undefined);
  assert.equal(readState(null), undefined);
  // 이유에 --> 가 들어가도 주석이 깨지지 않음
  const tricky = writeState("", { ...s, reasons: ["a --> b"] });
  assert.equal(readState(tricky)?.reasons?.[0], "a --> b");
});

test("투표자 목록: 파트=ID 또는 ID만", () => {
  assert.deepEqual(voters.map((v) => v.part), ["A", "B", "C"]);
  assert.deepEqual(parseVoters("444444444444444444 555555555555555555").map((v) => v.id), ["444444444444444444", "555555555555555555"]);
  assert.deepEqual(parseVoters(""), []);
  assert.deepEqual(parseVoters("A=12"), [], "너무 짧은 ID는 버림");
});

test("투표 판정 순서: 새 커밋 → ❌ → 전원 ✅ → 만료 → 대기", () => {
  const state: GateState = { sha: "s1", verdict: "vote", at: "2026-12-17T10:00:00+09:00" };
  const now = new Date("2026-12-17T11:00:00+09:00");
  const ids = voters.map((v) => v.id);
  assert.equal(decide(state, "s2", voters, ids, [], now, 3).kind, "cancel");
  assert.equal(decide(state, "s1", voters, ids, [ids[2]], now, 3).kind, "reject");
  assert.equal(decide(state, "s1", voters, ids, [], now, 3).kind, "merge");
  // 투표자가 아닌 사람의 ❌는 무시
  assert.equal(decide(state, "s1", voters, ids, ["999999999999999999"], now, 3).kind, "merge");
  const wait = decide(state, "s1", voters, ids.slice(0, 2), [], now, 3);
  assert.equal(wait.kind, "wait");
  if (wait.kind === "wait") assert.deepEqual(wait.missing.map((v) => v.part), ["C"]);
  assert.equal(decide(state, "s1", voters, ids.slice(0, 2), [], new Date("2026-12-17T13:01:00+09:00"), 3).kind, "expire");
  assert.equal(decide(state, "s1", [], [], [], now, 3).kind, "wait", "투표자가 없으면 병합하지 않음");
});

test("같은 커밋은 다시 심사하지 않되, 만료 · 취소 · 실패는 다시", () => {
  const s = (verdict: GateState["verdict"]): GateState => ({ sha: "s1", verdict, at: "" });
  assert.equal(alreadyJudged(s("hold"), "s1"), true);
  assert.equal(alreadyJudged(s("hold"), "s2"), false);
  assert.equal(alreadyJudged(s("expired"), "s1"), false);
  assert.equal(alreadyJudged(s("cancelled"), "s1"), false);
  assert.equal(alreadyJudged(undefined, "s1"), false);
});

test("심사 결과 JSON: 코드 블록도 받아 주고, 막는 이유가 있으면 보류로", () => {
  const raw = '```json\n{"reviews":[{"branch":"front","sha":"s1","verdict":"merge","summary":"ok","wps":["W1-9"],"risks":[],"blockers":["점수 노출"]}]}\n```';
  const [r] = parseReviews(raw);
  assert.equal(r.verdict, "merge");
  assert.equal(normalizeReview(r).verdict, "hold");
  assert.equal(parseReviews('{"reviews":[{"branch":"x","verdict":"weird"}]}')[0].verdict, "hold", "모르는 값은 보류");
  assert.throws(() => parseReviews('{"nope":1}'));
});

function candidate(patchLen: number): Candidate {
  return {
    member: A,
    sha: "0123456789abcdef",
    ci: { state: "success", detail: "3개 통과" },
    pr: { number: 7, url: "https://github.com/o/r/pull/7" },
    cmp: {
      aheadBy: 2,
      behindBy: 1,
      commits: [
        { sha: "aaaaaaa1", message: "W1-9: 손님 홈", author: "front" },
        { sha: "bbbbbbb2", message: "W1-9: 완료 — 폰 확인\n\n본문", author: "front" },
      ],
      files: [
        { filename: "apps/web/src/home.tsx", status: "modified", additions: 10, deletions: 2, patch: "+```\n" + "x".repeat(patchLen) },
        { filename: "apps/web/src/b.tsx", status: "added", additions: 1, deletions: 0, patch: "+b" },
      ],
    },
  };
}

test("심사 요청문: diff 길이 제한 · 코드 블록 깨짐 방지 · 동결 안내", () => {
  const block = candidateBlock(candidate(50_000), 0, 10_000);
  assert.ok(block.length < 12_000);
  assert.match(block, /diff 잘림/);
  assert.equal(block.match(/```/g)?.length, 2, "diff 안의 ``` 는 바뀜");
  const desc = buildJudgeDescription("o/r", "main", [candidate(10)], new Date("2026-12-19T04:00:00+09:00"), { freeze: "CP3 코드 동결" });
  assert.match(desc, /동결 기간/);
  assert.match(desc, /front/);
  assert.match(desc, /merge-review\.json/);
});

test("투표 임베드는 디스코드 길이 제한 안", () => {
  const e = voteEmbed(
    candidate(10),
    { branch: "front", sha: "s", verdict: "merge", summary: "가".repeat(5000), wps: ["W1-9"], risks: ["r".repeat(500)], blockers: [] },
    voters,
    new Date("2026-12-17T13:00:00+09:00"),
    [A],
  );
  assert.ok(e.title.length <= 256);
  assert.ok(e.description.length <= 4096);
  assert.match(e.description, /A 프론트 담당/);
  assert.match(e.description, /<@222222222222222222>/, "team.json에 없는 파트는 멘션 형식");
  assert.match(e.description, /CI\*\* 통과/);
});
