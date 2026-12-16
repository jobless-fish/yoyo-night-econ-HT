// push마다 Claude Managed Agent 세션을 열어 "다음 작업 + 프롬프트"를 만들고 디스코드로 보냅니다.
//
// 흐름: 세션 생성(저장소를 이번 커밋으로 마운트 + outcome으로 시작) → 이벤트 스트림 읽기
//       → /mnt/session/outputs/next-task.md 내려받기 → 디스코드 전송
//
// 필요한 환경 변수 (워크플로가 채움)
//   ANTHROPIC_API_KEY          Secrets — SDK가 직접 읽음
//   NEXT_TASK_AGENT_ID         Variables — agents/next-task/agent.md로 만든 에이전트 ID
//   BOT_ENVIRONMENT_ID         Variables — environments/team-bot.yaml로 만든 환경 ID (병합 심사와 같이 씀)
//   BOT_REPO_TOKEN             Secrets — 저장소 읽기 전용 fine-grained PAT (Contents: Read)
//   DISCORD_WEBHOOK_URL        Secrets
//   GITHUB_TOKEN               Actions 기본 토큰 (PR · 브랜치 상태 읽기)
//   GITHUB_REPOSITORY · GITHUB_REF_NAME · GITHUB_SHA · GITHUB_SERVER_URL   Actions가 채움
//   PUSH_CONTEXT_FILE          워크플로가 git log · diff --stat을 써 둔 파일
// 선택
//   BUDGET_CENTS (기본 300 = $3) · MAX_ITERATIONS (기본 2) · DEADLINE_MINUTES (기본 15)
//   ASYNC_TOOLS (기본 enabled, 끄려면 disabled) · CONSOLE_WORKSPACE (기본 default)
//   DRY_RUN=1  API를 부르지 않고 에이전트에게 보낼 내용만 출력
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWpIds, parseWbs, type Wbs } from "./wbs.ts";
import { gatherSignals } from "./signals.ts";
import { computeStatuses, formatKst, formatDuration, nextCheckpoint, statusTable, type ProgressConfig } from "./status.ts";
import { postText } from "./discord.ts";
import { asyncToolsSetting, budget, createSession, interruptOnSignal, readOutput, runSession, traceUrl } from "./session.ts";

const OUTPUT_FILE = "next-task.md";
const here = dirname(fileURLToPath(import.meta.url));
const root = process.env.GITHUB_WORKSPACE ?? resolve(here, "../..");
const env = (k: string, d?: string) => process.env[k] ?? d;
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`환경 변수 ${k}가 없습니다.`);
  return v;
};

export const RUBRIC = `# next-task.md 채점 기준 (처음 쓰는 기준 — 팀이 다듬을 것)
- /mnt/session/outputs/next-task.md 한 파일이고, 3,500자 이하다.
- "## 이번 push" 절: 설명에 준 커밋 · 변경 파일만 근거로 2~4줄 요약한다. 커밋에 없는 작업을 지어내지 않는다.
- "## WBS 판단" 절: 이번 push와 관련된 WP마다 ID, 상태(진행 중 / 리뷰 가능 / 완료 기준 충족)와 근거(파일 · 테스트 · docs/WBS.md의 완료 기준)를 쓴다. 관련 WP를 못 찾았으면 변경 파일과 폴더 소유로 추정했다고 밝힌다.
- "## 다음 작업" 절: 1~3개 WP. 각각 담당(A~E와 이름), 선행 WP 충족 여부, 고른 이유(임계 경로 · 일정 · 담당 여유)를 쓴다. 상태표에서 완료(100%)인 WP는 고르지 않는다. 선행이 끝나지 않은 WP를 고르면 이유를 쓴다.
- 다음 작업마다 \`\`\`text 코드 블록 프롬프트 1개가 있다. docs/prompts/wp/의 해당 WP 프롬프트를 바탕으로 [작업 묶음 ID] 제목 줄과 목표 · 계약 · 수정 · 규칙 · 완료 · 금지 줄을 모두 갖추고, 이번 push로 이미 된 부분과 남은 부분을 반영한다.
- 공통 전제를 어기지 않는다: 혜택 기준선(08-2), 추천 점수는 API 응답에 넣지 않음, 폴더 소유(자기 폴더만 수정), 계약 변경은 B 승인.
- 비밀값 · 토큰 · @멘션이 없고, 코드 블록이 모두 닫혀 있다.
`;

