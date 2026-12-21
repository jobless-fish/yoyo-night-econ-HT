// 자동 생성 파일입니다. 고치지 마세요. 원본: server/apps/server/src/legacy/jaricall.mjs (scripts/build-demo-server.mjs가 import 두 줄만 바꿈)
// 자리콜(jaricall) Lambda의 API를 main 서버 안에서 그대로 돌린다. 원본: Lambda jaricall index.mjs (2026-11-26).
// 바뀐 점: 저장소를 DynamoDB 대신 Postgres로 주입, 웹 화면(/, icon, manifest)은 main이 서빙하므로 뺌, 서울 키는 SEOUL_OPEN_DATA_KEY도 읽음.
// 자리콜 서버: Lambda Function URL 하나로 웹 화면과 API를 모두 제공합니다.
// 회원(가입·로그인·세션), 성인 인증, 매장, 요청·제안·도착 인증을 처리합니다.
import { readFileSync, randomBytes, randomInt, scryptSync, timingSafeEqual, createHash, Buffer, process } from './node-shim.js';

const TABLE = process.env.TABLE || 'jaricall';
const SEOUL_KEY = process.env.SEOUL_KEY || process.env.SEOUL_OPEN_DATA_KEY || '';
// 본인확인(PASS·통합인증) 대행사 포트원 V2 설정. 세 값이 모두 있어야 실제 인증으로 동작합니다.
const PORTONE = { storeId: process.env.PORTONE_STORE_ID || '', channelKey: process.env.PORTONE_CHANNEL_KEY || '', secret: process.env.PORTONE_API_SECRET || '' };
const PORTONE_ON = !!(PORTONE.storeId && PORTONE.channelKey && PORTONE.secret);

/* ---------- 저장소: main 서버의 Postgres(legacy_items)를 주입받는다 (index.ts의 createLegacyStore) ---------- */
let store;
export const useStore = s => { store = s; };
const get = pk => store.get(pk), put = (it, onlyNew) => store.put(it, onlyNew), del = pk => store.del(pk), scan = t => store.scan(t);

