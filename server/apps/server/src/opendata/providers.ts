import type {
  BusinessData, CrowdData, OpenDataProvider, OpenDataResult, PermitData, PermitQuery,
} from "../../../../packages/contracts/index.ts";

const cityArea = "성수카페거리";
const demoBusinessNumber = "1234567890";
const cacheTimeMs = 5 * 60_000;
const staleAfterMs = 15 * 60_000;
const providers = {
  crowd: {
    name: "서울 열린데이터광장 · 서울시 실시간 도시데이터",
    url: "https://data.seoul.go.kr/dataList/OA-21285/A/1/datasetView.do",
    datasetId: "OA-21285",
  },
  permit: {
    name: "행정안전부 · 일반음식점 인허가",
    url: "https://www.data.go.kr/data/15154916/openapi.do",
    datasetId: "15154916",
  },
  business: {
    name: "국세청 · 사업자등록 상태조회",
    url: "https://www.data.go.kr/data/15081808/openapi.do",
    datasetId: "15081808",
  },
} satisfies Record<string, OpenDataProvider>;

type DemoReason = Extract<OpenDataResult<unknown>, { source: "demo" }>["reason"];
type Config = {
  seoulKey?: string;
  seoulBase?: string;
  permitKey?: string;
  ntsKey?: string;
  allowLiveChecks: boolean;
  fetch?: typeof fetch;
  clock?: () => number;
};

function record(input: unknown): Record<string, unknown> | undefined {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
}

function text(input: unknown) {
  return typeof input === "string" ? input.trim() : "";
}

