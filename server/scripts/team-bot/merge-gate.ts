// 병합 심사 봇 — 각자 역할 브랜치를 main에 넣을지 판단하고, 디스코드 투표에서 전원 ✅면 병합합니다.
//
//   judge (매시)   먼저 tally를 돈 뒤, 브랜치마다 main과 비교 → CI · 충돌은 봇이 먼저 거름
//                  → 남은 후보를 Managed Agent 세션 하나가 심사 → "merge"면 디스코드 투표, "hold"면 PR에 할 일
//   tally (10분)   투표 중인 PR(라벨 merge-vote)의 ✅ · ❌를 세서 전원 ✅면 병합, ❌ 하나 · 새 커밋 · 만료면 취소
//
// 상태는 봇이 만든 PR("[병합] A 프론트 담당 · a-frontend → main") 본문 맨 끝의 <!-- merge-gate {...} --> 주석에 둡니다.
//
// 필요한 환경 변수
//   GITHUB_TOKEN              Actions 기본 토큰 (contents · pull-requests: write)
//   GITHUB_REPOSITORY         owner/repo (Actions가 채움)
//   DISCORD_BOT_TOKEN         Secrets — 투표 메시지 · 반응 읽기 (없으면 아무것도 하지 않고 끝냄)
//   DISCORD_VOTE_CHANNEL_ID   Variables — 투표를 올릴 채널 ID
//   MERGE_VOTERS              Variables — "A=디스코드ID,B=…,E=…" (전원 ✅여야 병합)
//   judge만: ANTHROPIC_API_KEY · MERGE_JUDGE_AGENT_ID · BOT_ENVIRONMENT_ID · BOT_REPO_TOKEN
// 선택
//   MERGE_BUDGET_CENTS (기본 400) · DEADLINE_MINUTES (기본 20) · CI_IGNORE (기본 next-task,merge-gate,progress)
//   NEXT_TASK_AFTER_MERGE=off  병합 뒤 다음 작업 봇(next-task.yml)을 main으로 깨우지 않음
//   FORCE=1  active 기간 · 조용한 시간 무시      FORCE_BRANCH=a-frontend  같은 커밋이어도 그 브랜치를 다시 심사
//   DRY_RUN=1  GitHub · 디스코드에 쓰지 않고, 에이전트도 부르지 않고 할 일만 출력
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addLabel,
  ciState,
  comment,
  compare,
  createPull,
  dispatchWorkflow,
  getPull,
  GitHubError,
  listBranches,
  listPulls,
  mergePull,
  removeLabel,
  updatePull,
  type PullInfo,
} from "./github.ts";
import { DiscordBot, DiscordError, NO, YES } from "./discord-bot.ts";
import {
  alreadyJudged,
  buildJudgeDescription,
  clip,
  decide,
  JUDGE_RUBRIC,
  normalizeReview,
  parseReviews,
  pastMergeCutoff,
  parseVoters,
  readState,
  resultEmbed,
  REVIEW_FILE,
  summaryText,
  voteEmbed,
  writeState,
  type Candidate,
  type GateState,
  type JudgeLine,
  type Member,
  type Review,
  type TeamConfig,
  type Voter,
} from "./gate.ts";
import { formatDuration, formatKst, nextCheckpoint, pauseReason, type Embed, type ProgressConfig } from "./status.ts";
import { asyncToolsSetting, budget, createSession, interruptOnSignal, readOutput, runSession, traceUrl } from "./session.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = process.env.GITHUB_WORKSPACE ?? resolve(here, "../..");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface Ctx {
  repo: string;
  token: string;
  team: TeamConfig;
  voters: Voter[];
  bot?: DiscordBot;
  channelId: string;
  now: Date;
  dryRun: boolean;
  ciIgnore: string[];
  log: (msg: string) => void;
  /** 병합 가능 여부(mergeable)를 다시 물을 때 기다리는 시간 — 테스트에서 0 */
  pollMs?: number;
  /** 병합 직후 할 일 (다음 작업 봇 깨우기) */
  afterMerge?: (branch: string) => Promise<void>;
}

