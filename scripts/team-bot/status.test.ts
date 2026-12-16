import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseWbs } from "./wbs.ts";
import { aggregate, buildProgressEmbed, computeStatuses, expectedFraction, scanMessage, statusTable, type ProgressConfig } from "./status.ts";
import type { Signals } from "./signals.ts";

const md = readFileSync(fileURLToPath(new URL("../../docs/WBS.md", import.meta.url)), "utf8");
const cfg = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../docs/progress.json", import.meta.url)), "utf8"),
) as ProgressConfig;
const wbs = parseWbs(md);
const known = new Set(wbs.wps.map((w) => w.id));
const c = (message: string) => ({ sha: Math.random().toString(16).slice(2), message, author: "t" });

test("커밋 메시지 줄마다 WP ID와 완료 표시를 찾는다", () => {
  assert.deepEqual(scanMessage("W1-4: 홀드 트랜잭션", known), { ids: ["W1-4"], done: [] });
  assert.deepEqual(scanMessage("W1-4: 완료 — 폰 확인\n\nW1-5 준비", known), { ids: ["W1-4", "W1-5"], done: ["W1-4"] });
  assert.deepEqual(scanMessage("Merge branch 'main' into eunseo", known), { ids: [], done: [] });
  assert.deepEqual(scanMessage("w1-10 done", known), { ids: ["W1-10"], done: ["W1-10"] });
});

test("브랜치 30 · 병합 투표 60 · main 80 · 완료 100, 높은 단계가 이긴다", () => {
  const signals: Signals = {
    main: [c("W0-1: 완료 CI 녹색"), c("W0-2: 계약 초안"), c("Merge pull request #3 from team/eunseo")],
    branches: [
      { name: "eunseo", commits: [c("W0-6: Store 인터페이스"), c("W0-2: 계약 타입 import")] },
      { name: "hyungjun", commits: [c("W0-3: WS 서버")], vote: { number: 7, url: "https://github.com/o/r/pull/7" } },
      { name: "junbeom", commits: [] },
    ],
  };
  const st = computeStatuses(wbs, signals, {});
  assert.equal(st.get("W0-1")!.pct, 100);
  assert.equal(st.get("W0-2")!.pct, 80, "main에 있으면 브랜치 커밋보다 높음");
  assert.equal(st.get("W0-6")!.pct, 30);
  assert.equal(st.get("W0-6")!.branch, "eunseo");
  assert.equal(st.get("W0-3")!.pct, 60);
  assert.equal(st.get("W0-3")!.vote!.number, 7);
  assert.equal(st.get("W0-4")!.pct, 0);
});

test("수동 값(docs/progress.json)은 GitHub 값보다 우선한다", () => {
  const st = computeStatuses(wbs, { main: [c("W0-8: 토큰")], branches: [] }, { "w0-8": { pct: 100, note: "팀 합의" }, W0_9: 50 });
  assert.equal(st.get("W0-8")!.pct, 100);
  assert.equal(st.get("W0-8")!.note, "팀 합의");
  assert.equal(st.has("W0_9"), false);
});

test("expectedFraction은 시작 전 0, 마감 후 1, 중간은 직선", () => {
  const w = { start: "2026-12-17T09:00:00+09:00", due: "2026-12-17T21:00:00+09:00" };
  assert.equal(expectedFraction(w, new Date("2026-12-17T08:00:00+09:00")), 0);
  assert.equal(expectedFraction(w, new Date("2026-12-17T15:00:00+09:00")), 0.5);
  assert.equal(expectedFraction(w, new Date("2026-12-18T00:00:00+09:00")), 1);
  assert.equal(expectedFraction(undefined, new Date()), 0);
});

test("파트별 진행률: 공동 작업은 반씩, 선택 WP는 제외, 지연 목록", () => {
  const manual = Object.fromEntries(wbs.wps.filter((w) => w.owners.includes("D")).map((w) => [w.id, 100]));
  const st = computeStatuses(wbs, { main: [], branches: [] }, manual);
  const now = new Date("2026-12-18T20:00:00+09:00"); // CP1 이후
  const agg = aggregate(wbs, st, cfg, now);
  const D = agg.parts.find((p) => p.part.id === "D")!;
  const E = agg.parts.find((p) => p.part.id === "E")!;
  assert.equal(D.actual, 1);
  assert.equal(D.overdue.length, 0);
  assert.ok(E.actual > 0 && E.actual < 1, "W2-10(E·D 공동)만 끝나서 E는 일부만");
  assert.ok(E.overdue.some((l) => l.wp.id === "W0-1"));
  assert.equal(agg.overall.total, 33);
  const C = agg.parts.find((p) => p.part.id === "C")!;
  assert.equal(C.total, 10, "C는 W2-P1(선택)을 빼고 10개 (W2-4 공동 · W2-11 포함)");
});

test("디스코드 embed는 4096자 안이고 파트 5줄이 들어간다", () => {
  const signals: Signals = {
    main: wbs.wps.slice(0, 10).map((w) => c(`${w.id}: ${w.title}`)),
    branches: [{ name: "eunseo", commits: wbs.wps.map((w) => c(`${w.id}: 작업`)) }],
  };
  const st = computeStatuses(wbs, signals, {});
  const now = new Date("2026-12-17T15:00:00+09:00");
  const e = buildProgressEmbed(aggregate(wbs, st, cfg, now), cfg, now, "https://github.com/o/r/branches");
  assert.ok(e.description.length <= 4096);
  for (const id of ["A", "B", "C", "D", "E"]) assert.match(e.description, new RegExp(`^${id} [█░]{12}`, "m"));
  assert.match(e.description, /CP0/);
  assert.match(statusTable(wbs, st), /\| W0-1 \| E \| main 반영 80% \| main 커밋 \|/);
  assert.match(statusTable(wbs, st), /\| W1-4 \| B \| 작업 중 30% \| eunseo 커밋 \|/);
});
