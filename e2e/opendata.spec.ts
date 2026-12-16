import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { openDataApi } from "../packages/contracts/index.ts";
import { createOpenDataProviders } from "../apps/server/src/opendata/providers.ts";
import { openDataRoutes } from "../apps/server/src/opendata/routes.ts";
import { createSessionSigner } from "../apps/server/src/session/routes.ts";

const fixtureAddress = "서울특별시 성동구 시연길 1";
const fixtureName = "인허가 테스트 매장";
const fixtureBusinessNumber = "0000000000";

test("@api 서울 혼잡도 제공처 매핑, 동시 조회 캐시와 관측값 노후화", async () => {
  let calls = 0;
  let now = Date.parse("2026-12-16T22:14:00+09:00");
  const provider = createOpenDataProviders({
    seoulKey: "fixture-seoul",
    allowLiveChecks: true,
    clock: () => now,
    fetch: async input => {
      const url = new URL(String(input));
      expect(url.protocol).toBe("https:");
      expect(url.hostname).toBe("openapi.seoul.go.kr");
      expect(decodeURIComponent(url.pathname)).toBe("/fixture-seoul/json/citydata/1/5/성수카페거리");
      calls++;
      if (calls > 1) return new Response("", { status: 429 });
      return Response.json({ CITYDATA: {
        AREA_NM: "성수카페거리",
        LIVE_PPLTN_STTS: [{ AREA_CONGEST_LVL: "붐빔", PPLTN_TIME: "2026-12-16 22:00" }],
      } });
    },
  });

  const pair = await Promise.all([provider.crowd(), provider.crowd()]);
  expect(calls).toBe(1);
  expect(pair[0]).toEqual(pair[1]);
  expect(pair[0]).toMatchObject({
    source: "live", stale: false, observedAt: "2026-12-16T13:00:00.000Z",
    provider: { datasetId: "OA-21285" }, data: { area: "성수카페거리", level: "붐빔" },
  });
  now += 2 * 60_000;
  expect((await provider.crowd()).stale).toBe(true);
  expect(calls).toBe(1);
  now += 4 * 60_000;
  expect(await provider.crowd()).toMatchObject({
    source: "demo", reason: "provider_unavailable", observedAt: null, stale: true,
  });
  expect(calls).toBe(2);
});

test("@api 인허가와 사업자 상태의 실제 응답 매핑 및 부정 결과 보존", async () => {
  let closed = false;
  let duplicate = false;
  const provider = createOpenDataProviders({
    permitKey: "fixture%2Bpermit",
    ntsKey: "fixture-nts",
    allowLiveChecks: true,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "apis.data.go.kr") {
        expect(url.pathname).toBe("/1741000/general_restaurants/info");
        expect(url.searchParams.get("serviceKey")).toBe("fixture+permit");
        expect(url.searchParams.get("cond[BPLC_NM::LIKE]")).toBe(fixtureName);
        expect(url.searchParams.get("cond[ROAD_NM_ADDR::LIKE]")).toBe(fixtureAddress);
        const item = {
          BPLC_NM: fixtureName, ROAD_NM_ADDR: fixtureAddress,
          SALS_STTS_CD: "01", SALS_STTS_NM: "영업/정상", DAT_UPDT_PNT: "20261216120000",
        };
        return Response.json({ response: {
          header: { resultCode: "00" }, body: { totalCount: duplicate ? 2 : 1, items: { item: duplicate ? [item, item] : [item] } },
        } });
      }
      expect(url.hostname).toBe("api.odcloud.kr");
      expect(url.pathname).toBe("/api/nts-businessman/v1/status");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({ b_no: [fixtureBusinessNumber] });
      return Response.json({
        status_code: "OK",
        data: [{ b_no: fixtureBusinessNumber, b_stt_cd: closed ? "03" : "01" }],
      });
    },
  });

  const permit = await provider.permit({ name: fixtureName, roadAddress: fixtureAddress });
  const business = await provider.business(fixtureBusinessNumber);
  expect(permit).toMatchObject({
    source: "live", data: { status: "open" }, observedAt: "2026-12-16T03:00:00.000Z",
  });
  expect(business).toMatchObject({ source: "live", data: { status: "active" } });
  expect(JSON.stringify([permit, business])).not.toMatch(/fixture[-+%]|0000000000/);
  duplicate = true;
  closed = true;
  expect(await provider.permit({ name: fixtureName, roadAddress: fixtureAddress })).toMatchObject({
    source: "live", data: { status: "ambiguous" },
  });
  expect(await provider.business(fixtureBusinessNumber)).toMatchObject({ source: "live", data: { status: "closed" } });
});