export interface PushInfo {
  repo: string;
  branch: string;
  sha: string;
  context: string;
  now: Date;
  checkpoint?: string;
  statusTable?: string;
  wpIds: string[];
}

export function buildOutcomeDescription(p: PushInfo): string {
  const ctx = p.context.length > 12000 ? p.context.slice(0, 12000) + "\n… (잘림)" : p.context;
  return [
    `팀 요요의 저장소 ${p.repo}에 push가 들어왔습니다. 이번 push를 보고 WBS 기준으로 다음 작업과 에이전트용 프롬프트를 골라 /mnt/session/outputs/${OUTPUT_FILE}에 쓰세요.`,
    "",
    "## 이번 push",
    `- 브랜치: ${p.branch}`,
    `- 커밋: ${p.sha} (이 커밋이 /workspace/repo에 체크아웃되어 있음)`,
    `- 브랜치 이름 · 커밋 메시지에서 찾은 WP: ${p.wpIds.length ? p.wpIds.join(", ") : "없음 — 변경 파일과 폴더 소유로 추정"}`,
    `- 지금 시각: ${formatKst(p.now)} (KST)${p.checkpoint ? ` · 다음 체크포인트 ${p.checkpoint}` : ""}`,
    "",
    "### 커밋 · 변경 파일 (Actions가 git으로 뽑은 값, 이것만 근거로 요약)",
    "```text",
    ctx.replace(/```/g, "'''"),
    "```",
    "",
    "### GitHub에서 본 WP 상태 (커밋 메시지의 WP ID 기준: 브랜치 30 · 병합 투표 60 · main 80 · 완료 표시 100, 수동 값 포함)",
    p.statusTable ?? "(GitHub 상태를 읽지 못함 — 저장소 파일만으로 판단)",
  ].join("\n");
}

function readConfig(): ProgressConfig {
  const p = resolve(root, "docs/progress.json");
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as ProgressConfig) : {};
}

async function gatherPush(): Promise<PushInfo & { wbs: Wbs }> {
  const repo = need("GITHUB_REPOSITORY");
  const branch = need("GITHUB_REF_NAME");
  const sha = need("GITHUB_SHA");
  const ctxFile = env("PUSH_CONTEXT_FILE");
  const context = ctxFile && existsSync(ctxFile) ? readFileSync(ctxFile, "utf8") : "(push 정보 없음)";
  const now = new Date();
  const wbs = parseWbs(readFileSync(resolve(root, "docs/WBS.md"), "utf8"));
  const known = new Set(wbs.wps.map((w) => w.id));
  const wpIds = findWpIds(`${branch}\n${context}`, known);
  const cfg = readConfig();
  const cp = nextCheckpoint(cfg, now);

  let table: string | undefined;
  const token = env("GITHUB_TOKEN");
  if (token) {
    try {
      const signals = await gatherSignals(repo, token, { since: cfg.active?.from });
      table = statusTable(wbs, computeStatuses(wbs, signals, cfg.manual));
    } catch (e) {
      console.warn("GitHub 상태 읽기 실패:", e instanceof Error ? e.message : e);
    }
  }
  return {
    repo,
    branch,
    sha,
    context,
    now,
    wpIds,
    wbs,
    statusTable: table,
    checkpoint: cp ? `${cp.id} ${cp.label} · ${formatKst(cp.at)} (${formatDuration(cp.minutesLeft)} 남음)` : undefined,
  };
}

