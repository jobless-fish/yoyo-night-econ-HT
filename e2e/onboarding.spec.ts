import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { api, onboardingApi, type Snapshot, type StoreRegistration } from "../packages/contracts/index.ts";
import { createMatchingRepository } from "../apps/server/src/matching/repository.ts";
import { onboardingRoutes } from "../apps/server/src/onboarding/routes.ts";
import { createOpenDataProviders } from "../apps/server/src/opendata/providers.ts";
import { createSessionSigner } from "../apps/server/src/session/routes.ts";

const ownerHeaders = { "X-Yoyo-Role": "owner" };

test("O1~O3 시연 매장 등록, 혜택 범위 확인, 저장한 매장으로 발행", async ({ page, browser }) => {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "시연 정보 입력" }).click();
  await page.getByRole("button", { name: "영업 상태 확인" }).click();
  await expect(page.getByText("영업 중 · 시연 값", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "이 가게로 등록" }).click();
  for (let step = 1; step <= 4; step++) {
    await expect(page.getByRole("heading", { name: `매장 설정 ${step}/4` })).toBeVisible();
    await page.getByRole("button", { name: "계속", exact: true }).click();
  }
  await page.getByLabel("혜택 종류").selectOption("coupon");
  await page.getByLabel("혜택 금액(원) 직접 입력").fill("24000");
  await expect(page.getByRole("button", { name: "설정 저장" })).toBeDisabled();
  await page.getByLabel("혜택 금액(원) 직접 입력").fill("4000");
  await page.getByRole("button", { name: "설정 저장" }).click();
  await expect(page.getByRole("heading", { name: "설정이 완료됐어요!" })).toBeVisible();
  await page.getByRole("button", { name: "매칭요청 보내기" }).click();
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByLabel("기준 혜택")).toHaveText("금액 쿠폰");
  const saved = await page.request.get(api.snapshot, { headers: ownerHeaders });
  const snapshot = await saved.json() as Snapshot;
  expect(snapshot.tables).toHaveLength(1);

  const outsider = await browser.newContext();
  try {
    await outsider.request.post(api.session, { data: { role: "owner" } });
    const rejected = await outsider.request.post(api.offers, {
      headers: ownerHeaders,
      data: { tableId: snapshot.tables[0].id, partySize: 4, benefit: "preset" },
    });
    expect(rejected.status()).toBe(400);
  } finally {
    await outsider.close();
  }

  await page.getByTestId("publish-request").click();
  await expect(page.getByText(/매칭요청 전송됨/)).toBeVisible();

  const guest = await browser.newContext();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto(new URL("/guest", page.url()).href);
    await expect(guestPage.locator(".offer").filter({ hasText: "요요 시연 매장" }).filter({ hasText: "금액 쿠폰 · 4,000원" })).toBeVisible();
  } finally {
    await guest.close();
  }

  await page.goto("/onboarding");
  await page.getByRole("button", { name: "시연용 원클릭 로그인" }).click();
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByLabel("테이블").locator("option")).toHaveCount(4);
});

test("@api 가입 저장에서 폐업·미확인·범위 밖 혜택을 거절", async ({ playwright }) => {
  const repository = await createMatchingRepository();
  const signer = createSessionSigner(randomBytes(32), false);
  let state: "closed" | "unavailable" | "active" = "closed";
  const provider = createOpenDataProviders({
    permitKey: "fixture",
    ntsKey: "fixture",
    allowLiveChecks: true,
    fetch: async input => {
      const url = new URL(String(input));
      if (url.hostname === "apis.data.go.kr") {
        return Response.json({ response: { header: { resultCode: 0 }, body: {
          totalCount: 1, items: { item: [{
            BPLC_NM: "등록 테스트 매장", ROAD_NM_ADDR: "서울특별시 성동구 테스트로 1",
            SALS_STTS_NM: "영업/정상", SALS_STTS_CD: "01",
          }] },
        } } });
      }
      if (state === "unavailable") return new Response("", { status: 503 });
      return Response.json({ status_code: "OK", data: [{
        b_no: "0000000000", b_stt_cd: state === "closed" ? "03" : "01",
      }] });
    },
  });
  const route = onboardingRoutes(repository, provider, signer);
  const server = createServer((request, response) => {
    if (request.url === "/test-owner") {
      response.setHeader("Set-Cookie", signer.start(request, "owner"));
      return response.end();
    }
    void route(request, response, request.url ?? "");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test listener unavailable");
  const client = await playwright.request.newContext({ baseURL: `http://127.0.0.1:${address.port}` });
  try {
    await client.get("/test-owner");
    const input: StoreRegistration = {
      name: "등록 테스트 매장", roadAddress: "서울특별시 성동구 테스트로 1", businessNumber: "0000000000",
      certificate: Buffer.from("%PDF-1.7\n").toString("base64"),
      capacity: 4, seat: "테이블", averageSpendWon: 20000, lateAverageSpendWon: 18000,
      benefitKind: "coupon", benefitWon: 4000,
    };
    const post = (data: StoreRegistration) => client.post(onboardingApi.register, { headers: ownerHeaders, data });
    expect(await (await post(input)).json()).toMatchObject({ error: "STORE_NOT_VERIFIED" });
    state = "unavailable";
    const verify = await client.post(onboardingApi.verify, {
      headers: ownerHeaders,
      data: { name: input.name, roadAddress: input.roadAddress, businessNumber: input.businessNumber },
    });
    expect(verify.status()).toBe(503);
    expect(await verify.json()).toMatchObject({ error: "VERIFICATION_UNAVAILABLE" });
    const unavailable = await post(input);
    expect(unavailable.status()).toBe(503);
    expect(await unavailable.json()).toMatchObject({ error: "VERIFICATION_UNAVAILABLE" });
    state = "active";
    expect(await (await post({ ...input, benefitWon: 24000 })).json()).toMatchObject({ error: "BENEFIT_OUT_OF_RANGE" });
    expect((await post({ ...input, certificate: null })).status()).toBe(400);
    expect((await client.get(onboardingApi.status, { headers: ownerHeaders }).then(result => result.json())).registered).toBe(false);
    const saved = await post(input);
    expect(saved.status()).toBe(201);
    expect(await saved.json()).toEqual({ source: "live" });
    expect(await (await post(input)).json()).toMatchObject({ error: "ALREADY_REGISTERED" });
  } finally {
    await client.dispose();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await repository.close();
  }
});
