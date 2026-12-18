// 본선 기획안 v3 규칙: 요요 기준 혜택(08-2)과 추천 매칭(08-4).
// 혜택 금액은 순위에 넣지 않는다. 기준선 안인지만 본다.

export const POST_MIN = 15;              // 매칭요청 유효 시간
export const BENEFIT_MIN_WON = 3000;     // 아래선
export const BENEFIT_MAX_WON = 20000;    // 윗선 (팀당)
export const BENEFIT_LO_PCT = 0.05, BENEFIT_HI_PCT = 0.10;
export const DEFAULT_AVG = 25000;        // 1인 평균 결제액을 아직 안 넣은 가게
export const NIGHT_HOUR = 22;

const ALCOHOL = /(소주|맥주|생맥|피처|막걸리|하이볼|와인|사케|위스키|칵테일|주류|술 ?(한|두|세|\d))/;
const BLOCKED = /(무제한|무한 ?리필|무한|\d+\s?잔\s?(무료|서비스)|현금|상품권|포인트|페이백|적립금)/;
const UPGRADE = /(업그레이드|사이즈 ?업|창가|룸|좌석)/;

export type Priced = { avg?: number; nightAvg?: number; max: number; menu: { name: string; price: number }[] };

export const isAlcohol = (b: string) => ALCOHOL.test(b);
export const isDiscount = (b: string) => /%/.test(b);
export const isNight = (t = Date.now()) => { const h = new Date(t).getHours(); return h >= NIGHT_HOUR || h < 5; };

/** 혜택 글에서 가격을 읽는다: "계란말이 12,000원" → 12000. 없으면 같은 이름의 메뉴 가격. */
export function priceOf(b: string, s?: Priced): number | null {
  const m = b.match(/(\d{1,3}(?:,\d{3})+|\d{4,6})\s?원/);
  if (m) return +m[1].replace(/,/g, '');
  const hit = s?.menu.find(x => x.name && b.includes(x.name));
  return hit ? hit.price : null;
}

/** 팀 예상 결제액의 5~10%, 최소 3,000원 · 최대 10% 또는 20,000원 중 낮은 값 */
export function benefitRange(s: Priced, party: number, night = isNight()) {
  const avg = (night && s.nightAvg) || s.avg || DEFAULT_AVG;
  const total = party * avg;
  const hi = Math.min(Math.round(total * BENEFIT_HI_PCT / 100) * 100, BENEFIT_MAX_WON);
  const lo = Math.min(Math.max(Math.round(total * BENEFIT_LO_PCT / 100) * 100, BENEFIT_MIN_WON), hi);
  return { lo, hi, avg };
}

/** 설정 화면 기준 인원: 4명 (가게 최대 인원이 더 작으면 그 인원) */
export const refParty = (s: Priced) => Math.max(1, Math.min(4, s.max));

/** 기준선 밖이면 이유를, 괜찮으면 ''를 돌려준다. */
export function benefitIssue(b: string, s: Priced): string {
  const t = b.trim();
  if (!t) return '';
  if (BLOCKED.test(t)) return `‘${t}’ · 무제한·N잔 무료·현금성 혜택은 쓸 수 없어요.`;
  if (isDiscount(t)) {
    const p = t.match(/(\d+)\s?%/);
    return p && +p[1] === 10 ? '' : `‘${t}’ · 할인은 10% 하나만 쓸 수 있어요.`;
  }
  if (UPGRADE.test(t) && !isAlcohol(t)) return '';
  const price = priceOf(t, s);
  if (price == null) return `‘${t}’ · 가격을 함께 적어 주세요 (예: 계란말이 12,000원).`;
  const { hi } = benefitRange(s, refParty(s), false);
  if (price < BENEFIT_MIN_WON) return `‘${t}’ · 최소 ${BENEFIT_MIN_WON.toLocaleString()}원 이상이어야 해요.`;
  if (price > hi) return `‘${t}’ · ${refParty(s)}명 기준 상한 ${hi.toLocaleString()}원을 넘어요.`;
  return '';
}

/** 손님 인원 기준으로 이 혜택이 기준선 안인지 (할인·업그레이드·가격 모름은 통과) */
export function fitsParty(b: string, s: Priced, party: number): boolean {
  if (isDiscount(b) || (UPGRADE.test(b) && !isAlcohol(b))) return true;
  const p = priceOf(b, s);
  return p == null || p <= benefitRange(s, party).hi;
}

// 자리 문자열 → 받을 수 있는 인원. "4인×2 · 6인×1"은 합계, "· 따로"가 붙으면 (나눠 앉기 OK가 아니면) 가장 큰 테이블 하나.
export const seatTables = (seat: string): number[] => { const t: number[] = []; for (const m of seat.matchAll(/(\d+)\s?인[^×x·\d]*(?:[×x]\s?(\d+))?/g)) for (let i = 0; i < Math.max(1, +(m[2] || 1)); i++) t.push(+m[1]); return t; };
export const seatApart = (seat: string) => /따로/.test(seat);
export const seatCap = (seat: string, fallback: number, split = false) => { const t = seatTables(seat); if (!t.length) return fallback; return seatApart(seat) && !split ? Math.max(...t) : t.reduce((a, b) => a + b, 0); };
// 따로 떨어진 테이블에 나눠 앉을 때 몇 명씩 앉는지 (예: 8명 → [4,4]). 나눌 필요 없으면 null
export const splitPlan = (seat: string, party: number): number[] | null => { if (!seatApart(seat)) return null; const t = seatTables(seat).sort((a, b) => b - a); if (!t.length || party <= t[0]) return null; const out: number[] = []; let left = party; for (const c of t) { if (left <= 0) break; const n = Math.min(c, left); out.push(n); left -= n; } return left > 0 ? null : out; };

/** 추천 점수 100점: 골목 분산 30 · 손님 조건 맞춤 30 · 도착 가능성 25 · 약속 이행 15 */
export function recommendScore(o: {
  boosted: boolean; visitsToday: number; cap: number; party: number; kindMatch: boolean; typeMatch: boolean; walk: number; holdFails: number; kept: number; total: number;
}): number {
  const spread = (o.boosted ? 15 : 0) + 15 * (1 - Math.min(o.visitsToday, 5) / 5);
  const seat = o.cap < o.party ? 0 : Math.max(0, 15 - (o.cap - o.party) * 3);
  const fit = seat + (o.typeMatch ? 10 : 0) + (o.kindMatch ? 5 : 0);
  const arrive = o.walk <= 3 ? 25 : o.walk >= 10 ? 0 : 25 * (10 - o.walk) / 7;
  const rate = o.total ? o.kept / o.total : 0.5;
  const promise = Math.max(0, 15 * rate - o.holdFails * 3);
  return spread + fit + arrive + promise;
}

/** 공정 노출: 점수 차 5점 이내는 한 묶음, 묶음 안 순서는 손님(기기)마다 다르게 */
export function fairOrder<T>(items: T[], score: (x: T) => number, key: (x: T) => string, seed: string): T[] {
  const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const sorted = [...items].sort((a, b) => score(b) - score(a));
  const out: T[] = []; let group: T[] = []; let head = 0;
  const flush = () => { out.push(...group.sort((a, b) => hash(seed + key(a)) - hash(seed + key(b)))); group = []; };
  for (const x of sorted) {
    if (group.length && head - score(x) > 5) flush();
    if (!group.length) head = score(x);
    group.push(x);
  }
  flush();
  return out;
}

export const benefitKind = (b: string): '할인' | '주류' | '안주' => isDiscount(b) ? '할인' : isAlcohol(b) ? '주류' : '안주';
