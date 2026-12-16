// WP 상태 판정 · 파트별 진행률 집계 · 디스코드 문구. 네트워크 없이 테스트할 수 있게 순수 함수만 둡니다.
import type { Part, PartId, Wbs, WorkPackage } from "./wbs.ts";
import { findWpIds, shortTitle } from "./wbs.ts";
import type { Signals } from "./signals.ts";

/**
 * 단계와 진행률 — 각자 이름 브랜치에서 일하고, 커밋 메시지에 WP ID를 씁니다 (AGENTS.md).
 *   "W1-4: 홀드 트랜잭션"        → 그 브랜치에 있으면 작업 중, main에 들어가면 main 반영
 *   "W1-4: 완료 — 폰 확인"       → main에 들어가면 완료
 */
export const STAGES = {
  waiting: { label: "대기", pct: 0 },
  working: { label: "작업 중", pct: 30 },
  voting: { label: "병합 투표", pct: 60 },
  merged: { label: "main 반영", pct: 80 },
  done: { label: "완료", pct: 100 },
} as const;

export interface WpStatus {
  id: string;
  pct: number;
  stage: string;
  source: "github" | "manual" | "none";
  branch?: string;
  vote?: { number: number; url: string };
  note?: string;
}

export interface Window {
  start: string;
  due: string;
}

export interface ProgressConfig {
  active?: { from: string; until: string };
  quiet?: { from: string; until: string }[];
  checkpoints?: { id: string; at: string; label: string }[];
  windows?: Record<string, Window>;
  manual?: Record<string, number | { pct: number; note?: string }>;
}

/** 봇이 쉬어야 하면 이유를, 돌아도 되면 undefined (active 기간 밖 · quiet 시간) */
export function pauseReason(cfg: ProgressConfig, now: Date): string | undefined {
  if (!cfg.active) return undefined;
  const t = now.getTime();
  if (t < Date.parse(cfg.active.from) || t > Date.parse(cfg.active.until)) return `active 기간(${cfg.active.from} ~ ${cfg.active.until}) 밖`;
  const q = cfg.quiet?.find((w) => t >= Date.parse(w.from) && t < Date.parse(w.until));
  return q ? `조용한 시간(${q.from} ~ ${q.until})` : undefined;
}

const DONE_RE = /완료|\bdone\b/i;

/** 커밋 메시지 줄마다 WP ID와 완료 표시를 찾습니다 */
export function scanMessage(message: string, known: Set<string>): { ids: string[]; done: string[] } {
  const ids: string[] = [];
  const done: string[] = [];
  for (const line of message.split("\n")) {
    const found = findWpIds(line, known);
    for (const id of found) if (!ids.includes(id)) ids.push(id);
    if (found.length && DONE_RE.test(line)) for (const id of found) if (!done.includes(id)) done.push(id);
  }
  return { ids, done };
}

export function computeStatuses(wbs: Wbs, signals: Signals, manual: ProgressConfig["manual"] = {}): Map<string, WpStatus> {
  const known = new Set(wbs.wps.map((w) => w.id));
  const map = new Map<string, WpStatus>();
  for (const wp of wbs.wps) map.set(wp.id, { id: wp.id, pct: 0, stage: STAGES.waiting.label, source: "none" });
  const raise = (id: string, s: { label: string; pct: number }, extra: Partial<WpStatus> = {}) => {
    const cur = map.get(id);
    if (cur && s.pct > cur.pct) map.set(id, { id, pct: s.pct, stage: s.label, source: "github", ...extra });
  };

  for (const b of signals.branches) {
    const fromName = findWpIds(b.name, known);
    const fromCommits = b.commits.flatMap((c) => scanMessage(c.message, known).ids);
    for (const id of new Set([...fromName, ...fromCommits])) {
      if (b.vote) raise(id, STAGES.voting, { branch: b.name, vote: b.vote });
      else raise(id, STAGES.working, { branch: b.name });
    }
  }
  for (const c of signals.main) {
    const { ids, done } = scanMessage(c.message, known);
    for (const id of ids) raise(id, done.includes(id) ? STAGES.done : STAGES.merged, { branch: "main" });
  }
  // GitHub에 안 보이는 일(UX 명세 · 대본 · 발표자료 · 실기기 확인)은 docs/progress.json의 manual이 우선
  for (const [rawId, v] of Object.entries(manual ?? {})) {
    const id = rawId.toUpperCase();
    if (!known.has(id)) continue;
    const pct = Math.max(0, Math.min(100, typeof v === "number" ? v : v.pct));
    const note = typeof v === "number" ? undefined : v.note;
    map.set(id, { ...map.get(id), id, pct, stage: pct >= 100 ? "완료" : "수동", source: "manual", note });
  }
  return map;
}

