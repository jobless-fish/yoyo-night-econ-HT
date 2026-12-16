// 병합 심사 — 상태 기록 · 투표 판정 · 심사 요청문 · 디스코드 문구. 네트워크 없이 테스트할 수 있는 순수 함수만 둡니다.
import type { CommitInfo, Comparison } from "./github.ts";
import type { Embed } from "./status.ts";
import { formatKst } from "./status.ts";

export interface Member {
  part: string; // A~E
  name: string;
  branch: string;
}

export interface TeamConfig {
  mainBranch: string;
  members: Member[];
  vote: { expireHours: number; remindAfterHours?: number; label: string };
  /** 이 체크포인트(docs/progress.json) 이후에는 시연을 막는 수정만 병합 */
  freezeAfter?: string;
  /** 이 시각 이후에는 심사 · 병합을 하지 않고 열린 투표를 모두 취소 (대회 규정: 07:00 제출 뒤 코드 · 배포 변경 시 실격) */
  mergeUntil?: string;
}

/** 병합 마감 시각이 지났는지 */
export function pastMergeCutoff(team: TeamConfig, now: Date): boolean {
  return Boolean(team.mergeUntil && now.getTime() >= Date.parse(team.mergeUntil));
}

// ── PR 본문에 남기는 상태 ─────────────────────────────────────────────

export type Verdict = "vote" | "hold" | "rejected" | "expired" | "cancelled" | "merged" | "failed";

export interface GateState {
  sha: string;
  verdict: Verdict;
  at: string;
  channelId?: string;
  messageId?: string;
  yes?: number;
  wps?: string[];
  reasons?: string[];
  reminded?: boolean;
}

const MARK = /<!-- merge-gate (\{[\s\S]*?\}) -->/;

export function readState(body: string | null | undefined): GateState | undefined {
  const m = body?.match(MARK);
  if (!m) return undefined;
  try {
    return JSON.parse(m[1]) as GateState;
  } catch {
    return undefined;
  }
}

export function writeState(body: string | null | undefined, state: GateState): string {
  // < > 를 JSON 이스케이프로 바꿔 이유 문구에 --> 가 있어도 HTML 주석이 깨지지 않게 합니다.
  const json = JSON.stringify(state).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  const mark = `<!-- merge-gate ${json} -->`;
  const b = body ?? "";
  return MARK.test(b) ? b.replace(MARK, mark) : `${b.trimEnd()}\n\n${mark}\n`;
}

/**
 * 이 sha를 이미 판단했으면 다시 심사하지 않습니다 (새 커밋이 오면 다시).
 * 만료 · 취소 · 병합 실패는 같은 커밋이라도 다음 정시에 다시 심사합니다.
 */
export function alreadyJudged(state: GateState | undefined, headSha: string): boolean {
  return Boolean(state && state.sha === headSha && ["vote", "hold", "rejected", "merged"].includes(state.verdict));
}

// ── 투표 ─────────────────────────────────────────────────────────────

export interface Voter {
  part?: string;
  id: string;
}

/** "A=1234,B=5678" 또는 "1234,5678" */
export function parseVoters(raw: string | undefined): Voter[] {
  return (raw ?? "")
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const m = t.match(/^([A-Za-z])\s*[=:]\s*(\d{5,})$/);
      return m ? { part: m[1].toUpperCase(), id: m[2] } : { id: t.replace(/\D/g, "") };
    })
    .filter((v) => v.id.length >= 5);
}

export type Decision =
  | { kind: "merge"; yes: Voter[] }
  | { kind: "reject"; by: Voter[] }
  | { kind: "cancel" }
  | { kind: "expire" }
  | { kind: "wait"; yes: Voter[]; missing: Voter[] };

/** 순서: 새 커밋이면 취소 → ❌ 하나라도 있으면 거절 → 전원 ✅면 병합 → 시간 지나면 만료 → 대기 */
export function decide(
  state: GateState,
  headSha: string,
  voters: Voter[],
  yesIds: string[],
  noIds: string[],
  now: Date,
  expireHours: number,
): Decision {
  if (headSha !== state.sha) return { kind: "cancel" };
  const no = voters.filter((v) => noIds.includes(v.id));
  if (no.length) return { kind: "reject", by: no };
  const yes = voters.filter((v) => yesIds.includes(v.id));
  if (voters.length > 0 && yes.length === voters.length) return { kind: "merge", yes };
  if (now.getTime() - Date.parse(state.at) > expireHours * 3600_000) return { kind: "expire" };
  return { kind: "wait", yes, missing: voters.filter((v) => !yesIds.includes(v.id)) };
}