/* ---------- 상수·도우미 ---------- */
const CATS = ['식당/카페', '포차/이자카야', '호프', '와인바'];
const CUISINES = { '식당/카페': ['한식', '중식', '일식', '양식', '분식', '아시안', '고기·구이', '카페', '디저트'], '포차/이자카야': ['포차', '이자카야', '해산물', '고기·구이'], '호프': ['호프', '치킨', '수제맥주'], '와인바': ['와인바', '칵테일바'] };
const LIQUOR = /(소주|맥주|막걸리|하이볼|와인|사케|위스키|칵테일|주류|술 ?(한|두|세|\d)|[한두세\d] ?병)/;
const R_NEAR = 650, R_WIDE = 1000;
const PHOTO_MAX = 51200;
/* ---------- 본선 v3 매칭요청 규칙 (앱 src/rules.ts와 같은 값) ---------- */
const POST_MS = 15 * 60000, BENEFIT_MIN_WON = 3000, BENEFIT_MAX_WON = 20000, DEFAULT_AVG = 25000, DAY_ACCEPTS = 5;
const ALCOHOL = /(소주|맥주|생맥|피처|막걸리|하이볼|와인|사케|위스키|칵테일|주류|술 ?(한|두|세|\d))/;
const BLOCKED = /(무제한|무한 ?리필|무한|\d+\s?잔\s?(무료|서비스)|현금|상품권|포인트|페이백|적립금)/;
const UPGRADE = /(업그레이드|사이즈 ?업|창가|룸|좌석)/;
const isAlcohol = b => ALCOHOL.test(b), isDiscount = b => /%/.test(b);
const kstHour = (t = Date.now()) => new Date(t + 9 * 3600000).getUTCHours();
const kstDay = (t = Date.now()) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
const isNight = (t = Date.now()) => { const h = kstHour(t); return h >= 22 || h < 5; };
const priced = s => ({ avg: s.avg, nightAvg: s.nightAvg, max: s.max || 6, menu: s.menus || [] });
function priceOf(b, s) { const m = b.match(/(\d{1,3}(?:,\d{3})+|\d{4,6})\s?원/); if (m) return +m[1].replace(/,/g, ''); const hit = s && s.menu.find(x => x.name && b.includes(x.name)); return hit ? hit.price : null; }
function benefitRange(s, party, night = isNight()) { const avg = (night && s.nightAvg) || s.avg || DEFAULT_AVG, total = party * avg; const hi = Math.min(Math.round(total * 0.10 / 100) * 100, BENEFIT_MAX_WON); const lo = Math.min(Math.max(Math.round(total * 0.05 / 100) * 100, BENEFIT_MIN_WON), hi); return { lo, hi, avg }; }
const refParty = s => Math.max(1, Math.min(4, s.max));
function benefitIssue(b, s) {
  const t = b.trim(); if (!t) return '';
  if (/\s\+\s|\+/.test(t)) return `‘${t}’ · 혜택은 하나씩 따로 적어 주세요.`;
  if (BLOCKED.test(t)) return `‘${t}’ · 무제한·N잔 무료·현금성 혜택은 쓸 수 없어요.`;
  if (isDiscount(t)) { const p = t.match(/(\d+)\s?%/); return p && +p[1] === 10 ? '' : `‘${t}’ · 할인은 10% 하나만 쓸 수 있어요.`; }
  if (UPGRADE.test(t) && !isAlcohol(t)) return '';
  const price = priceOf(t, s); if (price == null) return `‘${t}’ · 가격을 함께 적어 주세요 (예: 계란말이 12,000원).`;
  const { hi } = benefitRange(s, refParty(s), false);
  if (price < BENEFIT_MIN_WON) return `‘${t}’ · 최소 ${BENEFIT_MIN_WON.toLocaleString()}원 이상이어야 해요.`;
  if (price > hi) return `‘${t}’ · ${refParty(s)}명 기준 상한 ${hi.toLocaleString()}원을 넘어요.`;
  return '';
}
function fitsParty(b, s, party) { if (isDiscount(b) || (UPGRADE.test(b) && !isAlcohol(b))) return true; const p = priceOf(b, s); return p == null || p <= benefitRange(s, party).hi; }
const seatTables = seat => { const t = []; for (const m of String(seat).matchAll(/(\d+)\s?인[^×x·\d]*(?:[×x]\s?(\d+))?/g)) for (let i = 0; i < Math.max(1, +(m[2] || 1)); i++) t.push(+m[1]); return t; };
// 받을 수 있는 인원: 테이블 크기×개수 합계. "따로"(떨어진 테이블)면 나눠 앉기 OK 손님만 합계, 아니면 가장 큰 테이블 하나.
const seatCap = (seat, fallback, split = false) => { const t = seatTables(seat); if (!t.length) return fallback; return /따로/.test(String(seat)) && !split ? Math.max(...t) : t.reduce((a, b) => a + b, 0); };
const capFor = (p, split) => split && /따로/.test(String(p.seat)) ? seatCap(p.seat, p.cap, true) : p.cap;
function recommendScore(o) {
  const spread = (o.boosted ? 15 : 0) + 15 * (1 - Math.min(o.visitsToday, 5) / 5);
  const seat = o.cap < o.party ? 0 : Math.max(0, 15 - (o.cap - o.party) * 3);
  const fit = seat + (o.typeMatch ? 10 : 0) + (o.kindMatch ? 5 : 0);
  const arrive = o.walk <= 3 ? 25 : o.walk >= 10 ? 0 : 25 * (10 - o.walk) / 7;
  const rate = o.total ? o.kept / o.total : 0.5;
  return spread + fit + arrive + Math.max(0, 15 * rate - o.holdFails * 3);
}
function fairOrder(items, score, key, seed) {
  const hash = x => { let h = 2166136261; for (const c of x) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const sorted = [...items].sort((a, b) => score(b) - score(a)); const out = []; let group = [], head = 0;
  const flush = () => { out.push(...group.sort((a, b) => hash(seed + key(a)) - hash(seed + key(b)))); group = []; };
  for (const x of sorted) { if (group.length && head - score(x) > 5) flush(); if (!group.length) head = score(x); group.push(x); }
  flush(); return out;
}
function photoIssue(photo) {
  if (typeof photo !== 'string' || !photo) return 'JPEG 또는 PNG 사진만 올릴 수 있어요';
  if (photo.length > PHOTO_MAX) return '사진이 너무 커요. 50KB 이하로 줄여 주세요';
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(photo);
  return m && m[2].length % 4 === 0 ? '' : 'JPEG 또는 PNG 사진만 올릴 수 있어요';
}
const postView = p => ({ id: p.id, storeId: p.storeId, seat: p.seat, cap: p.cap, benefits: p.benefits, note: p.note, at: p.at, until: p.until, status: p.status === 'open' && now() > p.until ? 'expired' : p.status });
// 손님이 취소했거나 이동 시간을 넘겼으면, 15분 안일 때 매칭요청을 다시 연다.
async function reopenPost(call) {
  if (!call.postId) return;
  const p = await get('P#' + call.postId);
  if (p && p.status === 'taken' && p.callId === call.id) { p.status = now() < p.until ? 'open' : 'expired'; delete p.callId; await put(p); }
}
const OFFER_MS = 90000, RECENT_MS = 40 * 60000, PENALTY_MS = 30 * 60000, SESSION_H = 24 * 30;
const now = () => Date.now();
const ttl = (h = 24) => Math.floor(now() / 1000) + h * 3600;
const id = (n = 6) => randomBytes(n).toString('hex');
const str = (v, max = 40) => String(v ?? '').trim().slice(0, max);
const blank = v => v === null || v === undefined || v === '' || typeof v === 'boolean';
const num = (v, lo, hi, d) => { const n = Number(v); return !blank(v) && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
// 좌표는 범위를 벗어나면 끝값으로 자르지 않고 기본값을 쓴다 (lng null → 124 바다 같은 일 방지).
const coord = (v, lo, hi, d) => { const n = Number(v); return !blank(v) && Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
const sha = s => createHash('sha256').update(s).digest('hex');
const pwHash = (pw, salt) => scryptSync(pw, salt, 32).toString('hex');
function dist(a, b) {
  const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}
const walkMin = m => Math.max(1, Math.round(m * 1.3 / 75));
const json = (code, body) => ({ statusCode: code, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, body: JSON.stringify(body) });
const bad = (msg, code = 400, extra) => json(code, Object.assign({ error: msg }, extra || {}));

/* ---------- 회원 ---------- */
const pubUser = u => ({ id: u.id, name: u.name, email: u.email, adult: !!u.adult, adultAt: u.adultAt || 0, adultMethod: u.adultMethod || '', blockedUntil: u.blockedUntil || 0, hasStore: !!u.storeId });
async function authUser(event) {
  const h = event.headers || {}, a = h.authorization || h.Authorization || '';
  const tok = a.startsWith('Bearer ') ? a.slice(7) : '';
  if (tok.length < 20) return null;
  const s = await get('T#' + sha(tok)); if (!s || s.exp < now()) return null;
  return await get('U#' + s.userId) || null;
}
async function newSession(userId) { const tok = id(24); await put({ pk: 'T#' + sha(tok), t: 'session', userId, exp: now() + SESSION_H * 3600000, ttl: ttl(SESSION_H) }); return tok; }
// 청소년보호법 기준: 올해 연도 - 출생 연도가 19 이상이면 성인으로 봅니다.
const isAdultYear = y => Number.isInteger(y) && y > 1900 && new Date().getFullYear() - y >= 19;

/* ---------- 매장·요청 ---------- */
const cleanList = (a, d, max = 5, len = 20, noLiquor = true) => { const l = (Array.isArray(a) ? a : []).map(x => str(x, len)).filter(x => x && !(noLiquor && LIQUOR.test(x))).slice(0, max); return l.length ? l : d; };
const cleanMenus = a => (Array.isArray(a) ? a : []).map(m => ({ name: str(m && m.name, 20), price: Math.round(num(m && m.price, 0, 9999999, 0)) })).filter(m => m.name).slice(0, 4);
const pubStore = (s, from) => { const d = from ? dist(from, s) : null; return { id: s.id, name: s.name, cat: s.cat, cuisine: s.cuisine, menus: s.menus || [], lat: s.lat, lng: s.lng, max: s.max, open: !!s.open, example: !!s.example, photo: s.photo || null, dist: d, walk: d == null ? null : walkMin(d) }; };
const eligible = (stores, call, radius) => stores.filter(s => s.open && s.cat === call.cat && (!(call.cuisines || []).length || call.cuisines.includes(s.cuisine)) && s.max >= call.party && dist(call, s) <= radius);
function makeOffer(s, call, seat, benefit, auto) {
  const d = dist(call, s);
  return { storeId: s.id, name: s.name, cuisine: s.cuisine, menus: s.menus || [], seat, benefit, auto, at: now(), dist: d, walk: walkMin(d), lat: s.lat, lng: s.lng, example: !!s.example, photo: s.photo || null };
}
const autoOffer = (s, call) => makeOffer(s, call, (s.seats || [])[0] || '빈 테이블', s.autoBenefit || (s.benefits || [])[0] || '음식 서비스 1개', true);
async function penalize(userId) { const u = await get('U#' + userId); if (u) { u.blockedUntil = now() + PENALTY_MS; await put(u); } }
async function settle(call) {
  let dirty = false;
  if (call.status === 'open' && now() > call.deadline && !Object.keys(call.offers || {}).length) { call.status = 'closed'; dirty = true; }
  if (call.status === 'matched' && call.match.status === 'moving' && now() > call.match.deadline) { call.status = 'expired'; call.match.status = 'expired'; call.match.expiredAt = now(); dirty = true; await penalize(call.guestId); await reopenPost(call); }
  if (dirty) await put(call);
  return call;
}
function guestView(call, withToken) {
  const offers = Object.values(call.offers || {}).sort((a, b) => a.walk - b.walk);
  const v = { id: call.id, status: call.status, party: call.party, when: call.when, cat: call.cat, cuisines: call.cuisines || [], lat: call.lat, lng: call.lng, createdAt: call.createdAt, deadline: call.deadline, targets: (call.targets || []).length, wide: !!call.wide, offers, now: now() };
  if (call.match) { const m = call.match; v.match = { storeId: m.storeId, name: m.name, cuisine: m.cuisine, menus: m.menus || [], seat: m.seat, benefit: m.benefit, walk: m.walk, dist: m.dist, lat: m.lat, lng: m.lng, photo: m.photo || null, startedAt: m.startedAt, deadline: m.deadline, status: m.status }; if (withToken) v.match.token = m.token; }
  return v;
}
function ownerState(call, sid) {
  const mine = (call.offers || {})[sid], m = call.match;
  if (m && m.storeId === sid) return m.status === 'moving' ? 'coming' : m.status === 'arrived' ? 'arrived' : m.status === 'seated' ? 'done' : 'lost';
  if (call.status === 'open') return mine ? 'sent' : (now() < call.deadline ? 'new' : 'expired');
  return mine ? 'lost' : 'expired';
}
const SEEDS = JSON.parse(readFileSync(new URL('./seeds.json', import.meta.url), 'utf8'));
let congCache = { at: 0, v: null };
async function congestion() {
  if (!SEOUL_KEY) return { connected: false };
  if (now() - congCache.at < 5 * 60000 && congCache.v) return congCache.v;
  try {
    const r = await fetch(`http://openapi.seoul.go.kr:8088/${SEOUL_KEY}/json/citydata_ppltn/1/5/${encodeURIComponent('성수카페거리')}`, { signal: AbortSignal.timeout(4000) });
    const d = (await r.json())['SeoulRtd.citydata_ppltn'][0];
    congCache = { at: now(), v: { connected: true, area: d.AREA_NM, level: d.AREA_CONGEST_LVL, time: d.PPLTN_TIME } };
  } catch (e) { return { connected: false }; }
  return congCache.v;
}

export const handler = async (event) => {
  const method = event.requestContext?.http?.method || 'GET';
  const path = (event.rawPath || '/').replace(/\/+$/, '') || '/';
  const q = event.queryStringParameters || {};
  let body = {};
  if (event.body) { try { body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body); } catch (e) { return bad('잘못된 요청입니다'); } }
  const seg = path.split('/').filter(Boolean);
  try {
    if (seg[0] !== 'api') return bad('없는 주소입니다', 404);

    /* ===== 로그인 없이 쓰는 주소 ===== */
    if (method === 'GET' && path === '/api/config') return json(200, { cuisines: CUISINES, verify: PORTONE_ON ? { provider: 'portone', storeId: PORTONE.storeId, channelKey: PORTONE.channelKey } : { provider: 'demo' }, now: now() });
    if (method === 'POST' && path === '/api/auth/signup') {
      const email = str(body.email, 80).toLowerCase(), name = str(body.name, 16), pw = String(body.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('이메일 주소를 확인해 주세요');
      if (name.length < 1) return bad('이름(닉네임)을 입력해 주세요');
      if (pw.length < 8 || pw.length > 72) return bad('비밀번호는 8자 이상으로 정해 주세요');
      if (!body.agree) return bad('약관에 동의해 주세요');
      const uid = id(8), salt = id(16);
      try { await put({ pk: 'E#' + email, t: 'email', userId: uid }, true); } catch (e) { if (e.name === 'ConditionalCheckFailedException') return bad('이미 가입된 이메일이에요. 로그인해 주세요', 409); throw e; }
      const u = await put({ pk: 'U#' + uid, t: 'user', id: uid, email, name, salt, pw: pwHash(pw, salt), adult: false, createdAt: now(), agreedAt: now() });
      return json(200, { token: await newSession(uid), user: pubUser(u), now: now() });
    }
    if (method === 'POST' && path === '/api/auth/login') {
      const email = str(body.email, 80).toLowerCase(), pw = String(body.password || '');
      const e = await get('E#' + email), u = e && await get('U#' + e.userId);
      const ok = u && pw.length <= 72 && timingSafeEqual(Buffer.from(pwHash(pw, u.salt), 'hex'), Buffer.from(u.pw, 'hex'));
      if (!ok) return bad('이메일 또는 비밀번호가 맞지 않아요', 401);
      return json(200, { token: await newSession(u.id), user: pubUser(u), now: now() });
    }
    /* ----- W2-6: 운영 대시보드 실시간 집계 (읽기 전용, 개인정보 없음: 이메일·손님 id·토큰·위치 안 보냄) ----- */
    if (method === 'GET' && path === '/api/admin/summary') return json(200, await adminSummary());
    if (method === 'GET' && path === '/api/admin/live') return json(200, await adminLive({ minutes: q.minutes }));
    if (method === 'GET' && path === '/api/stores') {
      const from = q.lat ? { lat: Number(q.lat), lng: Number(q.lng) } : null;
      let list = (await scan('store')).filter(s => s.open).map(s => pubStore(s, from));
      if (from) list = list.filter(s => s.dist <= 2500).sort((a, b) => a.dist - b.dist);
      return json(200, { stores: list.slice(0, 40), now: now() });
    }
    if (method === 'GET' && path === '/api/congestion') return json(200, await congestion());
    /* ----- 손님 기기 토큰: 가입 없이 시작. 같은 deviceId면 같은 손님 ----- */
    if (method === 'POST' && path === '/api/auth/device') {
      const deviceId = str(body.deviceId, 100); if (deviceId.length < 8) return bad('기기 정보가 없어요');
      const dk = 'D#' + sha(deviceId);
      let d = await get(dk), u = d && await get('U#' + d.userId);
      if (!u) {
        const uid = id(8);
        try { await put({ pk: dk, t: 'device', userId: uid, createdAt: now() }, true); }
        catch (e) { if (e.name !== 'ConditionalCheckFailedException') throw e; d = await get(dk); u = d && await get('U#' + d.userId); }
        if (!u) u = await put({ pk: 'U#' + uid, t: 'user', id: uid, name: '손님', guest: true, adult: false, createdAt: now() });
      }
      return json(200, { token: await newSession(u.id), user: { ...pubUser(u), guest: true }, now: now() });
    }
    /* ----- 손님: 근처 매칭요청 목록 (로그인 없어도 됨, 성인 여부는 로그인한 손님만) ----- */
    if (method === 'GET' && path === '/api/posts') {
      const viewer = await authUser(event);
      const adult = !!(viewer && viewer.adult);
      const from = { lat: coord(q.lat, 33, 39, 37.5446), lng: coord(q.lng, 124, 132, 127.0559) };
      const party = num(q.party, 1, 20, 2), split = q.split === '1';
      const cat = CATS.includes(q.cat) ? q.cat : null;
      const cuisines = str(q.cuisines, 200).split(',').map(x => x.trim()).filter(Boolean);
      const stores = new Map((await scan('store')).map(s => [s.id, s]));
      const today = kstDay();
      const items = [];
      for (const p of await scan('post')) {
        if (p.status !== 'open' || now() > p.until || party > capFor(p, split)) continue;
        const s = stores.get(p.storeId); if (!s || !s.open) continue;
        if (s.cat !== '식당/카페' && !adult) continue;
        if (cat && s.cat !== cat) continue;
        if (cuisines.length && !cuisines.includes(s.cuisine)) continue;
        const d = dist(from, s), walk = walkMin(d); if (walk > 10) continue;
        const benefits = p.benefits.filter(b => (adult || !isAlcohol(b)) && !benefitIssue(b, priced(s)) && fitsParty(b, priced(s), party));
        if (!benefits.length) continue;
        const score = recommendScore({ boosted: false, visitsToday: s.visitDay === today ? s.visits || 0 : 0, cap: p.cap, party, kindMatch: !!cat && s.cat === cat, typeMatch: !!cuisines.length && cuisines.includes(s.cuisine), walk, holdFails: s.holdFails || 0, kept: s.done || 0, total: s.taken || 0 });
        items.push({ score, v: { id: p.id, storeId: s.id, name: s.name, cat: s.cat, cuisine: s.cuisine, menus: s.menus || [], seat: p.seat, cap: capFor(p, split), split: party > p.cap, benefits, note: p.note || '', walk, dist: d, lat: s.lat, lng: s.lng, until: p.until, example: !!s.example, photo: s.photo || null, avg: s.avg || null, nightAvg: s.nightAvg || null, max: s.max || null } });
      }
      const seed = viewer ? viewer.id : str((event.headers || {})['x-forwarded-for'], 60);
      return json(200, { posts: fairOrder(items, x => x.score, x => x.v.id, seed).map(x => x.v), now: now() });
    }

    /* ===== 여기부터 로그인 필요 ===== */
    const me = await authUser(event);
    if (!me) return bad('로그인이 필요해요', 401);

    if (method === 'GET' && path === '/api/me') return json(200, { user: pubUser(me), now: now() });
    if (method === 'POST' && path === '/api/auth/logout') { const a = (event.headers.authorization || event.headers.Authorization || '').slice(7); await del('T#' + sha(a)); return json(200, { ok: true }); }
    if (method === 'DELETE' && path === '/api/me') {
      if (me.storeId) await del('S#' + me.storeId);
      await del('E#' + me.email); await del('U#' + me.id);
      return json(200, { ok: true });
    }
    if (method === 'POST' && path === '/api/me/unblock') { me.blockedUntil = 0; await put(me); return json(200, { ok: true }); }

    /* ----- 성인 인증 ----- */
    if (method === 'POST' && path === '/api/verify/complete') {
      if (!PORTONE_ON) return bad('본인확인 서비스가 아직 연결되지 않았어요', 409);
      const vid = str(body.identityVerificationId, 80); if (!vid) return bad('인증 정보가 없어요');
      const r = await fetch('https://api.portone.io/identity-verifications/' + encodeURIComponent(vid), { headers: { Authorization: 'PortOne ' + PORTONE.secret }, signal: AbortSignal.timeout(7000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.status !== 'VERIFIED') return bad('본인확인이 완료되지 않았어요');
      const birth = String((d.verifiedCustomer || {}).birthDate || ''), y = Number(birth.slice(0, 4));
      if (!isAdultYear(y)) return bad('성인만 인증할 수 있어요');
      // 이름·생년월일·연계정보는 저장하지 않고, 성인 여부와 인증 시각·방법만 남깁니다.
      Object.assign(me, { adult: true, adultAt: now(), adultMethod: 'PASS·통합인증' }); await put(me);
      return json(200, { user: pubUser(me) });
    }
    if (method === 'POST' && path === '/api/verify/demo') {
      if (PORTONE_ON) return bad('시연용 인증은 꺼져 있어요', 409);
      const b = str(body.birth, 8); if (!/^\d{8}$/.test(b)) return bad('생년월일 8자리를 입력해 주세요');
      const y = Number(b.slice(0, 4)), mo = Number(b.slice(4, 6)), da = Number(b.slice(6, 8));
      if (mo < 1 || mo > 12 || da < 1 || da > 31) return bad('생년월일을 확인해 주세요');
      if (!isAdultYear(y)) return bad('성인만 인증할 수 있어요');
      Object.assign(me, { adult: true, adultAt: now(), adultMethod: '시연용 인증' }); await put(me);
      return json(200, { user: pubUser(me) });
    }

    /* ----- 손님: 매칭요청 수락 → 기존 콜(matched)로 만들어 이후는 콜 API 그대로 ----- */
    if (method === 'POST' && seg[1] === 'posts' && seg[2] && seg[3] === 'accept' && !seg[4]) {
      if ((me.blockedUntil || 0) > now()) return bad('새 요청은 잠시 뒤에 가능해요', 429, { blockedUntil: me.blockedUntil, now: now() });
      if (me.activeCall) { const c = await get('C#' + me.activeCall); if (c && c.status === 'matched' && c.match && c.match.status === 'moving' && now() <= c.match.deadline) return bad('이미 가는 중인 가게가 있어요', 409); }
      const today = kstDay();
      if (me.acceptDay === today && (me.acceptCount || 0) >= DAY_ACCEPTS) return bad('오늘은 더 수락할 수 없어요 (하루 5회)', 429);
      const post = await get('P#' + str(seg[2], 24)); if (!post) return bad('매칭요청을 찾을 수 없어요', 404);
      const st = await get('S#' + post.storeId); if (!st || !st.open) return bad('지금은 영업하지 않는 가게예요', 409);
      if (me.storeId && me.storeId === post.storeId) return bad('내 가게의 매칭요청은 고를 수 없어요', 403);
      if (post.status === 'recalled' || post.status === 'expired' || (post.status === 'open' && now() > post.until)) return bad('이미 마감된 매칭요청이에요', 410);
      if (post.status !== 'open') return bad('방금 다른 손님이 골랐어요', 409);
      const party = num(body.party, 1, 20, 2), pcap = capFor(post, !!body.split); if (party > pcap) return bad(/따로/.test(post.seat) ? `테이블이 떨어져 있어 한 테이블에 ${post.cap}명까지예요. 나눠 앉아도 괜찮으면 '나눠 앉아도 OK'를 켜 주세요` : `이 자리는 ${pcap}명까지예요`, 409);
      if (st.cat !== '식당/카페' && !me.adult) return bad('성인 인증 뒤에 고를 수 있어요', 403);
      const benefit = str(body.benefit, 40) || post.benefits[0];
      if (!post.benefits.includes(benefit)) return bad('이 매칭요청에 없는 혜택이에요');
      if (isAlcohol(benefit) && !me.adult) return bad('주류 혜택은 성인 인증 뒤에 고를 수 있어요', 403);
      const g = { lat: coord(body.lat, 33, 39, st.lat), lng: coord(body.lng, 124, 132, st.lng) };
      const cid = id(), d = dist(g, st), w = walkMin(d), at = now();
      // 원자적 홀드: status가 아직 open일 때만 taken으로 바꾼다. 동시에 누르면 한 명만 성공.
      const taken = { ...post, status: 'taken', callId: cid, takenAt: at, guestId: me.id };
      try { await store.swap(taken, 'status', 'open'); } catch (e) { if (e.name === 'ConditionalCheckFailedException') return bad('방금 다른 손님이 골랐어요', 409); throw e; }
      const call = { pk: 'C#' + cid, t: 'call', id: cid, postId: post.id, guestId: me.id, party, when: '지금', cat: st.cat, cuisines: [], lat: g.lat, lng: g.lng, createdAt: at, deadline: post.until, status: 'matched', targets: [st.id], offers: {}, ttl: ttl() };
      call.match = { storeId: st.id, name: st.name, cuisine: st.cuisine, menus: st.menus || [], seat: post.seat, benefit, walk: w, dist: d, lat: st.lat, lng: st.lng, photo: st.photo || null, token: id(8), code: String(randomInt(1000, 10000)), startedAt: at, deadline: at + (w + 5) * 60000, status: 'moving' };
      await put(call);
      me.acceptCount = (me.acceptDay === today ? me.acceptCount || 0 : 0) + 1; me.acceptDay = today; me.activeCall = cid; await put(me);
      st.taken = (st.taken || 0) + 1; if (st.visitDay !== today) { st.visitDay = today; st.visits = 0; } st.visits = (st.visits || 0) + 1; await put(st);
      return json(200, guestView(call, true));
    }
    /* ----- 손님: 요청 ----- */
    if (method === 'POST' && path === '/api/calls') {
      if ((me.blockedUntil || 0) > now()) return bad('새 요청은 잠시 뒤에 가능해요', 429, { blockedUntil: me.blockedUntil, now: now() });
      const cat = CATS.includes(body.cat) ? body.cat : null; if (!cat) return bad('업종을 골라 주세요');
      if (cat !== '식당/카페' && !me.adult) return bad('성인 인증 뒤에 보낼 수 있어요', 403);
      const cuisines = (Array.isArray(body.cuisines) ? body.cuisines : []).filter(c => CUISINES[cat].includes(c)).slice(0, 9);
      const call = { pk: '', t: 'call', id: id(), guestId: me.id, party: num(body.party, 1, 20, 2), when: str(body.when, 10) || '지금', cat, cuisines, lat: coord(body.lat, 33, 39, 37.5446), lng: coord(body.lng, 124, 132, 127.0559), createdAt: now(), deadline: now() + OFFER_MS, status: 'open', offers: {}, ttl: ttl() };
      call.pk = 'C#' + call.id;
      const el = eligible(await scan('store'), call, R_NEAR);
      call.targets = el.map(s => s.id);
      for (const s of el) if (s.auto && call.party >= (s.autoMin || 1)) call.offers[s.id] = autoOffer(s, call);
      await put(call);
      return json(200, guestView(call));
    }
    if (seg[1] === 'calls' && seg[2]) {
      let call = await get('C#' + str(seg[2], 24)); if (!call) return bad('요청을 찾을 수 없어요', 404);
      const act = seg[3], mineAsGuest = call.guestId === me.id;
      if (method === 'GET' && !act) { if (!mineAsGuest) return bad('권한이 없습니다', 403); call = await settle(call); return json(200, guestView(call, true)); }
      if (method === 'POST' && act === 'widen') {
        if (!mineAsGuest) return bad('권한이 없습니다', 403);
        if (call.status === 'open' && !call.wide) {
          call.wide = true; call.deadline = Math.max(call.deadline, now() + 20000);
          for (const s of eligible(await scan('store'), call, R_WIDE)) if (!call.targets.includes(s.id)) { call.targets.push(s.id); if (s.auto && call.party >= (s.autoMin || 1)) call.offers[s.id] = autoOffer(s, call); }
          await put(call);
        }
        return json(200, guestView(call));
      }
      if (method === 'POST' && act === 'accept') {
        if (!mineAsGuest) return bad('권한이 없습니다', 403);
        const o = (call.offers || {})[str(body.storeId, 40)];
        if (call.status !== 'open' || !o) return bad('이미 마감됐거나 없는 제안이에요', 409);
        call.status = 'matched';
        call.match = { storeId: o.storeId, name: o.name, cuisine: o.cuisine, menus: o.menus || [], seat: o.seat, benefit: o.benefit, walk: o.walk, dist: o.dist, lat: o.lat, lng: o.lng, token: id(8), code: String(randomInt(1000, 10000)), startedAt: now(), deadline: now() + (o.walk + 5) * 60000, status: 'moving' };
        await put(call);
        return json(200, guestView(call, true));
      }
      if (method === 'POST' && act === 'arrive') {
        if (!mineAsGuest) return bad('권한이 없습니다', 403);
        call = await settle(call);
        const m = call.match; if (!m || m.status !== 'moving') return bad('도착 인증을 할 수 없는 상태예요', 409);
        const checks = [null, null, null]; let fail = '', located = null;
        checks[0] = !!body.token && body.token === m.token;
        if (!checks[0]) fail = '도착 토큰이 없어요. 이 요청을 보낸 앱에서만 인증할 수 있어요.';
        if (checks[0]) {
          if (Number.isFinite(Number(body.lat)) && Number.isFinite(Number(body.lng)) && body.lat !== null) { located = dist({ lat: Number(body.lat), lng: Number(body.lng) }, m); checks[1] = located <= 150; if (!checks[1]) fail = `매장에서 약 ${located}m 떨어져 있어요. 매장에 도착한 뒤 다시 시도해 주세요.`; }
          else checks[1] = true;
        }
        if (checks[0] && checks[1]) {
          // 가게 고정 QR(매장 tagId) 또는 이 콜의 4자리 코드 중 하나가 맞으면 통과
          const tag = str(body.tag, 64);
          if (tag) { const sq = await get('S#' + m.storeId); checks[2] = !!(sq && sq.tagId && sq.tagId === tag); if (!checks[2]) fail = '이 가게의 QR이 아니에요. 매장에 붙은 요요 QR을 찍어 주세요.'; }
          else { checks[2] = str(body.code, 4) === m.code; if (!checks[2]) fail = '확인 코드가 이 매장의 것과 달라요.'; }
        }
        const ok = checks.every(c => c === true);
        if (ok) { m.status = 'arrived'; m.arrivedAt = now(); m.locationChecked = located != null; await put(call); }
        return json(200, { ok, checks, fail, usedLocation: located != null, call: guestView(call, true) });
      }
      if (method === 'POST' && act === 'cancel') {
        if (!mineAsGuest) return bad('권한이 없습니다', 403);
        let penalty = false;
        if (call.status === 'matched' && call.match.status === 'moving') { penalty = now() - call.match.startedAt > 60000 || !!body.usedFree; call.match.status = 'cancelled'; call.match.cancelledAt = now(); if (penalty) await penalize(me.id); }
        if (['open', 'matched'].includes(call.status)) { const wasMoving = call.status === 'matched'; call.status = 'cancelled'; call.cancelledAt = now(); await put(call); if (wasMoving) await reopenPost(call); }
        return json(200, { ok: true, penalty, blockedUntil: penalty ? now() + PENALTY_MS : 0 });
      }
      if (method === 'POST' && act === 'got') {
        if (!mineAsGuest) return bad('권한이 없습니다', 403);
        if (!call.match) return bad('매칭된 요청이 아니에요', 409);
        if (!['arrived', 'seated'].includes(call.match.status)) return bad('가게에 도착한 뒤에 기록할 수 있어요', 409);
        const got = body.got === 'yes' || body.got === 'no' ? body.got : null; if (!got) return bad("got은 'yes' 또는 'no'예요");
        call.match.got = got; call.match.gotAt = now(); await put(call);
        return json(200, { ok: true, got });
      }
      /* 사장님: 제안·착석 */
      const st = me.storeId && await get('S#' + me.storeId); if (!st) return bad('등록한 매장이 없어요', 403);
      if (method === 'POST' && act === 'offers') {
        if (call.status !== 'open' || now() > call.deadline) return bad('마감된 요청이에요', 409);
        if (!(call.targets || []).includes(st.id)) return bad('이 매장에 온 요청이 아니에요', 403);
        const benefit = str(body.benefit, 30); if (!benefit) return bad('혜택을 입력해 주세요');
        if (/\+/.test(benefit)) return bad('혜택은 하나만 고를 수 있어요. 합친 혜택(A + B)은 보낼 수 없어요.');
        if (LIQUOR.test(benefit)) return bad('주류를 경품으로 주는 제안은 만들 수 없어요. 음식·할인·좌석으로 입력해 주세요.');
        await store.addOffer(call.pk, st.id, makeOffer(st, call, str(body.seat, 20) || '빈 테이블', benefit, false));
        return json(200, { ok: true });
      }
      if (method === 'POST' && act === 'seat') {
        const m = call.match; if (!m || m.storeId !== st.id || m.status !== 'arrived') return bad('착석 확인을 할 수 없는 상태예요', 409);
        m.status = 'seated'; m.seatedAt = now(); await put(call);
        st.done = (st.done || 0) + 1; st.people = (st.people || 0) + call.party; await put(st);
        return json(200, { ok: true });
      }
      if (method === 'POST' && act === 'nofull') {
        const m = call.match; if (!m || m.storeId !== st.id || m.status !== 'moving') return bad('취소할 수 없는 상태예요', 409);
        m.status = 'store_cancelled'; call.status = 'store_cancelled'; await put(call);
        if (call.postId) { const p = await get('P#' + call.postId); if (p && p.callId === call.id) { p.status = 'recalled'; await put(p); } }
        return json(200, { ok: true });
      }
      return bad('없는 주소입니다', 404);
    }

    /* ----- 사장님: 내 매장 ----- */
    if (path === '/api/store') {
      const cur = me.storeId ? await get('S#' + me.storeId) : null;
      if (method === 'GET') return json(200, { store: cur || null, now: now() });
      if (method === 'PUT') {
        const name = str(body.name, 20); if (!name) return bad('매장 이름을 입력해 주세요');
        const cat = CATS.includes(body.cat) ? body.cat : '식당/카페';
        const cuisine = CUISINES[cat].includes(body.cuisine) ? body.cuisine : CUISINES[cat][0];
        const benefits = cleanList(body.benefits, ['음식 서비스 1개', '전체 10% 할인']);
        const sid = cur ? cur.id : 'st' + me.id;
        const s = Object.assign({}, cur || {}, { pk: 'S#' + sid, t: 'store', id: sid, ownerId: me.id, name, cat, cuisine, menus: cleanMenus(body.menus), max: num(body.max, 1, 30, 6), seats: cleanList(body.seats, ['4인석', '6인석'], 5, 20, false), benefits, lat: coord(body.lat, 33, 39, 37.5446), lng: coord(body.lng, 124, 132, 127.0559), open: !!body.open, tables: num(body.tables, 0, 50, 3), auto: !!body.auto, autoMin: num(body.autoMin, 1, 20, 2), autoBenefit: benefits.includes(body.autoBenefit) ? body.autoBenefit : benefits[0], avg: body.avg == null ? (cur && cur.avg) || null : Math.round(num(body.avg, 0, 1000000, DEFAULT_AVG)), nightAvg: body.nightAvg === undefined ? (cur && cur.nightAvg) || null : body.nightAvg === null || body.nightAvg === '' ? null : Math.round(num(body.nightAvg, 0, 1000000, 0)) || null, updatedAt: now(), ttl: ttl(24 * 90) });
        if ('photo' in body) { if (body.photo === null || body.photo === '') delete s.photo; else { const issue = photoIssue(body.photo); if (issue) return bad(issue); s.photo = body.photo; } }
        await put(s);
        if (me.storeId !== sid) { me.storeId = sid; await put(me); }
        return json(200, { store: s });
      }
    }
    /* ----- 사장님: 가게 프로필 사진 (W2-6) — 160×160 JPEG/PNG data URL, 50KB 이하. /api/merchant/photo는 같은 기능의 옛 주소 ----- */
    if ((path === '/api/store/photo' || path === '/api/merchant/photo') && (method === 'PUT' || method === 'DELETE')) {
      const cur = me.storeId && await get('S#' + me.storeId); if (!cur) return bad('등록한 매장이 없어요', 404);
      if (method === 'DELETE') { delete cur.photo; cur.updatedAt = now(); await put(cur); return json(200, { ok: true }); }
      const issue = photoIssue(body.photo); if (issue) return bad(issue);
      cur.photo = body.photo; cur.updatedAt = now(); await put(cur);
      return json(200, { ok: true, store: cur });
    }
    /* ----- 사장님: 매칭요청 보내기 · 목록 · 회수 (본선 v3 주 흐름) ----- */
    if (path === '/api/store/posts' || (seg[1] === 'store' && seg[2] === 'posts' && seg[3] && !seg[4])) {
      const cur = me.storeId && await get('S#' + me.storeId); if (!cur) return bad('등록한 매장이 없어요', 404);
      if (method === 'GET' && !seg[3]) {
        const posts = (await scan('post')).filter(p => p.storeId === cur.id).sort((a, b) => b.at - a.at).slice(0, 10).map(postView);
        return json(200, { posts, now: now() });
      }
      if (method === 'POST' && !seg[3]) {
        const seat = str(body.seat, 20) || (cur.seats || [])[0] || '빈 테이블';
        const benefits = (Array.isArray(body.benefits) ? body.benefits : []).map(b => str(b, 40)).filter(Boolean).slice(0, 5);
        if (!benefits.length) return bad('혜택을 하나 이상 골라 주세요');
        for (const b of benefits) { const issue = benefitIssue(b, priced(cur)); if (issue) return bad(issue); }
        if (benefits.filter(isDiscount).length > 1) return bad('할인은 10% 하나만 쓸 수 있어요.');
        // 한 가게에 열린 매칭요청은 1개: 이전 것은 회수한다(이미 손님이 잡은 건 그대로 둔다).
        for (const p of (await scan('post')).filter(p => p.storeId === cur.id && p.status === 'open')) { p.status = 'recalled'; await put(p); }
        const at = now();
        const post = { pk: '', t: 'post', id: id(), storeId: cur.id, seat, cap: seatCap(seat, cur.max || 4), benefits, note: str(body.note, 60), at, until: at + POST_MS, status: 'open', ttl: ttl(24) };
        post.pk = 'P#' + post.id; await put(post);
        return json(200, { post: postView(post) });
      }
      if (method === 'DELETE' && seg[3]) {
        const p = await get('P#' + str(seg[3], 24)); if (!p || p.storeId !== cur.id) return bad('매칭요청을 찾을 수 없어요', 404);
        if (p.status === 'open') { p.status = 'recalled'; await put(p); }
        return json(200, { ok: true });
      }
    }
    /* ----- 시연: 가상 매장 5곳이 1.5초 간격으로 매칭요청을 보낸다 ----- */
    if (method === 'POST' && path === '/api/demo/posts') {
      const all = (await scan('store')).filter(s => s.open);
      const want = Array.isArray(body.storeIds) && body.storeIds.length ? all.filter(s => body.storeIds.includes(s.id)) : all.filter(s => s.example);
      const picks = want.slice(0, 5);
      picks.forEach((s, i) => setTimeout(async () => {
        try {
          for (const p of (await scan('post')).filter(p => p.storeId === s.id && p.status === 'open')) { p.status = 'recalled'; await put(p); }
          const seat = (s.seats || [])[0] || '4인석', at = now();
          const benefits = [s.autoBenefit || (s.benefits || [])[0] || '전체 10% 할인'].filter(b => !benefitIssue(b, priced(s)));
          const post = { pk: '', t: 'post', id: id(), storeId: s.id, seat, cap: seatCap(seat, s.max || 4), benefits: benefits.length ? benefits : ['전체 10% 할인'], note: '', at, until: at + POST_MS, status: 'open', demo: true, ttl: ttl(24) };
          post.pk = 'P#' + post.id; await put(post);
        } catch (e) { console.error('demo post failed', e && e.name); }
      }, i * 1500));
      return json(200, { ok: true, count: picks.length, storeIds: picks.map(s => s.id) });
    }
    if (method === 'GET' && path === '/api/store/inbox') {
      const cur = me.storeId && await get('S#' + me.storeId); if (!cur) return bad('등록한 매장이 없어요', 404);
      const calls = [];
      for (let c of (await scan('call'))) {
        if (!(c.targets || []).includes(cur.id) || now() - c.createdAt > RECENT_MS) continue;
        c = await settle(c);
        const st = ownerState(c, cur.id), mine = (c.offers || {})[cur.id], m = c.match, d = dist(c, cur);
        const v = { id: c.id, st, party: c.party, when: c.when, cat: c.cat, cuisines: c.cuisines || [], createdAt: c.createdAt, deadline: c.deadline, rivals: Math.max(0, c.targets.length - 1), walk: walkMin(d), dist: d, offer: mine ? { seat: mine.seat, benefit: mine.benefit, auto: mine.auto } : c.postId && m && m.storeId === cur.id ? { seat: m.seat, benefit: m.benefit, auto: false } : null, postId: c.postId || null };
        if (m && m.storeId === cur.id) { v.eta = m.deadline; if (st === 'coming' || st === 'arrived') v.code = m.code; v.locationChecked = !!m.locationChecked; }
        calls.push(v);
      }
      calls.sort((a, b) => b.createdAt - a.createdAt);
      return json(200, { store: cur, calls: calls.slice(0, 15), now: now(), congestion: await congestion() });
    }
    if (method === 'POST' && path === '/api/seed') {
      for (const s of (await scan('store')).filter(s => s.example)) await del(s.pk);
      if (body.on) for (let i = 0; i < SEEDS.length; i++) { const [name, cat, cuisine, max, seat, benefit, lat, lng, menus] = SEEDS[i]; await put({ pk: 'S#seed' + i, t: 'store', id: 'seed' + i, name, cat, cuisine, menus: menus.map(([n, p]) => ({ name: n, price: p })), max, seats: [seat], benefits: [benefit], lat, lng, open: true, tables: 3, auto: true, autoMin: 1, autoBenefit: benefit, example: true, updatedAt: now(), ttl: ttl(24 * 30) }); }
      return json(200, { ok: true, count: body.on ? SEEDS.length : 0 });
    }
    return bad('없는 주소입니다', 404);
  } catch (e) {
    if (e.name === 'ConditionalCheckFailedException') return bad('이미 마감된 요청이에요', 409);
    console.error(e);
    return bad('서버 오류가 발생했어요', 500);
  }
};

/* ---------- W2-6: 시연 가게 121곳 가져오기 + 시연 매칭요청 봇 ----------
   demo-stores.json(scripts/import-demo-stores.ts가 만든다)의 가짜 60·더미 10곳을 가게 id 기준으로 upsert 하고,
   사장님 계정 51곳(이미 DB에 있음)에는 봇 대상 표시만 한다. 혜택은 기준선(benefitIssue)·주류 검사를 통과한 것만 저장한다.
   봇: 1분마다, 열린 매칭요청이 없는 시연 가게 중 일부가 15분짜리 매칭요청을 낸다. 사장님이 직접 낸 매칭요청이
   30분 안에 있으면 그 가게는 건드리지 않는다. 지난 봇 매칭요청은 지워서 posts 스캔이 커지지 않게 한다. */
export async function importDemoStores(data) {
  const out = { created: 0, updated: 0, same: 0, flagged: 0, missingOwners: [], droppedBenefits: 0 };
  for (const d of data.stores) {
    const pr = { avg: d.avg, nightAvg: d.nightAvg, max: d.max, menu: d.menus };
    const ok = d.benefits.filter(b => !isAlcohol(b) && !benefitIssue(b, pr));
    out.droppedBenefits += d.benefits.length - ok.length;
    const benefits = ok.length ? ok.slice(0, 5) : ['전체 10% 할인'];
    const seed = createHash('sha256').update(JSON.stringify([data.version, d, benefits])).digest('hex').slice(0, 16);
    const cur = await get('S#' + d.id);
    if (cur && cur.demoSeed === seed) { out.same++; continue; }
    await put(Object.assign({}, cur || {}, {
      pk: 'S#' + d.id, t: 'store', id: d.id, ownerId: null, name: d.name, cat: d.cat, cuisine: d.cuisine, menus: d.menus, max: d.max,
      seats: d.seats.length ? d.seats : ['4인석'], benefits, lat: d.lat, lng: d.lng, open: true, tables: 3, auto: false, autoMin: 2,
      autoBenefit: benefits[0], avg: d.avg, nightAvg: d.nightAvg, note: d.note || '', tagId: d.tagId, alleyLevel: d.alleyLevel, hours: d.hours,
      demo: d.source, demoBot: true, demoSeed: seed, updatedAt: now(), ttl: null,
    }));
    cur ? out.updated++ : out.created++;
  }
  for (const sid of data.ownerStoreIds) {
    const cur = await get('S#' + sid);
    if (!cur) { out.missingOwners.push(sid); continue; }
    if (!cur.demoBot) { cur.demoBot = true; cur.ttl = null; await put(cur); out.flagged++; }
  }
  return out;
}

const BOT_CHANCE = 0.2, BOT_MAX_OPEN = 80, BOT_QUIET_MS = 30 * 60000;
export async function demoBotTick(rand = Math.random) {
  const t = now(), posts = await scan('post');
  for (const p of posts) if (p.bot && p.status !== 'taken' && p.until < t - 10 * 60000) await del(p.pk);   // 지난 봇 매칭요청 정리
  const busy = new Set(), owned = new Set();
  let open = 0;
  for (const p of posts) {
    if (p.status === 'open' && p.until > t) { busy.add(p.storeId); if (p.bot) open++; }
    if (!p.bot && p.at > t - BOT_QUIET_MS) owned.add(p.storeId);
  }
  let made = 0;
  for (const s of await scan('store')) {
    if (open >= BOT_MAX_OPEN) break;
    if (!s.demoBot || !s.open || busy.has(s.id) || owned.has(s.id) || rand() >= BOT_CHANCE) continue;
    const pr = priced(s), ok = (s.benefits || []).filter(b => !isAlcohol(b) && !benefitIssue(b, pr));
    const pick = ok.length ? ok.sort(() => rand() - 0.5).slice(0, 2) : ['전체 10% 할인'];
    const seats = s.seats && s.seats.length ? s.seats : ['4인석'], seat = seats[Math.floor(rand() * seats.length)];
    const post = { pk: '', t: 'post', id: id(), storeId: s.id, seat, cap: seatCap(seat, s.max || 4), benefits: pick, note: s.note || '', at: t, until: t + POST_MS, status: 'open', demo: true, bot: true, ttl: ttl(2) };
    post.pk = 'P#' + post.id; await put(post); open++; made++;
  }
  if (made) { const k = 'K#' + kstDay(t), c = (await get(k)) || { pk: k, t: 'stat', botPosts: 0, ttl: ttl(24 * 3) }; c.botPosts += made; await put(c); }
  return made;
}

/* ---------- W2-6: 운영 대시보드(admin.html) 집계 ---------- */
// 손님 위치는 보내지 않는다: 가장 가까운 출발 명소 이름으로만 바꿔 보낸다 (대시보드 '개별 손님 위치는 표시하지 않아요').
const LANDMARKS = [['성수역', 37.5446, 127.0557], ['뚝섬역', 37.5474, 127.0471], ['서울숲', 37.5444, 127.0378], ['성수카페거리', 37.5425, 127.0555]];
const nearLandmark = p => LANDMARKS.map(([n, lat, lng]) => [n, dist(p, { lat, lng })]).sort((a, b) => a[1] - b[1])[0][0];
const dashCat = s => s.cat === '식당/카페' ? (['카페', '디저트'].includes(s.cuisine) ? '카페' : '식당') : '술집';
export async function adminSummary() {
  const t = now(), today = kstDay(t), isToday = ms => ms && kstDay(ms) === today, hourOf = ms => kstHour(ms);
  const [stores, posts, calls, devices, stat] = await Promise.all([scan('store'), scan('post'), scan('call'), scan('device'), get('K#' + today)]);
  const S = new Map(stores.map(s => [s.id, { id: s.id, name: s.name, cat: dashCat(s), sub: s.cuisine || '', lat: s.lat, lng: s.lng, avg: s.avg || DEFAULT_AVG,
    benefit: (s.benefits || [])[0] || '', real: !!s.ownerId, open: !!s.open, req: 0, acc: 0, seat: 0, cancel: 0, hold: 0, until: 0 }]));
  const C = { req: (stat && stat.botPosts) || 0, ownerReq: 0, acc: 0, arr: 0, seat: 0, ppl: 0, spend: 0, noshow: 0, cancel: 0, got: 0, gotOk: 0, visit: 0, block: 0 };
  const H = {}; for (let h = 17; h <= 23; h++) H[h] = [0, 0];
  const E = [], lines = [];
  for (const p of posts) {
    const st = S.get(p.storeId); if (!st) continue;
    if (p.status === 'open' && p.until > t) st.until = Math.max(st.until, p.until);
    if (!isToday(p.at)) continue;
    st.req++; if (!p.bot) { C.req++; C.ownerReq++; }
    if (t - p.at < 30 * 60000) E.push({ t: p.at, real: !p.bot, store: p.storeId, kind: 'post', text: `${st.name} · ${p.seat} 매칭요청 · ${(p.benefits || [])[0] || ''}` });
  }
  for (const d of devices) if (isToday(d.createdAt)) C.visit++;
  for (const c of calls) {
    const m = c.match; if (!m || !isToday(c.createdAt)) continue;
    const st = S.get(m.storeId); if (!st) continue;   // 지워진 점검용 가게의 기록은 세지 않는다
    const name = st.name, n = c.party || 1;
    C.acc++; if (st) st.acc++;
    E.push({ t: c.createdAt, real: true, store: m.storeId, kind: 'accept', text: `${n}명 · ${name} 수락 · 고른 혜택 ${m.benefit}` });
    if (m.status === 'moving' && m.deadline > t) { if (st) st.hold++; lines.push({ store: m.storeId, from: nearLandmark(c), t: c.createdAt }); }
    if (m.arrivedAt || m.status === 'arrived' || m.status === 'seated') { C.arr++; if (m.arrivedAt) E.push({ t: m.arrivedAt, real: true, store: m.storeId, kind: 'arrive', text: `${name} · ${n}명 도착 인증` }); }
    if (m.status === 'seated') {
      C.seat++; C.ppl += n; C.spend += n * ((st && st.avg) || DEFAULT_AVG); if (st) st.seat++;
      const at = m.seatedAt || m.arrivedAt || c.createdAt, h = hourOf(at); if (H[h]) H[h][1]++; else H[h] = [0, 1];
      E.push({ t: at, real: true, store: m.storeId, kind: 'seat', text: `${name} · ${n}명 착석 · 혜택 드림${m.got === 'yes' ? ' · 손님 "받았어요"' : ''}` });
    }
    if (m.got) { C.got++; if (m.got === 'yes') C.gotOk++; }
    if (m.status === 'expired') { C.noshow++; E.push({ t: m.expiredAt || m.deadline, real: true, store: m.storeId, kind: 'cancel', text: `${name} · 시간 초과 취소 (도보+5분 지남)` }); }
    if (m.status === 'cancelled' || c.status === 'store_cancelled') { C.cancel++; if (st) st.cancel++; E.push({ t: m.cancelledAt || c.cancelledAt || c.createdAt, real: true, store: m.storeId, kind: 'cancel', text: c.status === 'store_cancelled' ? `${name} · 자리가 찼어요 · 홀드 취소 (손님 패널티 없음)` : `${name} · 손님이 이동 취소` }); }
  }
  E.sort((a, b) => b.t - a.t);
  return { now: t, day: today, stores: [...S.values()], counters: C, hours: H, events: E.slice(0, 60), lines, openPosts: posts.filter(p => p.status === 'open' && p.until > t).length };
}

/* ---------- 운영 대시보드 v12: GET /api/admin/live?minutes=240 (대시보드 파일이 읽는 모양 그대로) ---------- */
// 오늘(KST) 합계 · 가게별 합계 · 최근 minutes분 피드. 손님 개인정보(기기 · 이름 · 전화)는 넣지 않는다. 추천 점수도 없다.
export async function adminLive({ minutes = 240 } = {}) {
  const t = now(), today = kstDay(t), isToday = ms => ms && kstDay(ms) === today, since = t - Math.min(Math.max(+minutes || 240, 5), 1440) * 60000;
  const [stores, posts, calls] = await Promise.all([scan('store'), scan('post'), scan('call')]);
  const S = new Map(stores.map(s => [s.id, { id: s.id, name: s.name, cat: s.cat, cuisine: s.cuisine || '', lat: s.lat, lng: s.lng, real: !!s.ownerId,
    posts: 0, matched: 0, arrived: 0, seated: 0, moving: 0, people: 0, noShow: 0, got: 0, gotYes: 0, cancelled: 0, openPost: null }]));
  const T = { posts: 0, matched: 0, arrived: 0, seated: 0, people: 0, noShow: 0, cancelled: 0, got: 0, gotYes: 0 };
  const feed = [], hours = {};
  for (const p of posts) {
    const s = S.get(p.storeId); if (!s) continue;
    if (p.status === 'open' && p.until > t && (!s.openPost || p.until > s.openPost.until)) s.openPost = { benefits: (p.benefits || []).filter(b => !isAlcohol(b)), until: p.until };
    if (!isToday(p.at)) continue;
    s.posts++; T.posts++;
    if (p.at >= since) feed.push({ type: 'post', at: p.at, store: s.name, seat: p.seat, benefit: (p.benefits || []).filter(b => !isAlcohol(b))[0] || '' });
  }
  for (const c of calls) {
    const m = c.match; if (!m || !isToday(c.createdAt)) continue;
    const s = S.get(m.storeId); if (!s) continue;
    const n = c.party || 1, base = { store: s.name, party: n, walk: m.walk || 0 };
    s.matched++; T.matched++;
    if (c.createdAt >= since) { const lm = LANDMARKS.find(x => x[0] === nearLandmark(c)); feed.push({ type: 'matched', at: c.createdAt, ...base, from: [lm[1], lm[2]] }); }   // 손님 위치 대신 가장 가까운 랜드마크
    if (m.status === 'moving' && m.deadline > t) s.moving++;
    if (m.arrivedAt || m.status === 'arrived' || m.status === 'seated') { s.arrived++; T.arrived++; if (m.arrivedAt && m.arrivedAt >= since) feed.push({ type: 'arrived', at: m.arrivedAt, ...base }); }
    if (m.status === 'seated') { s.seated++; s.people += n; T.seated++; T.people += n; const h = kstHour(m.seatedAt || m.arrivedAt || c.createdAt); hours[h] = (hours[h] || 0) + 1; }
    if (m.got) { s.got++; T.got++; if (m.got === 'yes') { s.gotYes++; T.gotYes++; } }
    if (m.status === 'expired') { s.noShow++; T.noShow++; const at = m.expiredAt || m.deadline; if (at >= since) feed.push({ type: 'expired', at, ...base }); }
    if (m.status === 'cancelled' || c.status === 'store_cancelled') {
      s.cancelled++; T.cancelled++; const at = m.cancelledAt || c.cancelledAt || c.createdAt;
      if (at >= since) feed.push({ type: c.status === 'store_cancelled' ? 'store_cancelled' : 'cancelled', at, ...base });
    }
  }
  feed.sort((a, b) => b.at - a.at);
  return { now: t, day: today, totals: T, stores: [...S.values()], feed: feed.slice(0, 80), hours };
}