export function windowFor(id: string, cfg: ProgressConfig): Window | undefined {
  return cfg.windows?.[id] ?? cfg.windows?.[id.split("-")[0]];
}

/** 일정상 지금쯤 끝났어야 할 비율 (시작 전 0, 마감 후 1, 사이는 직선) */
export function expectedFraction(win: Window | undefined, now: Date): number {
  if (!win) return 0;
  const s = Date.parse(win.start);
  const d = Date.parse(win.due);
  const t = now.getTime();
  if (Number.isNaN(s) || Number.isNaN(d) || t <= s) return 0;
  if (t >= d || d <= s) return 1;
  return (t - s) / (d - s);
}

export interface WpLine {
  wp: WorkPackage;
  st: WpStatus;
  due?: string;
}

export interface PartProgress {
  part: Part;
  actual: number; // 0..1
  expected: number; // 0..1
  active: WpLine[];
  overdue: WpLine[];
  done: number;
  total: number;
}

export interface Aggregate {
  parts: PartProgress[];
  overall: { actual: number; expected: number; done: number; total: number };
}

/** 가중치 = 에이전트 + 사람 시간(WBS 추정). 공동 작업은 담당자 수로 나눔(WBS 2-2와 같은 방식). 선택 WP는 % 계산에서 뺌 */
export function aggregate(wbs: Wbs, statuses: Map<string, WpStatus>, cfg: ProgressConfig, now: Date): Aggregate {
  const acc = new Map<PartId, { w: number; a: number; e: number; active: WpLine[]; overdue: WpLine[]; done: number; total: number }>();
  for (const p of wbs.parts) acc.set(p.id, { w: 0, a: 0, e: 0, active: [], overdue: [], done: 0, total: 0 });
  let W = 0;
  let A = 0;
  let E = 0;
  let done = 0;
  let total = 0;

  for (const wp of wbs.wps) {
    const st = statuses.get(wp.id) ?? { id: wp.id, pct: 0, stage: "대기", source: "none" as const };
    const win = windowFor(wp.id, cfg);
    const frac = st.pct / 100;
    const exp = expectedFraction(win, now);
    const line: WpLine = { wp, st, due: win?.due };
    const late = !wp.optional && win !== undefined && now.getTime() > Date.parse(win.due) && st.pct < 100;
    const weight = Math.max(1, wp.agentMin + wp.humanMin);

    if (!wp.optional) {
      W += weight;
      A += weight * frac;
      E += weight * exp;
      total += 1;
      if (st.pct >= 100) done += 1;
    }
    for (const owner of wp.owners) {
      const a = acc.get(owner);
      if (!a) continue;
      if (!wp.optional) {
        const w = weight / wp.owners.length;
        a.w += w;
        a.a += w * frac;
        a.e += w * exp;
        a.total += 1;
        if (st.pct >= 100) a.done += 1;
      }
      if (st.pct > 0 && st.pct < 100) a.active.push(line);
      if (late) a.overdue.push(line);
    }
  }

  return {
    parts: wbs.parts.map((part) => {
      const a = acc.get(part.id)!;
      return {
        part,
        actual: a.w ? a.a / a.w : 0,
        expected: a.w ? a.e / a.w : 0,
        active: a.active,
        overdue: a.overdue,
        done: a.done,
        total: a.total,
      };
    }),
    overall: { actual: W ? A / W : 0, expected: W ? E / W : 0, done, total },
  };
}

// ── 표시 ────────────────────────────────────────────────────────────

export function bar(frac: number, width = 12): string {
  const n = Math.max(0, Math.min(width, Math.round(frac * width)));
  return "█".repeat(n) + "░".repeat(width - n);
}

const pct = (f: number) => Math.round(f * 100);

export function delta(actual: number, expected: number): string {
  const d = pct(actual) - pct(expected);
  return d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "±0";
}

export function formatKst(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const f = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const g = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return `${g("month")}/${g("day")} ${g("hour")}:${g("minute")}`;
}

export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}시간${m % 60 ? ` ${m % 60}분` : ""}` : `${m}분`;
}

export function nextCheckpoint(cfg: ProgressConfig, now: Date) {
  const list = (cfg.checkpoints ?? [])
    .map((c) => ({ ...c, t: Date.parse(c.at) }))
    .filter((c) => !Number.isNaN(c.t) && c.t > now.getTime())
    .sort((a, b) => a.t - b.t);
  const c = list[0];
  return c ? { id: c.id, label: c.label, at: c.at, minutesLeft: (c.t - now.getTime()) / 60000 } : undefined;
}

function wpLine(l: WpLine, partId: string, withDue: boolean): string {
  const pr = l.st.vote ? ` · [투표 #${l.st.vote.number}](${l.st.vote.url})` : l.st.branch && l.st.branch !== "main" ? ` · \`${l.st.branch}\`` : "";
  const note = l.st.note ? ` · ${l.st.note}` : "";
  const due = withDue && l.due ? ` · 마감 ${formatKst(l.due)}` : "";
  return `\`${l.wp.id}\` ${partId} ${shortTitle(l.wp)} — ${l.st.stage} ${l.st.pct}%${pr}${note}${due}`;
}