// ── 심사 결과 (에이전트가 쓰는 JSON) ──────────────────────────────────

export interface Review {
  branch: string;
  sha: string;
  verdict: "merge" | "hold";
  summary: string;
  wps: string[];
  risks: string[];
  blockers: string[];
  ask?: string;
}

export function parseReviews(text: string): Review[] {
  const json = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const data = JSON.parse(json) as { reviews?: unknown };
  if (!Array.isArray(data.reviews)) throw new Error("reviews 배열이 없습니다");
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return data.reviews.map((r: Record<string, unknown>) => ({
    branch: String(r.branch ?? ""),
    sha: String(r.sha ?? ""),
    verdict: r.verdict === "merge" ? "merge" : "hold",
    summary: String(r.summary ?? ""),
    wps: arr(r.wps),
    risks: arr(r.risks),
    blockers: arr(r.blockers),
    ask: r.ask ? String(r.ask) : undefined,
  }));
}

/** 병합 판단인데 막는 이유가 적혀 있으면 보류로 고칩니다 */
export function normalizeReview(r: Review): Review {
  return r.verdict === "merge" && r.blockers.length > 0 ? { ...r, verdict: "hold" } : r;
}

// ── 심사 요청문 ──────────────────────────────────────────────────────

export interface Candidate {
  member: Member;
  sha: string;
  cmp: Comparison;
  ci: { state: string; detail: string };
  pr: { number: number; url: string };
}

const firstLine = (m: string) => m.split("\n")[0].slice(0, 120);

