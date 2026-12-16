import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createMatchingRepository } from "../apps/server/src/matching/repository.ts";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { api, type Role, type AcceptedOffer, type Snapshot, type Publish } from "../packages/contracts/index.ts";

const venue = { latitude: 37.5445, longitude: 127.0559 };

async function session(client: APIRequestContext, role: Role) {
  expect((await client.post(api.session, { data: { role } })).ok()).toBeTruthy();
}

async function snapshot(client: APIRequestContext, role: Role): Promise<Snapshot> {
  const response = await client.get(api.snapshot, { headers: { "X-Yoyo-Role": role } });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

const mapTestKey = "yoyo-e2e-map";
const checkMap = process.env.VITE_KAKAO_MAP_JS_KEY === mapTestKey;

async function stubKakaoMap(page: Page) {
  await page.route("https://dapi.kakao.com/v2/maps/sdk.js?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("appkey")).toBe(mapTestKey);
    expect(params.get("autoload")).toBe("false");
    await route.fulfill({ contentType: "application/javascript", body: `(() => {
      let canvas;
      class Map {
        constructor(element) { canvas = element; }
        panTo() { canvas.dataset.panned = "true"; }
      }
      class Marker {
        constructor(options) {
          this.element = document.createElement("button");
          this.element.textContent = options.title;
          this.element.dataset.testid = "map-test-marker";
          canvas.append(this.element);
        }
        setMap() { this.element.remove(); }
      }
      class CustomOverlay {
        constructor({ position, content }) {
          this.element = content;
          this.element.dataset.coordinates = position.coordinates.join(",");
          canvas.append(content);
        }
        setMap() { this.element.remove(); }
      }
      class LatLng {
        constructor(latitude, longitude) { this.coordinates = [latitude, longitude]; }
      }
      window.kakao = { maps: { Map, Marker, CustomOverlay, LatLng, load: callback => callback(),
        event: {
          addListener(marker, event, handler) {
            if (event === "tilesloaded") queueMicrotask(handler);
            else marker.element.addEventListener(event, handler);
          },
          removeListener(marker, event, handler) {
            if (event !== "tilesloaded") marker.element.removeEventListener(event, handler);
          }
        }
      }};
    })();` });
  });
}

