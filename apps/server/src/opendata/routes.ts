import type { IncomingMessage, ServerResponse } from "node:http";
import { openDataApi, type PermitQuery } from "../../../../packages/contracts/index.ts";
import { json } from "../matching/routes.ts";
import type { createSessionSigner } from "../session/routes.ts";
import type { createOpenDataProviders } from "./providers.ts";

const maxBodyBytes = 2048;
const businessNumber = /^(?:\d{10}|\d{3}-\d{2}-\d{5})$/;

export class InputError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const invalid = () => new InputError(400, "조회 입력을 확인해 주세요.");

export async function readInput(request: IncomingMessage, limit = maxBodyBytes) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new InputError(415, "JSON 요청이 필요해요.");
  }
  if (Number(request.headers["content-length"]) > limit) {
    throw new InputError(413, "조회 요청이 너무 커요.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new InputError(413, "조회 요청이 너무 커요.");
    chunks.push(chunk);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (data && typeof data === "object" && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch {
    // JSON 구문 오류와 올바르지 않은 구조는 같은 입력 오류로 처리합니다.
  }
  throw invalid();
}

export function permitInput(input: Record<string, unknown>): PermitQuery {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const roadAddress = typeof input.roadAddress === "string" ? input.roadAddress.trim() : "";
  if (!name || name.length > 100 || roadAddress.length > 200 ||
      !/^서울(?:특별시|시)?\s+성동구\s+\S/.test(roadAddress)) {
    throw new InputError(400, "사업장명과 서울 성동구 도로명주소를 입력해 주세요.");
  }
  return { name, roadAddress };
}

export type Provider = ReturnType<typeof createOpenDataProviders>;
type SessionReader = Pick<ReturnType<typeof createSessionSigner>, "read">;

export function openDataRoutes(provider: Provider, sessions: SessionReader, publicOrigin?: string) {
  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    try {
      const method = path === openDataApi.crowd ? "GET" : "POST";
      if (request.method !== method) {
        response.setHeader("Allow", method);
        return json(response, 405, { error: "METHOD_NOT_ALLOWED", message: "지원하지 않는 조회 방식이에요." });
      }
      if (path === openDataApi.crowd) return json(response, 200, await provider.crowd());

      const origin = publicOrigin ?? `http://${request.headers.host}`;
      if ((request.headers.origin && request.headers.origin !== origin) || sessions.read(request)?.role !== "owner") {
        return json(response, 403, { error: "FORBIDDEN", message: "사장님 화면에서 조회할 수 있어요." });
      }
      const input = await readInput(request);
      if (path === openDataApi.permit) return json(response, 200, await provider.permit(permitInput(input)));

      const number = typeof input.businessNumber === "string" ? input.businessNumber.trim() : "";
      if (!businessNumber.test(number)) throw new InputError(400, "사업자등록번호 10자리를 확인해 주세요.");
      return json(response, 200, await provider.business(number.replace(/-/g, "")));
    } catch (error) {
      if (error instanceof InputError) return json(response, error.status, { error: "INVALID_INPUT", message: error.message });
      return json(response, 500, { error: "OPEN_DATA_ERROR", message: "잠시 후 조회를 다시 시도해 주세요." });
    }
  };
}
