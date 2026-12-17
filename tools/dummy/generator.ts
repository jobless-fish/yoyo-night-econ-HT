// W2-5 더미 매장 · 트래픽 생성기 (SR-F-26 · SR-D-05)
// - 이름은 '더미매장 NN'만, 실제 가게 이름 금지
// - 17~19시 · 21~24시(서울 시각) 패턴, 22시 이후는 심야 평균 결제액
// - 혜택은 08-2 기준선(benefitRange) 안에서만, 주류 혜택 없음
// - 같은 시드 · 같은 시각이면 같은 결과(서버 · 화면 어디서 돌려도 동일)
import { amountInBenefitRange, benefitRange } from "../../packages/contracts/index.ts";

export type DummyCategory = "식당" | "카페" | "술집";
export type DummyStore = { id: string; name: string; category: DummyCategory; averageSpendWon: number; lateAverageSpendWon: number };
export type DummyKind = "request" | "accept" | "arrive" | "seat" | "expire";
export type DummyEvent = { id: string; at: string; kind: DummyKind; store: string; partySize: number; benefit: { label: string; amountWon: number }; text: string };

export const DUMMY_STORE_COUNT = 24;
/** 서울 시각 기준 개방 시간(시작 시 포함). 17~19시 · 21~24시 */
export const OPEN_HOURS = [17, 18, 21, 22, 23] as const;
const LATE_HOUR = 22;
const HOUR_WEIGHT: Record<number, number> = { 17: 0.6, 18: 1, 21: 0.9, 22: 1.2, 23: 0.8 };
const KST_OFFSET_MS = 9 * 3600e3;

function rng(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state / 0x1_0000_0000;
  };
}

export function seoulHour(date: Date) {
  return new Date(date.getTime() + KST_OFFSET_MS).getUTCHours();
}

export function isOpenHour(date: Date) {
  return (OPEN_HOURS as readonly number[]).includes(seoulHour(date));
}

export function dummyStores(count = DUMMY_STORE_COUNT, seed = 23): DummyStore[] {
  const random = rng(seed);
  return Array.from({ length: count }, (_, index) => {
    const category: DummyCategory = index < count / 2 ? "식당" : index < (count * 3) / 4 ? "카페" : "술집";
    const base = category === "카페" ? 12000 : 20000;
    const averageSpendWon = base + Math.floor(random() * 5) * 5000;
    return {
      id: `dummy-${String(index + 1).padStart(2, "0")}`,
      name: `더미매장 ${String(index + 1).padStart(2, "0")}`,
      category,
      averageSpendWon,
      lateAverageSpendWon: averageSpendWon + 5000,
    };
  });
}

const SIDE_MENU: Record<DummyCategory, string[]> = {
  식당: ["사이드메뉴 계란말이", "사이드메뉴 계란찜", "사이드메뉴 음료수 1병"],
  카페: ["사이드메뉴 디저트 1개", "사이드메뉴 음료 사이즈 업"],
  술집: ["사이드메뉴 감자튀김", "사이드메뉴 오뎅탕", "사이드메뉴 음료수 1병"],
};

/** 기준선 안 혜택 하나. 금액할인 10%는 상한(20,000원) 안에서 예상 결제액의 10% 그대로. */
export function dummyBenefit(store: DummyStore, partySize: number, late: boolean, random: () => number) {
  const perPerson = late ? store.lateAverageSpendWon : store.averageSpendWon;
  const range = benefitRange(partySize, perPerson);
  if (range.min > range.max) return null; // 최소 3,000원이 10%보다 크면 이 인원으로는 혜택을 걸 수 없음
  const pick = random();
  if (pick < 0.25) return { label: "10% 금액할인", amountWon: range.max };
  const step = 500;
  const low = Math.ceil(range.min / step) * step;
  const high = Math.floor(range.max / step) * step;
  const amountWon = low <= high ? low + Math.floor(random() * ((high - low) / step + 1)) * step : range.min;
  const menus = SIDE_MENU[store.category];
  return { label: menus[Math.floor(random() * menus.length)]!, amountWon };
}

export function benefitIsValid(event: DummyEvent, stores: readonly DummyStore[]) {
  const store = stores.find(item => item.name === event.store);
  if (!store) return false;
  const late = seoulHour(new Date(event.at)) >= LATE_HOUR;
  const range = benefitRange(event.partySize, late ? store.lateAverageSpendWon : store.averageSpendWon);
  return amountInBenefitRange(event.benefit.amountWon, range) && !/주류|소주|맥주|와인|하이볼|무제한/.test(event.benefit.label);
}

const TEXT: Record<DummyKind, (e: Omit<DummyEvent, "text">) => string> = {
  request: e => `${e.store} · ${e.partySize}인석 매칭요청 · ${e.benefit.label}`,
  accept: e => `${e.store} · ${e.partySize}명 수락`,
  arrive: e => `${e.store} · ${e.partySize}명 도착 인증`,
  seat: e => `${e.store} · ${e.partySize}명 착석 · 혜택 드림`,
  expire: e => `${e.store} · 홀드 시간 초과`,
};

/**
 * [from, to) 구간의 더미 이벤트를 분 단위로 만든다. 개방 시간 밖의 분은 건너뛴다.
 * 분마다 시드가 정해지므로 구간을 나눠 불러도 같은 이벤트가 나온다.
 */
export function generateDummyEvents(from: Date, to: Date, options: { seed?: number; stores?: DummyStore[]; perMinute?: number } = {}): DummyEvent[] {
  const seed = options.seed ?? 23;
  const stores = options.stores ?? dummyStores();
  const perMinute = options.perMinute ?? 0.9;
  const events: DummyEvent[] = [];
  const start = Math.ceil(from.getTime() / 60e3) * 60e3;
  for (let minute = start; minute < to.getTime(); minute += 60e3) {
    const at = new Date(minute);
    if (!isOpenHour(at)) continue;
    const hour = seoulHour(at);
    const random = rng(seed * 1_000_003 + minute / 60e3);
    if (random() > perMinute * HOUR_WEIGHT[hour]! / 1.2) continue;
    const store = stores[Math.floor(random() * stores.length)]!;
    let partySize = 2 + Math.floor(random() * 3);
    let benefit = dummyBenefit(store, partySize, hour >= LATE_HOUR, random);
    while (!benefit && partySize < 6) benefit = dummyBenefit(store, ++partySize, hour >= LATE_HOUR, random);
    if (!benefit) continue;
    const roll = random();
    const kind: DummyKind = roll < 0.4 ? "request" : roll < 0.6 ? "accept" : roll < 0.75 ? "arrive" : roll < 0.95 ? "seat" : "expire";
    const base = { id: `dummy-${minute}`, at: at.toISOString(), kind, store: store.name, partySize, benefit };
    events.push({ ...base, text: TEXT[kind](base) });
  }
  return events;
}

/**
 * 운영 대시보드 피드용 최근 더미 이벤트(최신 먼저). 지금이 개방 시간 밖이면 가장 최근 개방 시간대의 기록을 보여 줘
 * 심사위원이 언제 들어와도 흐름이 보이게 한다(SR-F-28). 항상 '더미'로 표시해 실제와 섞지 않는다.
 */
export function recentDummyFeed(now: Date, limit = 30, seed = 23): DummyEvent[] {
  let to = now;
  for (let back = 0; back < 48; back++) {
    const from = new Date(to.getTime() - 3600e3);
    const events = generateDummyEvents(from, to, { seed });
    if (events.length > 0) return events.reverse().slice(0, limit);
    to = from;
  }
  return [];
}