// 봇 설정(docs/team-bot-setup.md) 전에 push가 와도 실패로 표시하지 않고 건너뜁니다.
const REQUIRED = ["ANTHROPIC_API_KEY", "DISCORD_WEBHOOK_URL", "NEXT_TASK_AGENT_ID", "BOT_ENVIRONMENT_ID", "BOT_REPO_TOKEN"];

async function main() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (!env("DRY_RUN") && missing.length) {
    console.log(`설정이 아직 없어 건너뜁니다: ${missing.join(", ")} — docs/team-bot-setup.md 참고`);
    return;
  }
  const push = await gatherPush();
  const description = buildOutcomeDescription(push);
  const sha7 = push.sha.slice(0, 7);
  const server = env("GITHUB_SERVER_URL", "https://github.com")!;

  if (env("DRY_RUN")) {
    console.log("── outcome description ──\n" + description + "\n\n── rubric ──\n" + RUBRIC);
    return;
  }

  const webhook = need("DISCORD_WEBHOOK_URL");
  const client = new Anthropic();
  const params: Anthropic.Beta.Sessions.SessionCreateParams = {
    agent: need("NEXT_TASK_AGENT_ID"),
    environment_id: need("BOT_ENVIRONMENT_ID"),
    title: `next-task · ${push.branch} · ${sha7}`,
    resources: [
      {
        type: "github_repository",
        url: `${server}/${push.repo}`,
        authorization_token: need("BOT_REPO_TOKEN"),
        checkout: { type: "commit", sha: push.sha },
        mount_path: "/workspace/repo",
      },
    ],
    async_tools: asyncToolsSetting(),
    budget: budget(env("BUDGET_CENTS", "300")!),
    metadata: { kind: "next-task", branch: push.branch.slice(0, 500), sha: push.sha },
    initial_events: [
      {
        type: "user.define_outcome",
        description,
        rubric: { type: "text", content: RUBRIC },
        max_iterations: Number(env("MAX_ITERATIONS", "2")),
      },
    ],
  };

  const session = await createSession(client, params);
  const trace = traceUrl(session.id);
  console.log(`세션 ${session.id}\n기록: ${trace}`);
  // 같은 브랜치에 새 push가 와서 이 실행이 취소되면 세션도 멈춥니다.
  const interrupt = interruptOnSignal(client, session.id);

  const deadline = Date.now() + Number(env("DEADLINE_MINUTES", "15")) * 60_000;
  const result = await runSession(client, session.id, deadline);
  if (result.stopReason === "deadline") await interrupt();

  const body = (await readOutput(client, session.id, OUTPUT_FILE).catch(() => undefined)) ?? result.lastAgentText;
  const commitUrl = `${server}/${push.repo}/commit/${push.sha}`;
  const cost = result.costUsd ? ` · 비용 약 $${Number(result.costUsd).toFixed(2)}` : "";
  const footer = `-# outcome ${result.outcome ?? "없음"} (${result.iterations}회) · 종료 ${result.stopReason}${cost} · [세션 기록](<${trace}>)`;
  const header = `**🧭 다음 작업 · \`${push.branch}\`** · [${sha7}](<${commitUrl}>)`;

  if (!body.trim()) {
    await postText(webhook, `${header}\n⚠ 결과를 만들지 못했습니다 (${result.stopReason}${result.errors.length ? `: ${result.errors.at(-1)}` : ""}).\n${footer}`, "요요 다음 작업");
    process.exit(1);
  }
  const n = await postText(webhook, `${header}\n\n${body.trim()}\n\n${footer}`, "요요 다음 작업");
  console.log(`디스코드로 ${n}개 메시지를 보냈습니다.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(async (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(msg);
    const webhook = process.env.DISCORD_WEBHOOK_URL;
    if (webhook && !process.env.DRY_RUN) {
      await postText(webhook, `⚠ 다음 작업 봇 실패 · \`${process.env.GITHUB_REF_NAME ?? "?"}\` — ${msg.slice(0, 300)}`, "요요 다음 작업").catch(() => {});
    }
    process.exit(1);
  });
}
