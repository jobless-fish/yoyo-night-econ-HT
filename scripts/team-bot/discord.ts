// 디스코드 웹후크 전송. 웹후크 URL 자체가 비밀이므로 GitHub Secrets에만 두고 로그에 찍지 않습니다.

export const DISCORD_LIMIT = 2000;

/**
 * 2000자 제한에 맞게 줄 단위로 자릅니다. 코드 블록(```) 중간에서 잘리면
 * 앞 조각은 ```로 닫고 다음 조각은 같은 언어 표시로 다시 엽니다.
 */
export function splitForDiscord(text: string, limit = 1900): string[] {
  const chunks: string[] = [];
  let lines: string[] = [];
  let len = 0;
  let base = 0; // 다시 연 ``` 줄 수 (0 또는 1)
  let fence: string | null = null; // 지금 열려 있는 코드 블록의 여는 줄 (예: ```text)

  const emit = () => {
    if (lines.length > base) {
      const body = lines.join("\n") + (fence ? "\n```" : "");
      if (body.replace(/```\w*/g, "").trim()) chunks.push(body);
    }
    lines = fence ? [fence] : [];
    len = fence ? fence.length + 1 : 0;
    base = lines.length;
  };

  const max = limit - 24; // 한 줄 최대 길이 (여닫는 ``` 자리 확보)
  for (const raw of text.split("\n")) {
    const pieces: string[] = [];
    for (let s = raw; ; s = s.slice(max)) {
      pieces.push(s.slice(0, max));
      if (s.length <= max) break;
    }
    for (const line of pieces) {
      if (len + line.length + 1 + 4 > limit && lines.length > base) emit();
      lines.push(line);
      len += line.length + 1;
      const t = line.trim();
      if (t.startsWith("```")) fence = fence ? null : t;
    }
  }
  emit();
  return chunks;
}

export interface WebhookPayload {
  content?: string;
  username?: string;
  embeds?: unknown[];
  flags?: number;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 429는 retry_after만큼 기다렸다 다시 보냅니다. @멘션은 항상 막습니다. */
export async function postWebhook(
  webhookUrl: string,
  payload: WebhookPayload,
  opts: { fetchImpl?: FetchLike; maxTries?: number } = {},
): Promise<void> {
  const f = opts.fetchImpl ?? fetch;
  const url = webhookUrl + (webhookUrl.includes("?") ? "&" : "?") + "wait=true";
  const body = JSON.stringify({ ...payload, allowed_mentions: { parse: [] } });
  const maxTries = opts.maxTries ?? 5;
  for (let attempt = 1; ; attempt++) {
    const res = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (res.ok) return;
    if ((res.status === 429 || res.status >= 500) && attempt < maxTries) {
      let waitSec = Number(res.headers.get("retry-after") ?? "1");
      try {
        const j = (await res.json()) as { retry_after?: number };
        if (typeof j.retry_after === "number") waitSec = j.retry_after;
      } catch {
        /* 본문이 JSON이 아니면 헤더 값 사용 */
      }
      await sleep(Math.min(30, Math.max(0.5, waitSec)) * 1000);
      continue;
    }
    const text = await res.text().catch(() => "");
    throw new Error(`Discord webhook ${res.status}: ${text.slice(0, 300)}`);
  }
}

export async function postText(
  webhookUrl: string,
  text: string,
  username: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<number> {
  const chunks = splitForDiscord(text);
  for (const content of chunks) {
    await postWebhook(webhookUrl, { content, username, flags: 4 /* SUPPRESS_EMBEDS: 링크 미리보기 끔 */ }, opts);
  }
  return chunks.length;
}