const ownerOf = (ctx: Ctx, branch: string): Member | undefined => ctx.team.members.find((m) => m.branch === branch);
const voterOf = (ctx: Ctx, m: Member | undefined): Voter | undefined => (m ? ctx.voters.find((v) => v.part === m.part) : undefined);
const mention = (v: Voter | undefined) => (v ? `<@${v.id}>` : "");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ── 집계 (10분마다) ──────────────────────────────────────────────────

export async function tally(ctx: Ctx): Promise<string[]> {
  const label = ctx.team.vote.label;
  const open = (await listPulls(ctx.repo, ctx.token, 1, "open")).filter((p) => p.labels.includes(label));
  const out: string[] = [];
  for (const p of open) {
    try {
      out.push(await tallyOne(ctx, p.number));
    } catch (e) {
      out.push(`#${p.number} 집계 실패: ${errText(e)}`);
    }
  }
  for (const line of out) ctx.log(line);
  return out;
}

async function tallyOne(ctx: Ctx, n: number): Promise<string> {
  const pr = await getPull(ctx.repo, ctx.token, n);
  const state = readState(pr.body);
  if (!state || state.verdict !== "vote" || !state.channelId || !state.messageId) {
    if (!ctx.dryRun) await removeLabel(ctx.repo, ctx.token, n, ctx.team.vote.label);
    return `#${n} 투표 기록이 없어 라벨만 뗌`;
  }
  if (pastMergeCutoff(ctx.team, ctx.now)) {
    if (ctx.dryRun) return `#${n} 병합 마감이 지나 취소할 차례 (DRY_RUN)`;
    await finish(ctx, pr, state, { verdict: "cancelled", reasons: ["병합 마감 시각 지남"] }, {
      title: `⛔ 병합 마감 · ${pr.headRef}`,
      line: `**병합 마감(${formatKst(ctx.team.mergeUntil!)})이 지나 병합하지 않습니다.** 제출 뒤 코드 · 배포를 바꾸면 실격입니다.`,
      color: 0x8b949e,
      reply: `⛔ 병합 마감이 지나 \`${pr.headRef}\` 투표를 취소했습니다. 꼭 필요한 수정이면 B · E가 직접 판단하세요.`,
      comment: `⛔ 병합 마감(${formatKst(ctx.team.mergeUntil!)})이 지나 투표를 취소했습니다.`,
    });
    return `#${n} 병합 마감 — 투표 취소`;
  }
  if (!ctx.bot) return `#${n} 디스코드 봇이 없어 집계하지 못함`;

  let yes: string[];
  let no: string[];
  try {
    [yes, no] = await Promise.all([
      ctx.bot.reactionUsers(state.channelId, state.messageId, YES),
      ctx.bot.reactionUsers(state.channelId, state.messageId, NO),
    ]);
  } catch (e) {
    if (e instanceof DiscordError && e.status === 404) {
      await finish(ctx, pr, state, { verdict: "cancelled", reasons: ["투표 메시지가 지워짐"] }, undefined);
      return `#${n} 투표 메시지가 없어 취소`;
    }
    throw e;
  }

  const owner = ownerOf(ctx, pr.headRef);
  const who = owner ? `${owner.part} ${owner.name} · ${pr.headRef}` : pr.headRef;
  const d = decide(state, pr.headSha, ctx.voters, yes, no, ctx.now, ctx.team.vote.expireHours);
  const main = ctx.team.mainBranch;

  switch (d.kind) {
    case "wait": {
      const remindAfter = ctx.team.vote.remindAfterHours ?? 1;
      const age = (ctx.now.getTime() - Date.parse(state.at)) / 3600_000;
      if (!state.reminded && age >= remindAfter && d.missing.length && !ctx.dryRun) {
        await ctx.bot.reply(
          state.channelId,
          state.messageId,
          `⏳ \`${pr.headRef}\` 병합 투표 — 아직 ${d.missing.map(mention).join(" ")} (✅ ${d.yes.length}/${ctx.voters.length})`,
          d.missing.map((v) => v.id),
        );
        await updatePull(ctx.repo, ctx.token, n, { body: writeState(pr.body, { ...state, yes: d.yes.length, reminded: true }) });
      }
      return `#${n} ${who} 대기 ✅ ${d.yes.length}/${ctx.voters.length}`;
    }
    case "merge": {
      const wps = state.wps?.length ? ` (${state.wps.join(", ")})` : "";
      const title = `병합: ${pr.headRef} → ${main}${wps} · 투표 ${d.yes.length}/${ctx.voters.length}`;
      const message = `PR #${n} ${pr.url}\n찬성: ${d.yes.map((v) => v.part ?? v.id).join(" ")}\n병합 심사 봇이 디스코드 투표 결과로 병합했습니다.`;
      if (ctx.dryRun) return `#${n} ${who} 전원 ✅ — 병합할 차례 (DRY_RUN)`;
      try {
        const r = await mergePull(ctx.repo, ctx.token, n, state.sha, title, message);
        await finish(ctx, pr, state, { verdict: "merged", yes: d.yes.length }, {
          title: `✅ 병합됨 · ${who} → ${main}`,
          line: `**전원 ✅ — ${main}에 병합했습니다** · \`${r.sha.slice(0, 7)}\``,
          color: 0x2ea043,
          reply: `✅ \`${pr.headRef}\` → \`${main}\` 병합 완료 (\`${r.sha.slice(0, 7)}\`). 다른 브랜치는 \`git merge ${main}\`로 받아 두세요.`,
          comment: `✅ 디스코드 투표 전원 찬성으로 병합했습니다 (${d.yes.length}/${ctx.voters.length}).`,
        });
        await ctx.afterMerge?.(pr.headRef).catch((e) => ctx.log(`병합 뒤 작업 실패: ${errText(e)}`));
        return `#${n} ${who} 병합 완료`;
      } catch (e) {
        if (!(e instanceof GitHubError) || ![403, 405, 409, 422].includes(e.status)) throw e;
        const why =
          e.status === 409
            ? "투표 뒤 새 커밋이 들어옴"
            : /workflow/i.test(e.message)
              ? "워크플로 파일(.github/workflows)을 바꾸는 병합은 기본 토큰으로 할 수 없음 — MERGE_TOKEN을 넣거나 사람이 병합"
              : "GitHub가 병합을 거절함(충돌 · 보호 규칙 · 필수 체크)";
        await finish(ctx, pr, state, { verdict: "failed", reasons: [why] }, {
          title: `⚠ 병합 실패 · ${who}`,
          line: `**전원 ✅였지만 병합하지 못했습니다** — ${why}. 다음 정시에 다시 심사합니다.`,
          color: 0xd29922,
          reply: `⚠ \`${pr.headRef}\` 병합 실패 — ${why}. ${mention(voterOf(ctx, owner))} 확인해 주세요.`,
          mentions: [voterOf(ctx, owner)?.id],
          comment: `⚠ 병합 실패 — ${why}\n\n\`\`\`\n${clip(e.message, 500)}\n\`\`\``,
        });
        return `#${n} ${who} 병합 실패 (${e.status})`;
      }
    }
    case "reject": {
      const by = d.by.map((v) => v.part ?? v.id).join(", ");
      if (ctx.dryRun) return `#${n} ${who} ❌ ${by} — 취소할 차례 (DRY_RUN)`;
      await finish(ctx, pr, state, { verdict: "rejected", reasons: [`❌ ${by}`] }, {
        title: `❌ 투표 취소 · ${who}`,
        line: `**❌ ${by} — 병합하지 않습니다.** 고친 뒤 새 커밋을 push하면 다음 정시에 다시 심사합니다.`,
        color: 0xcf222e,
        reply: `❌ \`${pr.headRef}\` 병합 투표 취소 (반대: ${d.by.map(mention).join(" ")}). ${mention(voterOf(ctx, owner))} 이유를 스레드에 남겨 주세요.`,
        mentions: [voterOf(ctx, owner)?.id],
        comment: `❌ 디스코드 투표에서 반대(${by})가 나와 병합하지 않습니다. 새 커밋을 push하면 다시 심사합니다.`,
      });
      return `#${n} ${who} 반대로 취소`;
    }
    case "cancel": {
      if (ctx.dryRun) return `#${n} ${who} 새 커밋 — 취소할 차례 (DRY_RUN)`;
      await finish(ctx, pr, state, { verdict: "cancelled", reasons: ["투표 뒤 새 커밋"] }, {
        title: `↻ 투표 취소 · ${who}`,
        line: `**투표 뒤 새 커밋이 들어와 취소했습니다.** 다음 정시에 새 커밋으로 다시 심사합니다.`,
        color: 0x8b949e,
        reply: `↻ \`${pr.headRef}\`에 새 커밋이 들어와 투표를 취소했습니다. 다음 정시에 다시 심사합니다.`,
      });
      return `#${n} ${who} 새 커밋으로 취소`;
    }
    case "expire": {
      if (ctx.dryRun) return `#${n} ${who} 만료 (DRY_RUN)`;
      await finish(ctx, pr, state, { verdict: "expired" }, {
        title: `⌛ 투표 만료 · ${who}`,
        line: `**${ctx.team.vote.expireHours}시간 안에 전원 ✅가 모이지 않아 만료됐습니다.** 다음 정시에 다시 심사합니다.`,
        color: 0x8b949e,
      });
      return `#${n} ${who} 만료`;
    }
  }
}