test("발행 → 수락 → 도착 → 착석 → 쿠폰과 대시보드 동기화", async ({ browser, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(venue);
  const guest = await context.newPage();
  const ownerContext = await browser.newContext();
  const dashboardContext = await browser.newContext();
  try {
    const owner = await ownerContext.newPage();
    const dashboard = await dashboardContext.newPage();
    if (checkMap) await Promise.all([stubKakaoMap(guest), stubKakaoMap(dashboard)]);
    await Promise.all([guest.goto("/guest"), owner.goto("/owner"), dashboard.goto("/admin")]);
    if (!process.env.VITE_KAKAO_MAP_JS_KEY) {
      await expect(guest.getByText("지도 연결 전에도 아래 목록을 이용할 수 있어요.")).toBeVisible();
    }
    await expect(guest.getByText("실시간 연결", { exact: true })).toBeVisible();
    await expect(owner.getByText("실시간 연결", { exact: true })).toBeVisible();
    await expect(dashboard.getByText("실시간 연결", { exact: true })).toBeVisible();
    await owner.getByTestId("publish-request").click();
    await expect(guest.getByTestId("accept-request")).toBeVisible();
    if (checkMap) {
      const locate = guest.getByRole("button", { name: "내 위치 보기" });
      await expect(guest.getByRole("img", { name: "내 위치" })).toHaveCount(0);
      await locate.click();
      await expect(guest.getByRole("img", { name: "내 위치" })).toHaveAttribute("data-coordinates", `${venue.latitude},${venue.longitude}`);
      await expect(guest.getByText("지도에 내 위치를 표시했어요.")).toBeVisible();
      await context.setGeolocation({ latitude: 37.545, longitude: 127.056 });
      await locate.click();
      await expect(guest.getByRole("img", { name: "내 위치" })).toHaveAttribute("data-coordinates", "37.545,127.056");
      await expect(guest.getByRole("img", { name: "내 위치" })).toHaveCount(1);
      await context.setGeolocation(venue);
      await guest.evaluate(() => {
        Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
          configurable: true,
          value: (_success: PositionCallback, failure: PositionErrorCallback) =>
            failure({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError),
        });
      });
      await locate.click();
      await expect(guest.getByText("브라우저에서 위치 권한을 허용한 뒤 다시 시도해 주세요.")).toBeVisible();
      await guest.getByTestId("map-test-marker").click();
      const mapButton = guest.getByRole("button", { name: "요요 시연 매장 지도에서 보기" });
      await expect(mapButton).toBeFocused();
      await mapButton.click();
      await expect(guest.locator(".seongsu-map-canvas")).toHaveAttribute("data-panned", "true");
    }
    if (checkMap) {
      await guest.unroute("https://dapi.kakao.com/v2/maps/sdk.js?*");
      await guest.route("https://dapi.kakao.com/v2/maps/sdk.js?*", route => route.abort());
      await guest.reload();
      await expect(guest.getByText("지도를 불러오지 못했어요. 아래 목록은 계속 이용할 수 있어요.")).toBeVisible();
    }
    await guest.getByTestId("accept-request").click();
    await expect(owner.getByText("자리 확보", { exact: true })).toBeVisible();
    await owner.getByText("시연 매장 QR", { exact: true }).click();
    const qr = (await owner.getByTestId("venue-qr-value").innerText()).trim();
    const qrImage = await owner.getByRole("img", { name: "시연 매장 도착 인증 QR" }).getAttribute("src");
    expect(qrImage).toMatch(/^data:image\/png/);
    await guest.evaluate(source => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
        const image = new Image();
        image.src = source!;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 320;
        const drawing = canvas.getContext("2d")!;
        const draw = () => {
          drawing.imageSmoothingEnabled = false;
          drawing.drawImage(image, 0, 0, 320, 320);
        };
        const stream = canvas.captureStream(5);
        draw();
        const timer = setInterval(draw, 150);
        for (const track of stream.getTracks()) {
          const original = track.stop.bind(track);
          track.stop = () => { clearInterval(timer); original(); };
        }
        return stream;
      } });
    }, qrImage);
    await guest.getByRole("button", { name: "카메라로 스캔" }).click();
    await expect(guest.getByLabel("매장 QR 값")).toHaveValue(qr);
    await guest.getByTestId("scan-arrival-qr").click();
    await expect(owner.getByTestId("confirm-seating")).toBeVisible();
    await owner.getByTestId("confirm-seating").click();
    await expect(guest.getByTestId("benefit-coupon")).toContainText("4,000원");
    await expect(dashboard.getByTestId("dashboard-real-match")).toContainText("실제 매칭");
    if (checkMap) {
      await expect(dashboard.getByRole("button", { name: "내 위치 보기" })).toHaveCount(0);
      await dashboard.getByTestId("map-test-marker").click();
      await expect(dashboard.getByTestId("dashboard-real-match")).toHaveClass(/map-selected/);
      await dashboard.getByRole("button", { name: "요요 시연 매장 지도에서 보기" }).click();
      await expect(dashboard.locator(".seongsu-map-canvas")).toHaveAttribute("data-panned", "true");

    }
    await guest.reload();
    await expect(guest.getByTestId("benefit-coupon")).toBeVisible();
  } finally {
    await ownerContext.close();
    await dashboardContext.close();
  }
});

