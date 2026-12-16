// Managed Agents 세션 공통 — 만들기 · 이벤트 읽기 · 결과 파일 받기 · 중단
import Anthropic from "@anthropic-ai/sdk";

export const BETA = "managed-agents-2026-04-01" as const;

type Ev = Anthropic.Beta.Sessions.BetaManagedAgentsStreamSessionEvents | Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;

export interface RunResult {
  stopReason: string;
  outcome?: string;
  iterations: number;
  costUsd?: string;
  lastAgentText: string;
  errors: string[];
}

export async function runSession(client: Anthropic, sessionId: string, deadlineMs: number): Promise<RunResult> {
  const seen = new Set<string>();
  const answered = new Set<string>();
  const r: RunResult = { stopReason: "unknown", iterations: 0, lastAgentText: "", errors: [] };
  let finished = false;

  const deny = async (toolUseId: string) => {
    if (answered.has(toolUseId)) return;
    answered.add(toolUseId);
    // 사람이 지켜보지 않는 실행이라 '확인 필요' 도구 호출은 모두 거절합니다.
    await client.beta.sessions.events.send(sessionId, {
      events: [{ type: "user.tool_confirmation", tool_use_id: toolUseId, result: "deny" }],
    });
  };

  const handle = async (ev: Ev) => {
    if (!("id" in ev)) return; // 글자 단위 delta · start 이벤트는 건너뜀
    if (seen.has(ev.id)) return;
    seen.add(ev.id);
    switch (ev.type) {
      case "agent.message": {
        const text = ev.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        if (text.trim()) r.lastAgentText = text;
        break;
      }
      case "agent.tool_use":
      case "agent.mcp_tool_use":
        if (ev.evaluated_permission === "ask") await deny(ev.id);
        break;
      case "agent.custom_tool_use":
        // 이 에이전트에는 커스텀 도구가 없습니다. 혹시 오면 실행하지 않습니다.
        if (ev.evaluated_permission === "ask") await deny(ev.id);
        else if (ev.evaluated_permission === "allow" && !answered.has(ev.id)) {
          answered.add(ev.id);
          await client.beta.sessions.events.send(sessionId, {
            events: [
              {
                type: "user.custom_tool_result",
                custom_tool_use_id: ev.id,
                content: [{ type: "text", text: `${ev.name}: 이 실행에서는 쓸 수 없는 도구입니다.` }],
                is_error: true,
              },
            ],
          });
        }
        break;
      case "span.outcome_evaluation_end":
        r.outcome = ev.result;
        r.iterations = Math.max(r.iterations, (ev.iteration ?? 0) + 1);
        console.log(`outcome 평가 #${(ev.iteration ?? 0) + 1}: ${ev.result}`);
        break;
      case "session.error":
        r.errors.push(ev.error.message);
        console.warn("session.error:", ev.error.message);
        break;
      case "session.usage":
        if (ev.usage.list_cost) r.costUsd = ev.usage.list_cost.amount;
        break;
      case "session.status_idle":
        if (ev.stop_reason.type !== "requires_action") {
          r.stopReason = ev.stop_reason.type;
          finished = true;
        }
        break;
      case "session.status_terminated":
        r.stopReason = "terminated";
        finished = true;
        break;
    }
  };

  // 스트림을 먼저 열고 → 지난 기록을 읽어 → 중복 없이 이어 읽습니다. 끊기면 같은 방식으로 다시 붙습니다.
  for (let attempt = 0; !finished; attempt++) {
    if (Date.now() > deadlineMs) {
      r.stopReason = "deadline";
      break;
    }
    try {
      const stream = await client.beta.sessions.events.stream(sessionId);
      const timer = setTimeout(() => stream.controller.abort(), Math.max(1000, deadlineMs - Date.now()));
      try {
        for await (const ev of client.beta.sessions.events.list(sessionId)) {
          if (!ev.processed_at) continue;
          await handle(ev);
        }
        if (!finished) {
          for await (const ev of stream) {
            await handle(ev);
            if (finished) break;
          }
        }
      } finally {
        clearTimeout(timer);
        stream.controller.abort();
      }
    } catch (e) {
      if (finished) break;
      console.warn(`스트림 재연결 (${attempt + 1}):`, e instanceof Error ? e.message : e);
      await new Promise((res) => setTimeout(res, Math.min(10000, 1000 * 2 ** attempt)));
    }
  }
  return r;
}

export async function readOutput(client: Anthropic, sessionId: string, filename: string): Promise<string | undefined> {
  for (let i = 0; i < 6; i++) {
    const found: Anthropic.Beta.BetaFileMetadata[] = [];
    for await (const f of client.beta.files.list({ scope_id: sessionId, betas: [BETA] })) {
      if (f.downloadable && f.filename.endsWith(filename)) found.push(f);
    }
    if (found.length) {
      found.sort((a, b) => b.created_at.localeCompare(a.created_at));
      const res = await client.beta.files.download(found[0].id);
      return await res.text();
    }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1))); // idle 직후 1~3초 인덱싱 지연
  }
  return undefined;
}


/** async tools를 켜고 만들되, 지원하지 않는 설정이면 끄고 다시 만듭니다. */
export async function createSession(
  client: Anthropic,
  params: Anthropic.Beta.Sessions.SessionCreateParams,
): Promise<Anthropic.Beta.Sessions.BetaManagedAgentsSession> {
  try {
    return await client.beta.sessions.create(params);
  } catch (e) {
    if (e instanceof Anthropic.APIError && e.status === 400 && JSON.stringify(e.error ?? "").includes("async_tools_unsupported")) {
      console.warn("이 설정에서는 async tools를 쓸 수 없어 끄고 다시 만듭니다.");
      const { async_tools: _drop, ...rest } = params;
      return await client.beta.sessions.create(rest);
    }
    throw e;
  }
}

export function traceUrl(sessionId: string): string {
  const ws = process.env.CONSOLE_WORKSPACE || "default";
  return `https://platform.claude.com/workspaces/${ws}/agents/sessions/${sessionId}`;
}

/** 워크플로가 취소되면(SIGINT · SIGTERM) 세션에 interrupt를 보냅니다. 반환값으로 직접 멈출 수도 있습니다. */
export function interruptOnSignal(client: Anthropic, sessionId: string): () => Promise<void> {
  let sent = false;
  const interrupt = async () => {
    if (sent) return;
    sent = true;
    await client.beta.sessions.events.send(sessionId, { events: [{ type: "user.interrupt" }] }).catch(() => {});
  };
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      console.warn(`${sig} — 세션을 멈춥니다.`);
      void interrupt().finally(() => process.exit(130));
    });
  }
  return interrupt;
}

export const asyncToolsSetting = (): { type: "enabled" | "disabled" } => ({
  type: process.env.ASYNC_TOOLS === "disabled" ? "disabled" : "enabled",
});

export const budget = (cents: string) => ({ type: "limit" as const, max_list_cost: { amount: cents, currency: "USD" as const } });