interface Finish {
  title: string;
  line: string;
  color: number;
  reply?: string;
  mentions?: (string | undefined)[];
  comment?: string;
}

/** PR 기록을 먼저 고치고(기준), 그다음 디스코드 메시지 · 답글 · PR 댓글 */
async function finish(ctx: Ctx, pr: PullInfo, state: GateState, next: Partial<GateState>, f: Finish | undefined): Promise<void> {
  const updated: GateState = { ...state, ...next, at: ctx.now.toISOString() };
  await updatePull(ctx.repo, ctx.token, pr.number, { body: writeState(pr.body, updated) });
  await removeLabel(ctx.repo, ctx.token, pr.number, ctx.team.vote.label);
  if (!f) return;
  if (ctx.bot && state.channelId && state.messageId) {
    try {
      const msg = await ctx.bot.get(state.channelId, state.messageId);
      await ctx.bot.edit(state.channelId, state.messageId, {
        embeds: [resultEmbed(msg.embeds?.[0] as Embed | undefined, f.title, f.line, f.color)],
      });
    } catch (e) {
      ctx.log(`디스코드 메시지 수정 실패: ${errText(e)}`);
    }
    if (f.reply) {
      const ids = (f.mentions ?? []).filter((x): x is string => Boolean(x));
      await ctx.bot.reply(state.channelId, state.messageId, f.reply, ids).catch((e) => ctx.log(`디스코드 답글 실패: ${errText(e)}`));
    }
  }
  if (f.comment) await comment(ctx.repo, ctx.token, pr.number, f.comment);
}

