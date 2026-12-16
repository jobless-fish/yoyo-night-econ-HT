// 30분마다(GitHub Actions schedule) 파트별 진행률을 디스코드로 보냅니다. LLM을 쓰지 않아 비용이 들지 않습니다.
//
// 필요한 환경 변수
//   GITHUB_TOKEN         Actions 기본 토큰 (contents: read, pull-requests: read)
//   GITHUB_REPOSITORY    owner/repo (Actions가 채움)
//   DISCORD_WEBHOOK_URL  디스코드 웹후크 (Secrets) — 없으면 미리보기만 출력
// 선택
//   PROGRESS_FORCE=1     docs/progress.json의 active 기간 밖이나 quiet 시간이어도 보냄 (수동 실행용)
//   PROGRESS_NOW         시각 고정 (테스트용 ISO 문자열)
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseWbs } from "./wbs.ts";
import { gatherSignals, type Signals } from "./signals.ts";
import { aggregate, buildProgressEmbed, computeStatuses, pauseReason, type ProgressConfig } from "./status.ts";
import { postWebhook } from "./discord.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = process.env.GITHUB_WORKSPACE ?? resolve(here, "../..");

export function loadConfig(path = resolve(root, "docs/progress.json")): ProgressConfig {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8")) as ProgressConfig;
}

async function main() {
  const now = process.env.PROGRESS_NOW ? new Date(process.env.PROGRESS_NOW) : new Date();
  const cfg = loadConfig();

  const pause = pauseReason(cfg, now);
  if (pause && !process.env.PROGRESS_FORCE) {
    console.log(`${pause}이라 보내지 않습니다.`);
    return;
  }

  const wbs = parseWbs(readFileSync(resolve(root, "docs/WBS.md"), "utf8"));
  if (wbs.wps.length === 0 || wbs.parts.length === 0) throw new Error("docs/WBS.md에서 WP · 역할 표를 찾지 못했습니다.");

  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  let signals: Signals = { main: [], branches: [] };
  if (repo && token) {
    signals = await gatherSignals(repo, token, { since: cfg.active?.from });
  } else {
    console.warn("GITHUB_REPOSITORY · GITHUB_TOKEN이 없어 수동 값(docs/progress.json)만으로 계산합니다.");
  }

  const statuses = computeStatuses(wbs, signals, cfg.manual);
  const agg = aggregate(wbs, statuses, cfg, now);
  const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
  const embed = buildProgressEmbed(agg, cfg, now, repo ? `${server}/${repo}/branches` : undefined);

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.log("DISCORD_WEBHOOK_URL이 없어 미리보기만 출력합니다.\n");
    console.log(embed.title + "\n\n" + embed.description);
    return;
  }
  await postWebhook(webhook, { username: "요요 진행률", embeds: [embed] });
  console.log(`보냄: 전체 ${Math.round(agg.overall.actual * 100)}% (예정 ${Math.round(agg.overall.expected * 100)}%)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
