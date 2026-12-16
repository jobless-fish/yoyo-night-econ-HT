import type { IncomingMessage, ServerResponse } from "node:http";
import {
  amountInBenefitRange, benefitRange, maxCertificateBytes, onboardingApi, onboardingSeatLabels,
  type OnboardingBenefitKind, type StoreRegistration,
} from "../../../../packages/contracts/index.ts";
import { type createMatchingRepository, MatchError } from "../matching/repository.ts";
import { json } from "../matching/routes.ts";
import { InputError, permitInput, readInput, type Provider } from "../opendata/routes.ts";
import type { createSessionSigner } from "../session/routes.ts";

const demoNumber = "1234567890";
const maxBodyBytes = Math.ceil(maxCertificateBytes / 3) * 4 + 2048;

function reject(message: string): never {
  throw new InputError(400, message);
}

function isCertificate(data: unknown) {
  if (typeof data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0 ||
      data.length > Math.ceil(maxCertificateBytes / 3) * 4) return false;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > maxCertificateBytes) return false;
  const header = bytes.toString("hex", 0, 8);
  return header.startsWith("ffd8ff") || header === "89504e470d0a1a0a" ||
    bytes.toString("ascii", 0, 5) === "%PDF-" ||
    (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP");
}

function parseIdentity(input: Record<string, unknown>) {
  const { name, roadAddress } = permitInput(input);
  const formattedNumber = typeof input.businessNumber === "string" ? input.businessNumber.trim() : "";
  if (!/^(?:\d{10}|\d{3}-\d{2}-\d{5})$/.test(formattedNumber)) reject("사업자등록번호 10자리를 확인하세요.");
  return { name, roadAddress, businessNumber: formattedNumber.replace(/-/g, "") };
}

function parseRegistration(input: Record<string, unknown>): Omit<StoreRegistration, "certificate"> {
  const { name, roadAddress, businessNumber } = parseIdentity(input);
  if ((input.certificate != null || businessNumber !== demoNumber) && !isCertificate(input.certificate)) {
    reject("사업자등록증을 JPG, PNG, WebP 또는 PDF 파일로 첨부하세요. 최대 2MB입니다.");
  }
  const { capacity, seat, averageSpendWon, lateAverageSpendWon, benefitKind, benefitWon } = input;
  if (typeof capacity !== "number" || !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 30 ||
      !onboardingSeatLabels.some(label => label === seat) ||
      ![averageSpendWon, lateAverageSpendWon].every(value =>
        typeof value === "number" && Number.isSafeInteger(value) && value >= 1000 && value <= 1_000_000)) {
    reject("최대 인원, 자리 종류, 평상시·심야 1인 평균 결제액을 확인하세요.");
  }
  if (benefitKind !== "side" && benefitKind !== "coupon" && benefitKind !== "percentage") {
    reject("요요 기준 혜택을 선택하세요.");
  }
  const ranges = [benefitRange(capacity, averageSpendWon as number), benefitRange(capacity, lateAverageSpendWon as number)];
  const valid = benefitKind === "percentage"
    ? benefitWon === null && ranges.every(range => range.min <= range.max)
    : typeof benefitWon === "number" && ranges.every(range => amountInBenefitRange(benefitWon, range));
  if (!valid) throw new MatchError(422, "BENEFIT_OUT_OF_RANGE", "평상시와 심야 기준을 모두 충족하는 혜택을 선택하세요.");
  return {
    name, roadAddress, businessNumber, capacity,
    seat: seat as StoreRegistration["seat"],
    averageSpendWon: averageSpendWon as number, lateAverageSpendWon: lateAverageSpendWon as number,
    benefitKind: benefitKind as OnboardingBenefitKind, benefitWon: benefitWon as number | null,
  };
}

export function onboardingRoutes(
  repository: Awaited<ReturnType<typeof createMatchingRepository>>,
  provider: Provider,
  signer: Pick<ReturnType<typeof createSessionSigner>, "read">,
  publicOrigin?: string,
) {
  async function verify(input: ReturnType<typeof parseIdentity>): Promise<"live" | "demo"> {
    const [business, permit] = await Promise.all([
      provider.business(input.businessNumber),
      provider.permit({ name: input.name, roadAddress: input.roadAddress }),
    ]);
    const isDemo = input.businessNumber === demoNumber && business.source === "demo" && business.reason === "sample" &&
      permit.source === "demo" && permit.reason === "sample";
    const isLive = business.source === "live" && permit.source === "live";
    if ([business, permit].some(result => result.source === "demo" && result.reason === "provider_unavailable")) {
      throw new MatchError(503, "VERIFICATION_UNAVAILABLE", "인증 기관에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.");
    }
    if ((!isDemo && !isLive) || business.data.status !== "active" || permit.data.status !== "open") {
      throw new MatchError(422, "STORE_NOT_VERIFIED", "사업자 상태와 음식점 인허가의 영업 중 여부가 모두 확인돼야 등록할 수 있어요.");
    }
    return isDemo ? "demo" : "live";

  }

  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    try {
      const method = path === onboardingApi.status ? "GET" : "POST";
      if (request.method !== method) {
        response.setHeader("Allow", method);
        return json(response, 405, { error: "METHOD_NOT_ALLOWED", message: "지원하지 않는 요청이에요." });
      }
      const origin = publicOrigin ?? `http://${request.headers.host}`;
      const owner = signer.read(request);
      if (owner?.role !== "owner" || (request.headers.origin && request.headers.origin !== origin)) {
        return json(response, 403, { error: "FORBIDDEN", message: "사장님 화면에서 진행해 주세요." });
      }
      if (path === onboardingApi.status) return json(response, 200, await repository.registrationStatus(owner.id));
      if (path === onboardingApi.selectDemo) {
        const { useDemo } = await readInput(request);
        if (typeof useDemo !== "boolean") reject("매장을 다시 선택해 주세요.");
        await repository.selectDemo(owner.id, useDemo);
        return json(response, 200, await repository.registrationStatus(owner.id));
      }

      if (path === onboardingApi.verify) {
        const source = await verify(parseIdentity(await readInput(request)));
        return json(response, 200, { source });
      }
      const input = parseRegistration(await readInput(request, maxBodyBytes));
      const status = await repository.registrationStatus(owner.id);
      if (status.registered) throw new MatchError(409, "ALREADY_REGISTERED", "이미 등록한 매장이 있어요. 사장님 화면으로 이동하세요.");
      const source = await verify(input);
      await repository.registerStore(owner.id, input, source);
      return json(response, 201, { source });
    } catch (error) {
      if (error instanceof MatchError) return json(response, error.status, { error: error.code, message: error.message });
      if (error instanceof InputError) return json(response, error.status, { error: "INVALID_INPUT", message: error.message });
      return json(response, 500, { error: "ONBOARDING_ERROR", message: "매장을 저장하지 못했어요. 잠시 후 다시 시도해 주세요." });
    }
  };
}