export function candidateBlock(c: Candidate, i: number, maxPatch: number): string {
  const files = c.cmp.files
    .slice(0, 60)
    .map((f) => `  - ${f.filename} (${f.status}, +${f.additions} −${f.deletions})`)
    .join("\n");
  let patch = "";
  for (const f of c.cmp.files) {
    if (!f.patch) continue;
    const piece = `--- ${f.filename}\n${f.patch}\n`;
    if (patch.length + piece.length > maxPatch) {
      patch += `… (diff 잘림 — 남은 파일은 git fetch로 확인)\n`;
      break;
    }
    patch += piece;
  }
  return [
    `## 후보 ${i + 1} — ${c.member.part} ${c.member.name} · 브랜치 ${c.member.branch} · head ${c.sha}`,
    `- main보다 ${c.cmp.aheadBy}커밋 앞섬, ${c.cmp.behindBy}커밋 뒤처짐`,
    `- CI: ${c.ci.state} (${c.ci.detail})`,
    `- 커밋:`,
    ...c.cmp.commits.slice(-30).map((x: CommitInfo) => `  - ${x.sha.slice(0, 7)} ${firstLine(x.message)}`),
    `- 바뀐 파일:`,
    files || "  - (없음)",
    "",
    "```diff",
    patch.replace(/```/g, "'''") || "(diff 없음)",
    "```",
  ].join("\n");
}

export const REVIEW_FILE = "merge-review.json";

export const JUDGE_RUBRIC = `# merge-review.json 채점 기준 (처음 쓰는 기준 — 팀이 다듬을 것)
- /mnt/session/outputs/merge-review.json 한 파일이고, JSON.parse가 되는 순수 JSON이다(코드 블록 · 주석 없음).
- 최상위는 {"reviews": [...]}이고, 설명에 준 후보 브랜치마다 정확히 1개씩 있다. branch · sha는 설명에 준 값 그대로다.
- 각 항목: verdict는 "merge" 또는 "hold", summary는 한국어 2~4문장(무엇이 들어가는지 · main에 넣어도 되는 이유 또는 막는 이유), wps는 커밋 · diff에서 확인한 WP ID 배열, risks는 병합해도 되지만 투표자가 알아야 할 점(없으면 []), blockers는 병합을 막는 이유(merge면 반드시 []), ask는 hold일 때 브랜치 주인이 할 일 한 줄.
- blockers는 diff의 파일 · 줄을 근거로 든다. 근거 없이 막지 않는다. 미완성 기능이라도 main을 깨지 않고 다른 사람 작업을 막지 않으면 merge다.
- AGENTS.md의 '하지 말 것'(추천 점수를 응답 · 화면 · 로그로 내보냄, 혜택 기준선 밖 · 주류 혜택 저장, 성인 인증 없는 주점 노출, 손님 과금, 비밀값 커밋, 남의 폴더 수정, 계약 무단 변경, 기존 마이그레이션 수정)을 어기는 diff는 hold다.
- 비밀값 · 토큰 · @멘션이 없다.
`;

export function buildJudgeDescription(
  repo: string,
  mainBranch: string,
  candidates: Candidate[],
  now: Date,
  opts: { freeze?: string; checkpoint?: string; totalPatch?: number } = {},
): string {
  const total = opts.totalPatch ?? 120_000;
  const per = Math.max(4_000, Math.min(30_000, Math.floor(total / Math.max(1, candidates.length))));
  return [
    `팀 요요의 저장소 ${repo}에서 각자 역할 브랜치를 ${mainBranch}에 병합해도 되는지 심사하세요. 결과는 /mnt/session/outputs/${REVIEW_FILE}에 씁니다.`,
    `"merge"로 판단한 브랜치는 디스코드에 병합 투표가 올라가고, 팀원 전원이 ✅를 누르면 자동으로 병합됩니다. "hold"는 브랜치 주인에게 할 일을 알려 줍니다.`,
    "",
    `- 지금 시각: ${formatKst(now)} (KST)${opts.checkpoint ? ` · 다음 체크포인트 ${opts.checkpoint}` : ""}`,
    `- /workspace/repo에는 ${mainBranch}가 체크아웃되어 있습니다. 브랜치 전체를 보려면 \`git fetch origin <브랜치>\` 후 \`git diff ${mainBranch}...FETCH_HEAD\`를 쓰세요. fetch가 안 되면 아래 diff만으로 판단합니다.`,
    opts.freeze
      ? `- ⚠ ${opts.freeze} 이후 동결 기간입니다. 시연을 막는 버그 수정 · 시연 데이터 · 문서만 merge, 새 기능 · 리팩터링은 hold.`
      : "- 동결 전입니다. 미완성이라도 main을 깨지 않으면 자주 병합하는 편이 충돌을 줄입니다.",
    "",
    "후보마다 CI 결과와 충돌 여부는 봇이 먼저 확인했습니다(CI 실패 · 충돌 브랜치는 여기 오지 않음).",
    "",
    ...candidates.map((c, i) => candidateBlock(c, i, per)),
  ].join("\n");
}

// ── 디스코드 문구 ────────────────────────────────────────────────────

const CI_LABEL: Record<string, string> = { success: "통과", failure: "실패", pending: "진행 중", none: "없음" };
export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const who = (v: Voter, team: Member[]) => {
  const m = team.find((t) => t.part === v.part);
  return m ? `${m.part} ${m.name}` : `<@${v.id}>`;
};

export function voteEmbed(c: Candidate, r: Review, voters: Voter[], expireAt: Date, team: Member[]): Embed {
  const commits = c.cmp.commits
    .slice(-8)
    .map((x) => `\`${x.sha.slice(0, 7)}\` ${clip(firstLine(x.message), 70)}`)
    .join("\n");
  const lines = [
    clip(r.summary, 600),
    "",
    `**WP** ${r.wps.length ? r.wps.join(" · ") : "—"} · **CI** ${CI_LABEL[c.ci.state] ?? c.ci.state} · main보다 ${c.cmp.aheadBy}커밋 앞섬 · 파일 ${c.cmp.files.length}개`,
    r.risks.length ? `**확인할 점**\n${r.risks.slice(0, 5).map((x) => `- ${clip(x, 160)}`).join("\n")}` : "",
    `**커밋**\n${commits}`,
    "",
    `${voters.length}명 모두 ✅면 병합 · ❌ 하나면 취소 · 새 커밋이 오면 취소 · ${formatKst(expireAt)} 만료`,
    `투표: ${voters.map((v) => who(v, team)).join(", ")}`,
  ].filter((x) => x !== "");
  return {
    title: clip(`🔀 병합 투표 · ${c.member.part} ${c.member.name} · ${c.member.branch} → main`, 256),
    description: clip(lines.join("\n"), 4000),
    color: 0x5865f2,
    url: c.pr.url,
    footer: { text: `${c.sha.slice(0, 7)} · PR #${c.pr.number} · 판단: 병합 심사 에이전트` },
  };
}

export function resultEmbed(base: Embed | undefined, title: string, line: string, color: number): Embed {
  return {
    title: clip(title, 256),
    description: clip(`${line}\n\n${base?.description ?? ""}`, 4000),
    color,
    url: base?.url,
    footer: base?.footer,
  };
}

export interface JudgeLine {
  member: Member;
  status: string;
  /** 브랜치 주인을 디스코드에서 부를지 (보류 등) */
  mention?: boolean;
}

export function summaryText(lines: JudgeLine[], now: Date): string {
  return [`**🔀 병합 판단 · ${formatKst(now)}**`, ...lines.map((l) => `- ${l.member.part} ${l.member.name} \`${l.member.branch}\` — ${l.status}`)].join("\n");
}