// ── 심사 (매시) ──────────────────────────────────────────────────────

export type Reviewer = (candidates: Candidate[], description: string) => Promise<Review[]>;

export interface JudgeOptions {
  cfg: ProgressConfig;
  review: Reviewer;
  forceBranch?: string;
}

const VERDICT_LABEL: Record<string, string> = {
  vote: "투표 중",
  hold: "보류",
  rejected: "반대로 취소됨",
  merged: "병합됨",
};

export async function judge(ctx: Ctx, opts: JudgeOptions): Promise<JudgeLine[]> {
  const main = ctx.team.mainBranch;
  if (pastMergeCutoff(ctx.team, ctx.now)) {
    ctx.log(`병합 마감(${ctx.team.mergeUntil})이 지나 심사하지 않습니다.`);
    return [];
  }
  const branches = await listBranches(ctx.repo, ctx.token);
  const mainHead = branches.find((b) => b.name === main);
  if (!mainHead) {
    ctx.log(`${main} 브랜치가 없어 심사하지 않습니다. 첫 커밋을 ${main}에 올려 주세요.`);
    return [];
  }
  const open = await listPulls(ctx.repo, ctx.token, 1, "open");
  const lines: JudgeLine[] = [];
  const candidates: Candidate[] = [];
  let changed = 0;

  for (const m of ctx.team.members) {
    try {
      const b = branches.find((x) => x.name === m.branch);
      if (!b) {
        lines.push({ member: m, status: "브랜치 없음 (docs/team.json 이름 확인)" });
        continue;
      }
      const cmp = await compare(ctx.repo, ctx.token, main, m.branch);
      if (!cmp || cmp.aheadBy === 0) {
        lines.push({ member: m, status: `${main}에 넣을 새 커밋 없음` });
        continue;
      }
      let pr: PullInfo | undefined = open.find((p) => p.headRef === m.branch);
      const state = readState(pr?.body);
      if (state?.verdict === "vote" && state.sha === b.sha) {
        lines.push({ member: m, status: `투표 중 (${pr ? `#${pr.number}` : "?"})` });
        continue;
      }
      if (alreadyJudged(state, b.sha) && opts.forceBranch !== m.branch) {
        lines.push({ member: m, status: `${VERDICT_LABEL[state!.verdict] ?? state!.verdict} · 새 커밋 기다림` });
        continue;
      }
      const ci = await ciState(ctx.repo, ctx.token, b.sha, ctx.ciIgnore);
      if (ci.state === "pending") {
        lines.push({ member: m, status: `CI 진행 중 (${clip(ci.detail, 80)}) — 다음 정시에` });
        continue;
      }

      if (ctx.dryRun) {
        lines.push({ member: m, status: `심사 후보 · ${cmp.aheadBy}커밋 · CI ${ci.state}${pr ? ` · PR #${pr.number}` : " · PR 새로 만들 차례"}` });
        candidates.push({ member: m, sha: b.sha, cmp, ci, pr: { number: pr?.number ?? 0, url: pr?.url ?? "" } });
        continue;
      }

      if (!pr) {
        pr = await createPull(ctx.repo, ctx.token, {
          title: `[병합] ${m.part} ${m.name} · ${m.branch} → ${main}`,
          head: m.branch,
          base: main,
          body: [
            `${m.part} ${m.name}의 브랜치 \`${m.branch}\`를 \`${main}\`에 넣기 위한 PR입니다. 병합 심사 봇이 만들고 관리합니다.`,
            "",
            "- 매시 정각 봇이 심사 → '병합' 판단이면 디스코드에 ✅ · ❌ 투표",
            "- 전원 ✅면 봇이 병합, ❌ 하나 · 새 커밋 · 만료면 취소",
            "- 이 PR은 닫지 말고 브랜치에 계속 push하세요. 병합된 뒤에는 다음 커밋 때 새 PR이 열립니다.",
          ].join("\n"),
        });
      }

      const mergeable = await waitMergeable(ctx, pr.number);
      const blockers: string[] = [];
      if (ci.state === "failure") blockers.push(`CI 실패: ${clip(ci.detail, 200)}`);
      if (mergeable === false) blockers.push(`${main}과 충돌 — 내 브랜치에서 \`git merge ${main}\`로 충돌을 풀고 push`);
      if (blockers.length) {
        await hold(ctx, pr, m, b.sha, { summary: "봇 사전 점검에서 막혔습니다.", blockers, wps: [], ask: blockers[0] });
        lines.push({ member: m, status: `🟡 보류 — ${clip(blockers.join(" · "), 160)}`, mention: true });
        changed++;
        continue;
      }
      candidates.push({ member: m, sha: b.sha, cmp, ci, pr: { number: pr.number, url: pr.url } });
    } catch (e) {
      lines.push({ member: m, status: `⚠ 오류 — ${clip(errText(e), 160)}`, mention: true });
      changed++;
    }
  }

  if (candidates.length) {
    const cp = nextCheckpoint(opts.cfg, ctx.now);
    const freezeCp = opts.cfg.checkpoints?.find((c) => c.id === ctx.team.freezeAfter);
    const freeze = freezeCp && ctx.now.getTime() >= Date.parse(freezeCp.at) ? `${freezeCp.id} ${freezeCp.label}(${formatKst(freezeCp.at)})` : undefined;
    const description = buildJudgeDescription(ctx.repo, main, candidates, ctx.now, {
      freeze,
      checkpoint: cp ? `${cp.id} ${cp.label} · ${formatKst(cp.at)} (${formatDuration(cp.minutesLeft)} 남음)` : undefined,
    });

    if (ctx.dryRun) {
      ctx.log(`── 심사 요청 (${description.length}자) ──\n${description.slice(0, 4000)}${description.length > 4000 ? "\n…" : ""}`);
    } else {
      let reviews: Review[] = [];
      let failure: string | undefined;
      try {
        reviews = await opts.review(candidates, description);
      } catch (e) {
        failure = errText(e);
      }
      for (const c of candidates) {
        try {
          const found = reviews.find((r) => r.branch === c.member.branch);
          if (!found) {
            lines.push({ member: c.member, status: `⚠ 심사 결과 없음${failure ? ` (${clip(failure, 120)})` : ""} — 다음 정시에 다시` });
            changed++;
            continue;
          }
          const r = normalizeReview({ ...found, sha: c.sha });
          const pr = (await getPull(ctx.repo, ctx.token, c.pr.number)) as PullInfo;
          if (pr.headSha !== c.sha) {
            lines.push({ member: c.member, status: "심사 중 새 커밋 — 다음 정시에 다시" });
            continue;
          }
          if (r.verdict === "hold") {
            await hold(ctx, pr, c.member, c.sha, r);
            lines.push({ member: c.member, status: `🟡 보류 — ${clip(r.blockers.join(" · ") || r.summary, 160)}`, mention: true });
          } else {
            await startVote(ctx, pr, c, r);
            lines.push({ member: c.member, status: `🔀 투표 시작 (#${pr.number})` });
          }
          changed++;
        } catch (e) {
          lines.push({ member: c.member, status: `⚠ 오류 — ${clip(errText(e), 160)}` });
          changed++;
        }
      }
    }
  }

  for (const l of lines) ctx.log(`${l.member.part} ${l.member.branch}: ${l.status}`);
  if (changed && ctx.bot && !ctx.dryRun) {
    const ids = lines.filter((l) => l.mention).map((l) => voterOf(ctx, l.member)?.id).filter((x): x is string => Boolean(x));
    const text = summaryText(
      lines.map((l) => (l.mention ? { ...l, status: `${l.status} ${mention(voterOf(ctx, l.member))}` } : l)),
      ctx.now,
    );
    await ctx.bot.send(ctx.channelId, { content: clip(text, 1900), allowed_mentions: { users: ids } });
  }
  return lines;
}

async function waitMergeable(ctx: Ctx, n: number): Promise<boolean | null> {
  // GitHub는 mergeable을 뒤에서 계산해서 처음에는 null일 수 있습니다.
  for (let i = 0; i < 5; i++) {
    const p = await getPull(ctx.repo, ctx.token, n);
    if (p.mergeable !== null) return p.mergeable;
    await sleep(ctx.pollMs ?? 2000);
  }
  return null;
}

async function hold(ctx: Ctx, pr: PullInfo, m: Member, sha: string, r: Pick<Review, "summary" | "blockers" | "wps" | "ask">): Promise<void> {
  const state: GateState = { sha, verdict: "hold", at: ctx.now.toISOString(), wps: r.wps, reasons: r.blockers };
  await updatePull(ctx.repo, ctx.token, pr.number, { body: writeState(pr.body, state) });
  await removeLabel(ctx.repo, ctx.token, pr.number, ctx.team.vote.label);
  await comment(
    ctx.repo,
    ctx.token,
    pr.number,
    [
      `🟡 **보류** · \`${sha.slice(0, 7)}\` · ${formatKst(ctx.now)}`,
      "",
      r.summary,
      "",
      ...r.blockers.map((b) => `- ${b}`),
      r.ask ? `\n**할 일** ${r.ask}` : "",
      "",
      `고친 뒤 \`${m.branch}\`에 push하면 다음 정시에 다시 심사합니다.`,
    ].join("\n"),
  );
}

async function startVote(ctx: Ctx, pr: PullInfo, c: Candidate, r: Review): Promise<void> {
  if (!ctx.bot) throw new Error("디스코드 봇이 없어 투표를 올릴 수 없습니다.");
  const expireAt = new Date(ctx.now.getTime() + ctx.team.vote.expireHours * 3600_000);
  const msg = await ctx.bot.send(ctx.channelId, {
    content: `${ctx.voters.map(mention).join(" ")} 병합 투표 — 확인하고 ✅ 찬성 · ❌ 반대를 눌러 주세요.`,
    embeds: [voteEmbed(c, r, ctx.voters, expireAt, ctx.team.members)],
    allowed_mentions: { users: ctx.voters.map((v) => v.id) },
  });
  await ctx.bot.react(ctx.channelId, msg.id, YES);
  await ctx.bot.react(ctx.channelId, msg.id, NO);
  const state: GateState = { sha: c.sha, verdict: "vote", at: ctx.now.toISOString(), channelId: ctx.channelId, messageId: msg.id, wps: r.wps, yes: 0 };
  await updatePull(ctx.repo, ctx.token, pr.number, { body: writeState(pr.body, state) });
  await addLabel(ctx.repo, ctx.token, pr.number, ctx.team.vote.label);
  await comment(
    ctx.repo,
    ctx.token,
    pr.number,
    [
      `🔀 **병합 투표 시작** · \`${c.sha.slice(0, 7)}\` · ${formatKst(ctx.now)} (만료 ${formatKst(expireAt)})`,
      "",
      r.summary,
      r.risks.length ? `\n**확인할 점**\n${r.risks.map((x) => `- ${x}`).join("\n")}` : "",
      "",
      "디스코드에서 전원 ✅면 병합합니다. 그 전에 이 브랜치에 새 커밋을 push하면 투표가 취소됩니다.",
    ].join("\n"),
  );
}

// ── 에이전트 심사 ────────────────────────────────────────────────────

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`환경 변수 ${k}가 없습니다.`);
  return v;
};

export function agentReviewer(repo: string, mainSha: () => string): Reviewer {
  return async (candidates, description) => {
    const client = new Anthropic();
    const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
    const session = await createSession(client, {
      agent: need("MERGE_JUDGE_AGENT_ID"),
      environment_id: need("BOT_ENVIRONMENT_ID"),
      title: clip(`merge-judge · ${candidates.map((c) => c.member.branch).join(", ")}`, 200),
      resources: [
        {
          type: "github_repository",
          url: `${server}/${repo}`,
          authorization_token: need("BOT_REPO_TOKEN"),
          checkout: { type: "commit", sha: mainSha() },
          mount_path: "/workspace/repo",
        },
      ],
      async_tools: asyncToolsSetting(),
      budget: budget(process.env.MERGE_BUDGET_CENTS || "400"),
      metadata: { kind: "merge-judge", branches: clip(candidates.map((c) => c.member.branch).join(","), 500) },
      initial_events: [
        {
          type: "user.define_outcome",
          description,
          rubric: { type: "text", content: JUDGE_RUBRIC },
          max_iterations: 1,
        },
      ],
    });
    console.log(`심사 세션 ${session.id}\n기록: ${traceUrl(session.id)}`);
    const interrupt = interruptOnSignal(client, session.id);
    const deadline = Date.now() + Number(process.env.DEADLINE_MINUTES || "20") * 60_000;
    const result = await runSession(client, session.id, deadline);
    if (result.stopReason === "deadline") await interrupt();
    console.log(`종료 ${result.stopReason} · outcome ${result.outcome ?? "없음"}${result.costUsd ? ` · 약 $${Number(result.costUsd).toFixed(2)}` : ""}`);
    const text = (await readOutput(client, session.id, REVIEW_FILE).catch(() => undefined)) ?? result.lastAgentText;
    if (!text.trim()) throw new Error(`심사 결과 파일이 없습니다 (${result.stopReason}${result.errors.length ? `: ${result.errors.at(-1)}` : ""})`);
    return parseReviews(text);
  };
}

// ── 실행 ─────────────────────────────────────────────────────────────

function readJson<T>(rel: string, fallback: T): T {
  const p = resolve(root, rel);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : fallback;
}

async function main() {
  const mode = (process.argv[2] ?? process.env.MODE ?? "tally").toLowerCase();
  if (mode !== "judge" && mode !== "tally") throw new Error(`모드는 judge 또는 tally입니다: ${mode}`);
  const dryRun = Boolean(process.env.DRY_RUN);
  const now = process.env.MERGE_NOW ? new Date(process.env.MERGE_NOW) : new Date();
  const team = readJson<TeamConfig | undefined>("docs/team.json", undefined);
  if (!team) throw new Error("docs/team.json이 없습니다.");
  const cfg = readJson<ProgressConfig>("docs/progress.json", {});

  const botToken = process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.DISCORD_VOTE_CHANNEL_ID ?? "";
  const voters = parseVoters(process.env.MERGE_VOTERS);
  if (!dryRun && (!botToken || !channelId || voters.length === 0)) {
    console.log("DISCORD_BOT_TOKEN · DISCORD_VOTE_CHANNEL_ID · MERGE_VOTERS가 아직 없어 병합 심사를 건너뜁니다 (docs/team-bot-setup.md).");
    return;
  }
  if (voters.length && voters.length !== team.members.length) {
    console.warn(`MERGE_VOTERS ${voters.length}명 · docs/team.json ${team.members.length}명 — 투표는 MERGE_VOTERS 전원 기준입니다.`);
  }

  const ctx: Ctx = {
    repo: need("GITHUB_REPOSITORY"),
    token: need("GITHUB_TOKEN"),
    team,
    voters,
    bot: botToken ? new DiscordBot(botToken) : undefined,
    channelId,
    now,
    dryRun,
    ciIgnore: (process.env.CI_IGNORE || "next-task,merge-gate,progress").split(",").map((s) => s.trim()).filter(Boolean),
    log: (m) => console.log(m),
    afterMerge:
      process.env.NEXT_TASK_AFTER_MERGE === "off"
        ? undefined
        : async () => {
            await dispatchWorkflow(need("GITHUB_REPOSITORY"), need("GITHUB_TOKEN"), "next-task.yml", team.mainBranch);
            console.log("다음 작업 봇을 main으로 깨웠습니다.");
          },
  };

  await tally(ctx);
  if (mode === "tally") return;

  const pause = pauseReason(cfg, now);
  if (pause && !process.env.FORCE) {
    console.log(`${pause}이라 심사하지 않습니다 (집계만 했음).`);
    return;
  }
  let mainSha = "";
  const review = agentReviewer(ctx.repo, () => mainSha);
  const branches = await listBranches(ctx.repo, ctx.token);
  mainSha = branches.find((b) => b.name === team.mainBranch)?.sha ?? "";
  await judge(ctx, { cfg, review, forceBranch: process.env.FORCE_BRANCH || undefined });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(errText(err));
    process.exit(1);
  });
}
