// 디스코드 봇 REST 클라이언트 — 투표 메시지를 올리고, ✅ · ❌ 반응을 누가 눌렀는지 읽습니다.
// 웹후크는 반응을 읽을 수 없어 투표에는 봇 토큰(DISCORD_BOT_TOKEN)이 필요합니다.

const API = "https://discord.com/api/v10";
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DiscordError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const YES = "✅";
export const NO = "❌";

export interface BotMessage {
  content?: string;
  embeds?: unknown[];
  allowed_mentions?: { parse?: string[]; users?: string[] };
  message_reference?: { message_id: string; fail_if_not_exists?: boolean };
}

export class DiscordBot {
  private token: string;
  private fetchImpl: FetchLike;
  constructor(token: string, fetchImpl?: FetchLike) {
    this.token = token;
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const res = await this.fetchImpl(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${this.token}`,
          "User-Agent": "DiscordBot (yoyo-team-bot, 1.0)",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
      if ((res.status === 429 || res.status >= 500) && attempt < 6) {
        let wait = Number(res.headers.get("retry-after") ?? "1");
        try {
          const j = (await res.json()) as { retry_after?: number };
          if (typeof j.retry_after === "number") wait = j.retry_after;
        } catch {
          /* 헤더 값 사용 */
        }
        await sleep(Math.min(30, Math.max(0.3, wait)) * 1000);
        continue;
      }
      throw new DiscordError(res.status, `Discord ${res.status} ${method} ${path.replace(/\d{15,}/g, "…")}: ${(await res.text()).slice(0, 200)}`);
    }
  }

  send(channelId: string, msg: BotMessage): Promise<{ id: string; channel_id: string }> {
    return this.request("POST", `/channels/${channelId}/messages`, { allowed_mentions: { parse: [] }, ...msg });
  }

  get(channelId: string, messageId: string): Promise<{ id: string; content: string; embeds?: Record<string, unknown>[] }> {
    return this.request("GET", `/channels/${channelId}/messages/${messageId}`);
  }

  edit(channelId: string, messageId: string, msg: BotMessage): Promise<unknown> {
    return this.request("PATCH", `/channels/${channelId}/messages/${messageId}`, msg);
  }

  reply(channelId: string, messageId: string, content: string, mentionUsers: string[] = []): Promise<unknown> {
    return this.send(channelId, {
      content,
      message_reference: { message_id: messageId, fail_if_not_exists: false },
      allowed_mentions: { users: mentionUsers },
    });
  }

  async react(channelId: string, messageId: string, emoji: string): Promise<void> {
    await this.request("PUT", `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
  }

  /** 그 반응을 누른 사용자 ID (봇 자신 제외) */
  async reactionUsers(channelId: string, messageId: string, emoji: string): Promise<string[]> {
    const users = await this.request<{ id: string; bot?: boolean }[]>(
      "GET",
      `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}?limit=100`,
    );
    return users.filter((u) => !u.bot).map((u) => u.id);
  }
}