test("@api 기준선 거절, 동시 수락 100건, 멱등 키, 잘못된 QR과 중복 도착", async ({ playwright, baseURL }) => {
  const owner = await playwright.request.newContext({ baseURL });
  const guests: APIRequestContext[] = [];
  try {
    for (let index = 0; index < 100; index++) {
      guests.push(await playwright.request.newContext({ baseURL }));
    }
    await Promise.all([session(owner, "owner"), ...guests.map(guest => session(guest, "guest"))]);
    const ownerHeaders = { "X-Yoyo-Role": "owner" };
    const guestHeaders = { "X-Yoyo-Role": "guest" };
    const state = await snapshot(owner, "owner");
    const table = state.tables.find(table => table.available);
    expect(table, "a free demo table").toBeDefined();
    if (!table) throw new Error("Demo seed has no available table");
    const publish: Publish = { tableId: table.id, partySize: 4, benefit: "preset" };
    expect((await owner.post(api.offers, { headers: ownerHeaders, data: { ...publish, partySize: 1 } })).status()).toBe(422);
    expect((await owner.post(api.offers, { headers: ownerHeaders, data: { ...publish, benefit: "liquor" } })).status()).toBe(422);
    expect((await guests[0].post(api.offers, { headers: guestHeaders, data: publish })).status()).toBe(403);
    const created = await owner.post(api.offers, { headers: ownerHeaders, data: publish });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const contenders = guests.map(client => ({ client, headers: { ...guestHeaders, "Idempotency-Key": randomUUID() } }));
    const results = await Promise.all(contenders.map(({ client, headers }) => client.post(api.accept(id), { headers })));
    expect(results.map(result => result.status()).sort()).toEqual([200, ...Array<number>(99).fill(409)]);
    const conflicts = await Promise.all(results.filter(result => result.status() === 409).map(result => result.json()));
    expect(conflicts.map(body => body.error)).toEqual(Array<string>(99).fill("SEAT_TAKEN"));

    const winnerIndex = results.findIndex(result => result.ok());
    const winner = contenders[winnerIndex];
    const accepted: AcceptedOffer = await results[winnerIndex].json();
    expect(await (await winner.client.post(api.accept(id), { headers: winner.headers })).json()).toEqual(accepted);

    const holds = (await snapshot(owner, "owner")).matches.filter(match => match.state === "held");
    expect(holds.map(match => match.id)).toEqual([accepted.id]);
    const match = (await snapshot(winner.client, "guest")).matches[0];
    expect(match).toMatchObject({ id: accepted.id, state: "held", arrivalToken: expect.any(String) });
    expect(Date.parse(match.holdUntil)).toBeGreaterThan(Date.now());
    const tooEarly = await owner.post(api.seat(match.id), { headers: ownerHeaders });
    expect(tooEarly.status()).toBe(409);
    expect(await tooEarly.json()).toMatchObject({ error: "MATCH_NOT_SEATABLE" });
    const arrival = { ...venue, qr: state.venueQr, token: match.arrivalToken };
    const url = api.arrive(match.id);
    expect((await winner.client.post(url, { headers: guestHeaders, data: { ...arrival, qr: "another-store" } })).status()).toBe(422);
    expect((await winner.client.post(url, { headers: guestHeaders, data: { ...arrival, latitude: 0 } })).status()).toBe(422);
    expect((await winner.client.post(url, { headers: guestHeaders, data: arrival })).status()).toBe(200);
    const arrived = (await snapshot(winner.client, "guest")).matches.find(item => item.id === match.id);
    expect(arrived?.state).toBe("arrived");
    expect(arrived).not.toHaveProperty("arrivalToken");
    expect((await winner.client.post(url, { headers: guestHeaders, data: arrival })).status()).toBe(409);
    expect((await owner.post(api.seat(match.id), { headers: ownerHeaders })).status()).toBe(200);
    expect((await owner.post(api.seat(match.id), { headers: ownerHeaders })).status()).toBe(200);
  } finally {
    await Promise.all([owner, ...guests].map(client => client.dispose()));
  }
});

test("@api 도착 후 10분 착석 경계와 수동·자동 확정 경합", async () => {
  const db = new PGlite();
  const repository = await createMatchingRepository(undefined, db);
  try {
    const owner = { id: randomUUID(), role: "owner" } as const;
    const dashboard = { id: randomUUID(), role: "dashboard" } as const;

    async function arrivedMatch() {
      const guest = { id: randomUUID(), role: "guest" } as const;
      const table = (await repository.snapshot(owner)).tables.find(item => item.available);
      if (!table) throw new Error("No available demo table");
      const offer = await repository.publish({ tableId: table.id, partySize: 4, benefit: "preset" });
      const id = await repository.accept(guest, offer, randomUUID());
      await repository.arrive(guest, id);
      return id;
    }

    async function backdateArrival(id: string, seconds: number) {
      const { rows } = await db.query<{ deadline: Date }>(`UPDATE matches
        SET arrived_at = statement_timestamp() - make_interval(secs => $2)
        WHERE id = $1 RETURNING arrived_at + interval '10 minutes' AS deadline`, [id, seconds]);
      return rows[0].deadline.toISOString();
    }

    const manual = await arrivedMatch();
    const manualDeadline = await backdateArrival(manual, 595);
    expect(await repository.advanceTime()).toBe(false);
    expect((await repository.snapshot(owner)).matches).toContainEqual(expect.objectContaining({ id: manual, state: "arrived" }));
    await repository.seat(manual);
    const manualMatch = (await repository.snapshot(dashboard)).matches.find(match => match.id === manual);
    expect(manualMatch?.seatedAt).toBeTruthy();
    expect(Date.parse(manualMatch?.seatedAt ?? "")).toBeLessThan(Date.parse(manualDeadline));

    const lateManual = await arrivedMatch();
    const lateManualDeadline = await backdateArrival(lateManual, 601);
    await repository.seat(lateManual);
    expect(await repository.advanceTime()).toBe(false);

    const contested = await arrivedMatch();
    const contestedDeadline = await backdateArrival(contested, 600);
    await Promise.all([repository.advanceTime(), repository.seat(contested), repository.seat(contested)]);
    expect(await repository.advanceTime()).toBe(false);

    const feed = (await repository.snapshot(dashboard)).matches;
    expect(feed).toHaveLength(3);
    expect(feed).toContainEqual(expect.objectContaining({ id: manual, seatedAt: manualMatch?.seatedAt }));
    expect(feed).toContainEqual(expect.objectContaining({ id: lateManual, seatedAt: lateManualDeadline }));
    expect(feed).toContainEqual(expect.objectContaining({ id: contested, seatedAt: contestedDeadline }));
  } finally {
    await repository.close();
  }
});
