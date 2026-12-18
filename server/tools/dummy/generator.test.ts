import { test } from "node:test";
import assert from "node:assert/strict";
import { benefitIsValid, DUMMY_STORE_COUNT, dummyStores, generateDummyEvents, isOpenHour, recentDummyFeed, seoulHour } from "./generator.ts";

const night = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 18, h - 9, m)); // 서울 시각 12/18 h:m

test("더미매장 이름과 수 (20~30곳, '더미매장 NN')", () => {
  const stores = dummyStores();
  assert.ok(DUMMY_STORE_COUNT >= 20 && DUMMY_STORE_COUNT <= 30);
  assert.equal(stores.length, DUMMY_STORE_COUNT);
  for (const store of stores) assert.match(store.name, /^더미매장 \d{2}$/);
  assert.equal(new Set(stores.map(s => s.name)).size, stores.length);
});

test("개방 시간 17~19 · 21~24시만 생성", () => {
  const events = generateDummyEvents(night(16), night(24 + 1));
  assert.ok(events.length > 100);
  for (const e of events) assert.ok(isOpenHour(new Date(e.at)), e.at);
  assert.equal(generateDummyEvents(night(19), night(21)).length, 0);
  assert.ok(events.some(e => seoulHour(new Date(e.at)) === 23));
});

test("혜택 100% 기준선 안 · 주류 없음", () => {
  const stores = dummyStores();
  const events = generateDummyEvents(night(17), night(24));
  for (const e of events) assert.ok(benefitIsValid(e, stores), `${e.store} ${e.partySize}명 ${e.benefit.label} ${e.benefit.amountWon}`);
});

test("같은 시드 · 구간이면 같은 결과, 구간을 나눠도 동일", () => {
  const whole = generateDummyEvents(night(21), night(23));
  const split = [...generateDummyEvents(night(21), night(22)), ...generateDummyEvents(night(22), night(23))];
  assert.deepEqual(whole, split);
});

test("개방 시간 밖에도 최근 개방 시간대 기록을 보여 줌", () => {
  const morning = new Date(Date.UTC(2026, 11, 18, 10 - 9));
  const feed = recentDummyFeed(morning, 10);
  assert.equal(feed.length, 10);
  assert.ok(feed[0]!.at >= feed[9]!.at);
  assert.equal(seoulHour(new Date(feed[0]!.at)), 23);
});