test("@api 인허가 숫자 성공 코드와 평면 응답의 조회 결과 없음", async () => {
  let payload: unknown;
  const provider = createOpenDataProviders({
    permitKey: "fixture",
    allowLiveChecks: true,
    fetch: async () => Response.json(payload),
  });
  for (const resultCode of [0, "0", "00"]) {
    const result = { header: { resultCode }, body: { totalCount: "0" } };
    for (const shape of [result, { response: result }]) {
      payload = shape;
      expect(await provider.permit({ name: fixtureName, roadAddress: fixtureAddress })).toMatchObject({
        source: "live", data: { status: "not_found", detail: null },
      });
    }
  }
  for (const data of [
    { header: { resultCode: "10" }, body: { totalCount: 0 } },
    { header: { resultCode: 0 }, body: { totalCount: "" } },
  ]) {
    payload = data;
    expect(await provider.permit({ name: fixtureName, roadAddress: fixtureAddress })).toMatchObject({
      source: "demo", reason: "provider_unavailable", data: { status: "unverified" },
    });
  }
});

test("@api 공개 시연의 조회 권한과 시연값 표시, 실패 시 영업 확인 차단", async ({ playwright }) => {
  const signer = createSessionSigner(randomBytes(32), false);
  let sent = 0;
  const provider = createOpenDataProviders({
    permitKey: "fixture",
    ntsKey: "fixture",
    allowLiveChecks: false,
    fetch: async () => { sent++; return new Response("", { status: 503 }); },
  });
  const routes = openDataRoutes(provider, signer);
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    if (path === "/test-owner") {
      response.setHeader("Set-Cookie", signer.start(request, "owner"));
      return response.end();
    }
    void routes(request, response, path);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test listener unavailable");
  const client = await playwright.request.newContext({ baseURL: `http://127.0.0.1:${address.port}` });
  try {
    expect(await (await client.get(openDataApi.crowd)).json()).toMatchObject({
      source: "demo", reason: "not_configured", stale: true, observedAt: null,
    });
    expect((await client.post(openDataApi.business, { data: { businessNumber: "123-45-67890" } })).status()).toBe(403);
    await client.get("/test-owner");
    const headers = { "X-Yoyo-Role": "owner" };
    expect((await client.get(openDataApi.permit, { headers })).status()).toBe(405);
    expect((await client.post(openDataApi.business, { headers, data: { businessNumber: "bad" } })).status()).toBe(400);
    expect((await client.post(openDataApi.permit, { headers, data: { name: fixtureName, roadAddress: "부산광역시" } })).status()).toBe(400);
    expect(await (await client.post(openDataApi.business, { headers, data: { businessNumber: "123-45-67890" } })).json())
      .toMatchObject({ source: "demo", reason: "sample", data: { status: "active" } });
    expect(await (await client.post(openDataApi.business, { headers, data: { businessNumber: fixtureBusinessNumber } })).json())
      .toMatchObject({ source: "demo", reason: "preview_only", data: { status: "unverified" } });
    expect(await (await client.post(openDataApi.permit, { headers, data: { name: fixtureName, roadAddress: fixtureAddress } })).json())
      .toMatchObject({ source: "demo", reason: "preview_only", data: { status: "unverified" } });
    expect(sent).toBe(0);
  } finally {
    await client.dispose();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }

  const failing = createOpenDataProviders({
    permitKey: "fixture",
    ntsKey: "fixture",
    allowLiveChecks: true,
    fetch: async () => new Response("", { status: 503 }),
  });
  expect(await failing.permit({ name: fixtureName, roadAddress: fixtureAddress })).toMatchObject({
    source: "demo", reason: "provider_unavailable", data: { status: "unverified" },
  });
  expect(await failing.business(fixtureBusinessNumber)).toMatchObject({
    source: "demo", reason: "provider_unavailable", data: { status: "unverified" },
  });
});