function isoSeoul(input: unknown): string | null {
  const local = text(input);
  const digits = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(local);
  const value = digits ? `${digits[1]}-${digits[2]}-${digits[3]}T${digits[4]}:${digits[5]}:${digits[6]}` :
    local.replace(" ", "T");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)) return null;
  const timestamp = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}+09:00`);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

// 공공데이터포털은 같은 키의 인코딩·디코딩 복사본을 제공합니다.
function decodedKey(key: string) {
  try {
    return decodeURIComponent(key.trim());
  } catch {
    return key.trim();
  }
}

function normalized(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

export function createOpenDataProviders(config: Config) {
  const fetchProvider = config.fetch ?? fetch;
  const clock = config.clock ?? Date.now;
  let cachedCrowd: { cachedAt: number; result: OpenDataResult<CrowdData> } | undefined;
  let pendingCrowd: Promise<OpenDataResult<CrowdData>> | undefined;

  async function read(upstream: URL, init?: RequestInit) {
    const response = await fetchProvider(upstream, {
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
      signal: AbortSignal.timeout(4500),
      redirect: "error",
    });
    if (!response.ok) throw new Error("Upstream HTTP error");
    return record(await response.json());
  }

  function demo<T>(provider: OpenDataProvider, data: T, reason: DemoReason): OpenDataResult<T> {
    return { source: "demo", reason, provider, checkedAt: new Date(clock()).toISOString(), observedAt: null, stale: true, data };
  }

  function live<T>(provider: OpenDataProvider, data: T, observedAt: string | null, stale = false): OpenDataResult<T> {
    return { source: "live", provider, checkedAt: new Date(clock()).toISOString(), observedAt, stale, data };
  }

  function crowdFreshness(result: OpenDataResult<CrowdData>): OpenDataResult<CrowdData> {
    return {
      ...result,
      stale: !result.observedAt || clock() - Date.parse(result.observedAt) >= staleAfterMs,
    };
  }

  async function fetchCrowd(): Promise<OpenDataResult<CrowdData>> {
    const fixture = { area: cityArea, level: "약간 붐빔" };
    if (!config.seoulKey?.trim()) return demo(providers.crowd, fixture, "not_configured");
    try {
      // 서울 열린데이터광장 Open API(8088)는 HTTP만 받는다(HTTPS 접속 시 TLS 오류). 그 공식 호스트만 http를 허용한다.
      const base = new URL(config.seoulBase?.trim() || "http://openapi.seoul.go.kr:8088/");
      const official = base.protocol === "http:" && base.hostname === "openapi.seoul.go.kr";
      if ((base.protocol !== "https:" && !official) || base.username || base.password || base.search || base.hash) {
        throw new Error("HTTPS Seoul data endpoint required");
      }
      const segments = [config.seoulKey.trim(), "json", "citydata", "1", "5", cityArea];
      base.pathname = `${base.pathname.replace(/\/$/, "")}/${segments.map(encodeURIComponent).join("/")}`;
      const payload = await read(base);
      const city = record(payload?.CITYDATA);
      const population = city?.LIVE_PPLTN_STTS;
      const values = Array.isArray(population) ? record(population[0]) : record(population);
      const level = text(values?.AREA_CONGEST_LVL);
      const observedAt = isoSeoul(values?.PPLTN_TIME);
      const area = text(city?.AREA_NM) || text(values?.AREA_NM);
      if (area !== cityArea || !level || !observedAt) throw new Error("Invalid Seoul data");
      return crowdFreshness(live(providers.crowd, { area, level }, observedAt));
    } catch {
      return demo(providers.crowd, fixture, "provider_unavailable");
    }
  }

  return {
    async crowd() {
      if (cachedCrowd && clock() - cachedCrowd.cachedAt < cacheTimeMs) {
        return crowdFreshness(cachedCrowd.result);
      }
      pendingCrowd ??= fetchCrowd().then(result => {
        cachedCrowd = { cachedAt: clock(), result };
        return result;
      }).finally(() => { pendingCrowd = undefined; });
      return pendingCrowd;
    },
    async permit(input: PermitQuery): Promise<OpenDataResult<PermitData>> {
      if (normalized(input.name) === "요요시연매장") {
        return demo(providers.permit, { status: "open", detail: "영업 (시연 값)" }, "sample");
      }
      const unverified: PermitData = { status: "unverified", detail: null };
      if (!config.allowLiveChecks) return demo(providers.permit, unverified, "preview_only");
      if (!config.permitKey?.trim()) return demo(providers.permit, unverified, "not_configured");
      try {
        // The Seoul catalogue links this original local-government licensing service.
        const url = new URL("https://apis.data.go.kr/1741000/general_restaurants/info");
        url.search = new URLSearchParams({
          serviceKey: decodedKey(config.permitKey),
          pageNo: "1",
          numOfRows: "100",
          returnType: "json",
          "cond[BPLC_NM::LIKE]": input.name,
          "cond[ROAD_NM_ADDR::LIKE]": input.roadAddress,
        }).toString();
        const response = await read(url);
        const payload = record(response?.response) ?? response;
        const header = record(payload?.header);
        const body = record(payload?.body);
        const rawCount = body?.totalCount;
        const count = typeof rawCount === "number" ? rawCount :
          /^\d+$/.test(text(rawCount)) ? Number(rawCount) : NaN;
        const resultCode = header?.resultCode;
        const success = resultCode === 0 || ["0", "00"].includes(text(resultCode));
        if (!success || !Number.isSafeInteger(count) || count < 0) {
          throw new Error("Invalid permit response");
        }
        if (!count) return live(providers.permit, { status: "not_found", detail: null }, null);
        const items = record(body?.items)?.item;
        if (!Array.isArray(items)) throw new Error("Missing permit rows");
        if (count > items.length) return live(providers.permit, { status: "ambiguous", detail: null }, null);
        const matched = items.map(record).filter(row =>
          normalized(text(row?.BPLC_NM)) === normalized(input.name) &&
          normalized(text(row?.ROAD_NM_ADDR)) === normalized(input.roadAddress));
        if (matched.length !== 1) {
          return live(providers.permit, { status: matched.length > 1 ? "ambiguous" : "not_found", detail: null }, null);
        }
        const row = matched[0];
        const detail = text(row?.SALS_STTS_NM);
        const code = text(row?.SALS_STTS_CD);
        const status = code === "01" && ["영업/정상", "영업", "정상"].includes(detail) ? "open" :
          code && detail ? "inactive" : "unverified";
        return live(providers.permit, { status, detail: detail || null }, isoSeoul(row?.DAT_UPDT_PNT));
      } catch {
        return demo(providers.permit, unverified, "provider_unavailable");
      }
    },
    async business(number: string): Promise<OpenDataResult<BusinessData>> {
      if (number === demoBusinessNumber) return demo(providers.business, { status: "active" }, "sample");
      const unverified: BusinessData = { status: "unverified" };
      if (!config.allowLiveChecks) return demo(providers.business, unverified, "preview_only");
      if (!config.ntsKey?.trim()) return demo(providers.business, unverified, "not_configured");
      try {
        const url = new URL("https://api.odcloud.kr/api/nts-businessman/v1/status");
        url.searchParams.set("serviceKey", decodedKey(config.ntsKey));
        const payload = await read(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ b_no: [number] }),
        });
        const values = payload?.data;
        const row = Array.isArray(values) ? record(values[0]) : undefined;
        if (payload?.status_code !== "OK" || row?.b_no !== number) throw new Error("Invalid status response");
        const code = text(row.b_stt_cd);
        const status = code === "01" ? "active" : code === "02" ? "suspended" : code === "03" ? "closed" :
          !code && text(row.tax_type).includes("등록되지 않은") ? "not_found" : "unverified";
        return live(providers.business, { status }, null);
      } catch {
        return demo(providers.business, unverified, "provider_unavailable");
      }
    },
  };
}
