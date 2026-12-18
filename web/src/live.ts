// 팀원(형준) 실시간 매칭 서버 연결. 버셀 /api → 서버로 전달(vercel.json rewrite).
// 로그인 토큰이 있으면 요청·제안·수락·도착·착석이 서버로 가고, 없으면(서버 장애 포함) 폰 안 시연 흐름을 쓴다.
const TOKEN_KEY = 'yoyo_token';

export const liveToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setLiveToken = (t: string) => { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); };

export class LiveError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

// 서버 연결 상태: 요청이 연결 실패 · 시간 초과 · 5xx 로 끝나면 끊김, 하나라도 성공하면 다시 연결됨. 화면은 subscribeLive 로 듣는다.
export const API_TIMEOUT_MS = 10000;
let down = false;
const listeners = new Set<() => void>();
const setDown = (v: boolean) => { if (down !== v) { down = v; listeners.forEach(f => f()); } };
export const liveDown = () => down;
export const subscribeLive = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const t = liveToken();
  if (t) headers.authorization = 'Bearer ' + t;
  let r: Response;
  try {
    r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  } catch (e) {
    setDown(true);
    throw new LiveError((e as Error)?.name === 'TimeoutError' ? '서버 응답이 늦어요. 잠시 후 다시 시도해 주세요.' : '서버에 연결하지 못했어요', 0);
  }
  const d = await r.json().catch(() => ({}));
  setDown(r.status >= 500);
  if (!r.ok) throw new LiveError(d?.error || `서버 오류 (${r.status})`, r.status);
  return d as T;
}

export type LiveUser = { id: string; name: string; email: string; adult: boolean; blockedUntil: number; hasStore: boolean };
export type LiveOffer = { storeId: string; name: string; cuisine?: string; menus?: { name: string; price: number }[]; seat: string; benefit: string; auto: boolean; at: number; dist: number; walk: number; lat: number; lng: number; example?: boolean };
export type LiveMatch = { storeId: string; name: string; seat: string; benefit: string; walk: number; lat: number; lng: number; startedAt: number; deadline: number; status: string; token: string };
export type LiveCall = { id: string; status: string; party: number; cat: string; cuisines: string[]; createdAt: number; deadline: number; targets: number; wide: boolean; offers?: LiveOffer[]; match?: LiveMatch; now?: number };
export type LiveInboxCall = { id: string; st: 'new' | 'sent' | 'coming' | 'arrived' | 'done' | 'lost' | 'expired'; party: number; when: string; cat: string; cuisines: string[]; createdAt: number; deadline: number; rivals: number; walk: number; dist: number; offer: { seat: string; benefit: string; auto: boolean } | null; eta?: number; code?: string; locationChecked?: boolean };
export type LiveStore = { id: string; name: string; cat: string; cuisine: string; menus: { name: string; price: number }[]; max: number; seats: string[]; benefits: string[]; lat: number; lng: number; open: boolean; tables: number; auto: boolean; autoMin: number; autoBenefit: string; photo?: string | null };

// 이 앱의 업종(식당·카페·주점 + 세부) → 서버 업종(식당/카페 · 포차/이자카야 · 호프 · 와인바) + 세부
const SERVER_CUISINES: Record<string, string[]> = {
  '식당/카페': ['한식', '중식', '일식', '양식', '분식', '아시안', '고기·구이', '카페', '디저트'],
  '포차/이자카야': ['포차', '이자카야', '해산물', '고기·구이'],
  '호프': ['호프', '치킨', '수제맥주'],
  '와인바': ['와인바', '칵테일바'],
};
const SUB_TO_SERVER: Record<string, string> = { '커피': '카페', '브런치': '카페', '심야 카페': '카페', '바&펍': '와인바' };

export function toServerCat(main: string, subs: string[]): { cat: string; cuisines: string[] } {
  let cat = '식당/카페';
  if (main === '주점') {
    const s = subs[0];
    cat = s === '호프' ? '호프' : s === '바&펍' ? '와인바' : '포차/이자카야';
  }
  const allowed = SERVER_CUISINES[cat];
  const cuisines = [...new Set(subs.map((s) => SUB_TO_SERVER[s] ?? s))].filter((s) => allowed.includes(s));
  return { cat, cuisines };
}

export function toServerStoreCat(kind: string, sub: string): { cat: string; cuisine: string } {
  if (kind === '주점') {
    if (sub === '호프') return { cat: '호프', cuisine: '호프' };
    if (sub === '바&펍') return { cat: '와인바', cuisine: '와인바' };
    return { cat: '포차/이자카야', cuisine: sub === '이자카야' ? '이자카야' : '포차' };
  }
  if (kind === '카페') return { cat: '식당/카페', cuisine: sub === '디저트' ? '디저트' : '카페' };
  const c = SUB_TO_SERVER[sub] ?? sub;
  return { cat: '식당/카페', cuisine: SERVER_CUISINES['식당/카페'].includes(c) ? c : '한식' };
}

// 서버 시각 → 이 폰 시각 (시계가 조금 달라도 남은 시간이 맞게)
export const localTime = (serverMs: number, serverNow?: number) => serverNow ? Date.now() + (serverMs - serverNow) : serverMs;
