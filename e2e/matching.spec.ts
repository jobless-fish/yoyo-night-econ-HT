import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createMatchingRepository } from "../apps/server/src/matching/repository.ts";
import { expect, test, type APIRequestContext } from "@playwright/test";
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

test("발행 → 수락 → 도착 → 착석 → 쿠폰과 대시보드 동기화", async ({ browser, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(venue);
  const guest = await context.newPage();
  const ownerContext = await browser.newContext();
  const dashboardContext = await browser.newContext();
  try {
    const owner = await ownerContext.newPage();
    const dashboard = await dashboardContext.newPage();
    await Promise.all([guest.goto("/guest"), owner.goto("/owner"), dashboard.goto("/admin")]);
    await expect(guest.getByText("실시간 연결", { exact: true })).toBeVisible();
    await expect(owner.getByText("실시간 연결", { exact: true })).toBeVisible();
    await expect(dashboard.getByText("실시간 연결", { exact: true })).toBeVisible();
    await owner.getByTestId("publish-request").click();
    await expect(guest.getByTestId("accept-request")).toBeVisible();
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
