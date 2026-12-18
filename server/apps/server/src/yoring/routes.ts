// 요링 챗봇 엔드포인트: POST /api/yoring/chat
// - ANTHROPIC_API_KEY 가 서버 env 에 있으면 Claude 로 답하고, 없거나 실패하면 규칙 기반 답으로 대체합니다.
// - 키는 서버에만 둡니다. 클라이언트로 절대 보내지 않습니다.
import type { IncomingMessage, ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";

export const yoringChatPath = "/api/yoring/chat";
export type YoringMood = "default" | "thinking" | "happy" | "sorry";
type Turn = { role: "user" | "assistant"; text: string };

const moods: readonly YoringMood[] = ["default", "thinking", "happy", "sorry"];
const maxBody = 16 * 1024;
const maxTurns = 12;
const maxText = 500;
const maxContext = 2000;

const system = `너는 "요링"이야. 심야 골목 매칭 서비스 "요요"의 마스코트 챗봇이야.
요요가 하는 일: 밤에 2차 갈 곳을 찾는 일행과, 빈 테이블이 있는 골목 가게 사장님을 실시간으로 이어 줘.
- 사장님이 먼저 "빈자리 + 혜택"을 올리면 손님이 고르고, 손님은 회원가입 없이 바로 참여해.
- 손님이 요청을 보내면 근처 사장님 제안을 최대 90초 동안 기다려.
- 매칭되면 가게까지 걸어가서 QR로 도착 인증하면 혜택이 확정돼.
- 서울 열린데이터광장의 실시간 도시데이터(붐빔 정도), 상권 데이터 등을 써서 덜 붐비는 골목을 추천해.

말투: 친근한 해요체, 짧게 1~3문장. 이모지는 가끔 하나 정도만.
규칙:
- 술을 권하거나 음주를 부추기지 마. 주류 할인·"한 잔 더" 같은 말 금지. 메뉴나 분위기, 자리, 혜택 이야기는 괜찮아.
- 앱이 준 [현재 화면 정보]에 없는 가게 이름, 혜택, 가격, 시간은 지어내지 마. 모르면 모른다고 하고 앱 화면에서 확인하라고 안내해.
- 요요와 상관없는 질문에는 짧게 답하고 요요 이야기로 돌아와.
- 개인정보(전화번호, 주민번호 등)는 묻지도 받지도 마.

mood 는 답의 분위기야: 평소 안내는 default, 기다리거나 찾는 중이면 thinking, 매칭 성공·좋은 소식이면 happy, 자리가 없거나 안 되는 일이면 sorry.`;

const replySchema = {
  type: "object",
  properties: {
    reply: { type: "string" },
    mood: { type: "string", enum: [...moods] },
  },
  required: ["reply", "mood"],
  additionalProperties: false,
} as const;

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  // 한도를 넘어도 남은 본문은 읽어 버려야 keep-alive 연결이 다음 요청에서 깨지지 않는다.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += (chunk as Buffer).length;
    if (size > maxBody) { request.resume(); return undefined; }
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function parse(body: unknown): { turns: Turn[]; context: string } | undefined {
  if (!body || typeof body !== "object") return undefined;
  const { messages, context } = body as { messages?: unknown; context?: unknown };
  if (!Array.isArray(messages) || messages.length === 0) return undefined;
  const turns: Turn[] = [];
  for (const m of messages.slice(-maxTurns)) {
    if (!m || typeof m !== "object") return undefined;
    const { role, text } = m as { role?: unknown; text?: unknown };
    if ((role !== "user" && role !== "assistant") || typeof text !== "string" || !text.trim()) return undefined;
    turns.push({ role, text: text.slice(0, maxText) });
  }
  // API 는 user 로 시작·끝나야 함. 앞쪽 assistant(인사말)는 버림.
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns.at(-1)!.role !== "user") return undefined;
  return { turns, context: typeof context === "string" ? context.slice(0, maxContext) : "" };
}