function uniqueLines(parts: PartProgress[], pick: (p: PartProgress) => WpLine[], withDue: boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    for (const l of pick(p)) {
      if (seen.has(l.wp.id)) continue;
      seen.add(l.wp.id);
      out.push(wpLine(l, l.wp.owners.join("·"), withDue));
    }
  }
  return out;
}

function capList(lines: string[], maxChars: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (let i = 0; i < lines.length; i++) {
    if (used + lines[i].length + 1 > maxChars) {
      out.push(`… 외 ${lines.length - i}건`);
      break;
    }
    out.push(lines[i]);
    used += lines[i].length + 1;
  }
  return out;
}

export interface Embed {
  title: string;
  description: string;
  color: number;
  footer?: { text: string };
  timestamp?: string;
  url?: string;
}

export function buildProgressEmbed(agg: Aggregate, cfg: ProgressConfig, now: Date, repoUrl?: string): Embed {
  const o = agg.overall;
  const head = [
    `**전체 ${pct(o.actual)}%** · 예정 ${pct(o.expected)}% (${delta(o.actual, o.expected)}) · 완료 ${o.done}/${o.total}`,
  ];
  const cp = nextCheckpoint(cfg, now);
  if (cp) head.push(`다음 체크포인트 **${cp.id} ${cp.label}** · ${formatKst(cp.at)} (${formatDuration(cp.minutesLeft)} 남음)`);

  const rows = agg.parts.map(
    (p) =>
      `${p.part.id} ${bar(p.actual)} ${String(pct(p.actual)).padStart(3)}%  예정 ${String(pct(p.expected)).padStart(3)}  ${delta(p.actual, p.expected).padStart(3)}  ${p.done}/${p.total}`,
  );
  const legend = agg.parts.map((p) => `${p.part.id} ${p.part.name} · ${p.part.role}`).join("  |  ");

  const active = uniqueLines(agg.parts, (p) => p.active, false);
  const overdue = uniqueLines(agg.parts, (p) => p.overdue, true);

  const fixed = [...head, "", "```text", ...rows, "```", legend].join("\n");
  const room = 3900 - fixed.length;
  const sections: string[] = [];
  if (overdue.length) sections.push("", "**⚠ 지연 (마감 지남)**", ...capList(overdue, Math.floor(room * 0.5)));
  if (active.length) sections.push("", "**진행 중**", ...capList(active, Math.floor(room * 0.45)));
  if (!active.length && !overdue.length) sections.push("", "_진행 중인 PR · 브랜치가 아직 없습니다._");

  const d = pct(o.actual) - pct(o.expected);
  const color = o.expected === 0 ? 0x95a5a6 : d >= -5 ? 0x2ecc71 : d >= -15 ? 0xf1c40f : 0xe74c3c;

  return {
    title: `📊 파트별 진행률 · ${formatKst(now)}`,
    description: (fixed + "\n" + sections.join("\n")).slice(0, 4096),
    color,
    url: repoUrl,
    footer: { text: "커밋 메시지의 WP ID 기준 · 브랜치 30 · 병합 투표 60 · main 80 · 'W?-?: 완료' 100 · 수동 값은 docs/progress.json" },
    timestamp: now.toISOString(),
  };
}

/** next-task 에이전트에 넘기는 현재 상태표 */
export function statusTable(wbs: Wbs, statuses: Map<string, WpStatus>): string {
  const lines = ["| WP | 담당 | 상태 | 근거 |", "|---|---|---|---|"];
  for (const wp of wbs.wps) {
    const st = statuses.get(wp.id);
    if (!st) continue;
    const why = st.vote
      ? `병합 투표 #${st.vote.number} (${st.branch})`
      : st.branch
        ? `${st.branch} 커밋`
        : st.source === "manual"
          ? `수동 기록${st.note ? `: ${st.note}` : ""}`
          : "—";
    lines.push(`| ${wp.id}${wp.optional ? " (선택)" : ""} | ${wp.owners.join(" ")} | ${st.stage} ${st.pct}% | ${why} |`);
  }
  return lines.join("\n");
}
