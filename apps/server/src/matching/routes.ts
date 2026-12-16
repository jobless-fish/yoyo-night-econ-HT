import type { IncomingMessage, ServerResponse } from "node:http";
import { api, roles, type Arrival, type Publish, type Role } from "../../../../packages/contracts/index.ts";
import { atDemoVenue } from "../arrival/routes.ts";
import type { createSessionSigner } from "../session/routes.ts";
import { MatchError, type createMatchingRepository } from "./repository.ts";

type Repository = Awaited<ReturnType<typeof createMatchingRepository>>;
type Signer = ReturnType<typeof createSessionSigner>;
const maxBodyBytes = 8192;
const databaseId = /^[1-9]\d{0,17}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new MatchError(415, "INVALID_MEDIA_TYPE", "JSON 요청이 필요해요.");
  }
  if (Number(request.headers["content-length"]) > maxBodyBytes) {
    throw new MatchError(413, "BODY_TOO_LARGE", "요청이 너무 커요.");
  }
  // Keep the response writable when a chunked client exceeds the limit.
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxBodyBytes) throw new MatchError(413, "BODY_TOO_LARGE", "요청이 너무 커요.");
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // Use the same response for malformed JSON and an invalid shape.
  }
  throw new MatchError(400, "INVALID_INPUT", "입력값을 확인하세요.");
}

const forbidden = () => new MatchError(403, "FORBIDDEN", "이 화면에서 실행할 수 없는 작업이에요.");
const invalid = () => new MatchError(400, "INVALID_INPUT", "입력값을 확인하세요.");

export function matchingRoutes(repository: Repository, signer: Signer, changed: () => void, publicOrigin?: string) {
  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    try {
      if (request.method !== "GET" && request.headers.origin &&
          request.headers.origin !== (publicOrigin ?? `http://${request.headers.host}`)) throw forbidden();

      if (request.method === "POST" && path === api.session) {
        const { role } = await readBody(request);
        if (typeof role !== "string" || !roles.includes(role as Role)) throw invalid();
        response.setHeader("Set-Cookie", signer.start(request, role as Role));
        return json(response, 200, { role });
      }

      const session = signer.read(request);
      if (!session) throw new MatchError(401, "SESSION_REQUIRED", "시연 화면을 다시 열어 주세요.");

      if (request.method === "GET" && path === api.snapshot) {
        const snapshot = await repository.snapshot(session);
        if (session.role === "guest") {
          for (const match of snapshot.matches) {
            if (match.state === "held") match.arrivalToken = signer.arrivalToken(session, match.id, match.holdUntil);
          }
        }
        return json(response, 200, snapshot);
      }

      if (request.method === "POST" && path === api.offers) {
        if (session.role !== "owner") throw forbidden();
        const { tableId, partySize, benefit } = await readBody(request);
        if (typeof tableId !== "string" || !databaseId.test(tableId) ||
            typeof partySize !== "number" || !Number.isInteger(partySize) || partySize < 1) throw invalid();
        if (benefit !== "preset" && benefit !== "percentage") {
          throw new MatchError(422, "BENEFIT_NOT_SUPPORTED", "시연에서는 승인된 금액할인 옵션을 선택하세요.");
        }
        const input: Publish = { tableId, partySize, benefit };
        const id = await repository.publish(input);
        changed();
        return json(response, 201, { id });
      }

      const accept = /^\/api\/offers\/([^/]+)\/accept$/.exec(path);
      if (request.method === "POST" && accept) {
        if (session.role !== "guest") throw forbidden();
        const key = request.headers["idempotency-key"];
        if (!databaseId.test(accept[1]) || typeof key !== "string" || !uuid.test(key)) throw invalid();
        const id = await repository.accept(session, accept[1], key);
        changed();
        return json(response, 200, { id });
      }

      const matchAction = /^\/api\/matches\/([^/]+)\/(arrive|seat)$/.exec(path);
      if (request.method === "POST" && matchAction) {
        const [, id, action] = matchAction;
        if (!databaseId.test(id)) throw invalid();

        if (action === "arrive") {
          if (session.role !== "guest") throw forbidden();
          const { token, qr, latitude, longitude } = await readBody(request);
          if (typeof token !== "string" || typeof qr !== "string" ||
              typeof latitude !== "number" || typeof longitude !== "number") throw invalid();
          const input: Arrival = { token, qr, latitude, longitude };
          if (!signer.verifyArrival(session, id, token) || !atDemoVenue(input)) {
            throw new MatchError(422, "ARRIVAL_INVALID", "매장 QR과 현재 위치를 확인하세요.");
          }
          await repository.arrive(session, id);
        } else {
          if (session.role !== "owner") throw forbidden();
          await repository.seat(id);
        }

        changed();
        return json(response, 200, { id });
      }

      return json(response, 404, { error: "NOT_FOUND", message: "요청한 기능을 찾을 수 없어요." });
    } catch (error) {
      if (error instanceof MatchError) {
        return json(response, error.status, { error: error.code, message: error.message });
      }
      console.error("Matching API failed", error instanceof Error ? error.name : "unknown");
      return json(response, 500, { error: "INTERNAL_ERROR", message: "잠시 후 다시 시도해 주세요." });
    }
  };
}
