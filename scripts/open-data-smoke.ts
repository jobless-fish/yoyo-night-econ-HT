import { createOpenDataProviders } from "../apps/server/src/opendata/providers.ts";
import type { OpenDataResult } from "../packages/contracts/index.ts";

function failureKind(error: unknown) {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
    const cause = error.cause;
    if (cause && typeof cause === "object" && "code" in cause) {
      switch (cause.code) {
        case "ENOTFOUND":
        case "EAI_AGAIN": return "dns";
        case "CERT_HAS_EXPIRED":
        case "ERR_TLS_CERT_ALTNAME_INVALID":
        case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
        case "SELF_SIGNED_CERT_IN_CHAIN":
        case "ERR_SSL_WRONG_VERSION_NUMBER": return "tls";
        case "UND_ERR_CONNECT_TIMEOUT":
        case "ETIMEDOUT": return "timeout";
      }
    }
  }
  return "connection";
}

async function check(label: string, lookup: (
  providers: ReturnType<typeof createOpenDataProviders>,
) => Promise<OpenDataResult<unknown>>) {
  let httpStatus: number | undefined;
  let transportFailure: string | undefined;
  let permitResultCode: string | undefined;
  let permitResponseFormat: "json" | "xml" | "other" | undefined;

  const providers = createOpenDataProviders({
    seoulKey: process.env.SEOUL_OPEN_DATA_KEY,
    seoulBase: process.env.SEOUL_CITYDATA_BASE_URL || undefined,
    permitKey: process.env.MOIS_RESTAURANT_API_KEY,
    ntsKey: process.env.NTS_BUSINESS_STATUS_API_KEY,
    allowLiveChecks: true,
    fetch: async (input, options) => {
      try {
        const response = await fetch(input, options);
        httpStatus = response.status;
        if (label === "MOIS restaurant license" && response.ok) {
          const body = (await response.clone().text()).trim();
          permitResponseFormat = body.startsWith("{") ? "json" : body.startsWith("<") ? "xml" : "other";
          let code = /<(?:resultCode|returnReasonCode)>\s*(\d{1,3})\s*<\//.exec(body)?.[1];
          if (permitResponseFormat === "json") {
            try {
              const parsed = JSON.parse(body);
              code = parsed?.response?.header?.resultCode ?? parsed?.header?.resultCode;
            } catch {
              // 원문은 출력하지 않습니다.
            }
          }
          if (/^\d{1,3}$/.test(String(code))) permitResultCode = String(code);
        }
        return response;
      } catch (error) {
        transportFailure = failureKind(error);
        throw error;
      }
    },
  });

  try {
    const result = await lookup(providers);
    if (result.source === "live") {
      console.log(`${label}: live | dataset=${result.provider.datasetId} | checked=${result.checkedAt}`);
      return true;
    }
    const detail = transportFailure ?? (httpStatus !== undefined
      ? (httpStatus >= 200 && httpStatus < 300 ? `response_unrecognized (HTTP ${httpStatus})` : `HTTP ${httpStatus}`)
      : result.reason);
    const permitDetail = permitResponseFormat
      ? ` | format=${permitResponseFormat}${permitResultCode ? ` | result_code=${permitResultCode}` : ""}`
      : "";
    console.log(`${label}: demo | ${result.reason} | ${detail}${permitDetail}`);
    return false;
  } catch {
    // Unexpected exceptions may include credential-bearing request URLs.
    console.log(`${label}: failed | unexpected_error`);
    return false;
  }
}

const verified = await Promise.all([
  check("Seoul crowd", providers => providers.crowd()),
  check("MOIS restaurant license", providers => providers.permit({
    // A negative lookup proves that the vendor accepted the request without exposing a real business.
    name: "요요 연결 점검용 가상 매장",
    roadAddress: "서울특별시 성동구 연결점검로 1",
  })),
  check("NTS business status", providers => providers.business("0000000000")),
]);
if (verified.some(ok => !ok)) process.exitCode = 1;