// 키가 없을 때나 API 실패 시 쓰는 규칙 기반 답.
export function fallbackReply(text: string): { reply: string; mood: YoringMood } {
  const t = text.replace(/\s/g, "");
  if (/술|소주|맥주|막걸리|와인|취하|한잔|음주/.test(t))
    return { reply: "음주 추천은 제가 못 해요. 대신 지금 빈자리 있는 골목 가게랑 혜택을 같이 찾아볼게요!", mood: "sorry" };
  if (/가입|회원|로그인/.test(t))
    return { reply: "손님은 가입 없이 바로 쓸 수 있어요. 인원만 고르고 요청 보내면 끝!", mood: "happy" };
  if (/기다|얼마나|언제|90초|안와|안옴/.test(t))
    return { reply: "근처 사장님 제안을 최대 90초 동안 기다려요. 조금만 기다려 줘요!", mood: "thinking" };
  if (/QR|큐알|도착|인증|쿠폰|혜택/i.test(t))
    return { reply: "매칭되면 가게까지 가서 QR로 도착 인증하면 혜택이 확정돼요.", mood: "default" };
  if (/사장|가게|등록|빈자리|빈테이블/.test(t))
    return { reply: "사장님은 빈 테이블이랑 혜택을 먼저 올리면 돼요. 근처 일행한테 바로 보여요!", mood: "default" };
  if (/붐비|사람많|혼잡|조용/.test(t))
    return { reply: "서울 실시간 도시데이터로 덜 붐비는 골목부터 보여 드려요.", mood: "default" };
  if (/없|안돼|실패|에러|오류/.test(t))
    return { reply: "앗, 지금은 잘 안 되네요. 잠깐 뒤에 다시 시도하거나 반경을 넓혀 봐요.", mood: "sorry" };
  if (/요요|뭐야|어떻게|사용법|쓰는법/.test(t))
    return { reply: "요요는 빈 테이블 있는 골목 가게랑 2차 찾는 일행을 이어 줘요. 사장님이 올린 빈자리·혜택 중에 골라서 요청하면 끝!", mood: "default" };
  if (/안녕|하이|ㅎㅇ|hello|hi/i.test(t))
    return { reply: "안녕하세요, 요링이에요! 오늘 밤 갈 골목 가게 같이 찾아볼까요?", mood: "happy" };
  return { reply: "저는 요요 길잡이 요링이에요. 빈자리 찾기, 매칭 기다리기, QR 도착 인증 같은 거 물어봐 줘요!", mood: "default" };
}

// IP 당 1분 20회. 공개 데모에서 키 비용 폭주 방지용.
function limiter(perMinute = 20) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter(t => now - t < 60_000);
    if (recent.length >= perMinute) return false;
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

export function yoringRoutes(options: { apiKey?: string; model?: string } = {}) {
  const client = options.apiKey ? new Anthropic({ apiKey: options.apiKey, maxRetries: 1, timeout: 20_000 }) : undefined;
  const model = options.model || "claude-opus-5-5";
  const allow = limiter();

  return async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.method !== "POST") return send(response, 405, { status: "method_not_allowed" });
    const ip = String(request.headers["x-forwarded-for"] ?? request.socket.remoteAddress ?? "").split(",")[0].trim();
    if (!allow(ip)) return send(response, 429, { reply: "질문이 너무 빨라요. 잠깐만 쉬었다가 물어봐 줘요!", mood: "sorry" });
    const input = parse(await readJson(request));
    if (!input) return send(response, 400, { status: "invalid_input" });
    const last = input.turns.at(-1)!.text;
    if (!client) return send(response, 200, { ...fallbackReply(last), source: "rules" });

    try {
      const messages: Anthropic.Beta.BetaMessageParam[] = input.turns.map(t => ({ role: t.role, content: t.text }));
      if (input.context) {
        messages[messages.length - 1] = {
          role: "user",
          content: `[현재 화면 정보]\n${input.context}\n\n[손님 메시지]\n${last}`,
        };
      }
      const result = await client.beta.messages.create({
        model,
        max_tokens: 1024,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: replySchema } },
        system,
        messages,
      });
      if (result.stop_reason === "refusal") return send(response, 200, { ...fallbackReply(last), source: "rules" });
      const text = result.content.flatMap(b => (b.type === "text" ? [b.text] : [])).join("");
      const data = JSON.parse(text) as { reply?: unknown; mood?: unknown };
      const mood = moods.includes(data.mood as YoringMood) ? (data.mood as YoringMood) : "default";
      if (typeof data.reply !== "string" || !data.reply.trim()) throw new Error("empty reply");
      return send(response, 200, { reply: data.reply.slice(0, 600), mood, source: "llm" });
    } catch (error) {
      const name = error instanceof Anthropic.APIError ? `${error.status ?? ""} ${error.name}` : error instanceof Error ? error.name : "unknown";
      console.error("Yoring chat fell back to rules:", name);
      return send(response, 200, { ...fallbackReply(last), source: "rules" });
    }
  };
}
