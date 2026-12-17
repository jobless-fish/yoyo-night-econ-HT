// 서울시 실시간 도시데이터(OA-21285) 전체판 한 번 호출로: 문화행사 · 실시간 상권 · 인구 예측
// GET /api/open/area?area=성수카페거리 → { area, events[], commerce, forecast[], observedAt }
// 인증키는 버셀 환경변수 SEOUL_API_KEY 에만 둔다.
const ALLOWED = new Set(['성수카페거리', '뚝섬한강공원', '서울숲공원', '동대문 관광특구', 'DDP(동대문디자인플라자)']);
const LEVEL = { '여유': 0, '보통': 1, '약간 붐빔': 2, '붐빔': 3 };
const CMRCL = { '한산한': 0, '보통': 1, '분주한': 2, '바쁜': 3 };
const cache = new Map(); // 같은 장소는 5분 동안 다시 묻지 않는다

const kstToMs = (s) => {
  const m = String(s || '').match(/(\d{4})-?(\d{2})-?(\d{2})\s*(\d{2}):?(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]) : 0;
};
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const num = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);

function parse(c, area) {
    const pp = arr(c.LIVE_PPLTN_STTS)[0] || {};
    const cm = arr(c.LIVE_CMRCL_STTS)[0] || {};
    return {
      area: c.AREA_NM || area,
      level: LEVEL[pp.AREA_CONGEST_LVL] ?? null,
      label: pp.AREA_CONGEST_LVL || '',
      observedAt: kstToMs(pp.PPLTN_TIME),
      people: [num(pp.AREA_PPLTN_MIN), num(pp.AREA_PPLTN_MAX)],
      forecast: arr(pp.FCST_PPLTN).map((f) => ({ at: kstToMs(f.FCST_TIME), level: LEVEL[f.FCST_CONGEST_LVL] ?? null, label: f.FCST_CONGEST_LVL || '' })).filter((f) => f.at).slice(0, 12),
      commerce: cm.AREA_CMRCL_LVL ? {
        level: CMRCL[cm.AREA_CMRCL_LVL] ?? null,
        label: cm.AREA_CMRCL_LVL,
        payCount: num(cm.AREA_SH_PAYMENT_CNT),
        payMin: num(cm.AREA_SH_PAYMENT_AMT_MIN),
        payMax: num(cm.AREA_SH_PAYMENT_AMT_MAX),
        at: kstToMs(cm.CMRCL_TIME),
        byKind: arr(cm.CMRCL_RSB).map((b) => ({ big: b.RSB_LRG_CTGR, mid: b.RSB_MID_CTGR, label: b.RSB_PAYMENT_LVL, level: CMRCL[b.RSB_PAYMENT_LVL] ?? null, count: num(b.RSB_SH_PAYMENT_CNT), stores: num(b.RSB_MCT_CNT) })).filter((b) => b.mid),
      } : null,
      events: arr(c.EVENT_STTS).map((e) => ({ name: e.EVENT_NM, period: e.EVENT_PERIOD, place: e.EVENT_PLACE, free: e.PAY_YN === 'N' || e.PAY_YN === '무료', url: e.URL, lat: num(e.EVENT_Y), lng: num(e.EVENT_X) })).filter((e) => e.name).slice(0, 8),
      fetchedAt: Date.now(),
      source: '서울시 실시간 도시데이터(OA-21285)',
    };
}

// 성수 주변 명소: 문화행사는 이 명소들 것을 합쳐 보여 준다
const NEAR = { '성수카페거리': ['서울숲공원', '뚝섬한강공원'] };

async function load(key, area) {
  const hit = cache.get(area);
  if (hit && Date.now() - hit.fetchedAt < 5 * 60000) return hit;
  const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/citydata/1/5/${encodeURIComponent(area)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const c = (await r.json()).CITYDATA;
  if (!c) throw new Error('nodata');
  const out = parse(c, area);
  cache.set(area, out);
  return out;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const key = String(process.env.SEOUL_API_KEY || '').trim();
  const area = String(req.query.area || '성수카페거리');
  if (!ALLOWED.has(area)) return res.status(400).json({ error: '지원하지 않는 장소예요' });
  if (!key) return res.status(503).json({ error: '인증키가 설정되지 않았어요' });
  const debug = req.query.debug === '1';
  if (!debug) {
    try {
      const [main, ...near] = await Promise.all([load(key, area), ...(NEAR[area] || []).map((a) => load(key, a).catch(() => null))]);
      const seen = new Set();
      const events = [main, ...near].filter(Boolean).flatMap((x) => x.events.map((e) => ({ ...e, spot: x.area }))).filter((e) => !seen.has(e.name) && seen.add(e.name)).slice(0, 8);
      return res.json({ ...main, events });
    } catch (e) {
      return res.status(502).json({ error: '서울시 데이터에 연결하지 못했어요', detail: String(e?.cause?.code || e?.message || '') });
    }
  }
  try {
    const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/citydata/1/5/${encodeURIComponent(area)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const raw = await r.text();
    let d;
    try { d = JSON.parse(raw); } catch { return res.status(502).json({ error: '서울시 응답을 읽지 못했어요', detail: raw.split(key).join('KEY').replace(/\s+/g, ' ').slice(0, 300) }); }
    const c = d.CITYDATA || d['SeoulRtd.citydata']?.[0] || null;
    if (!c) return res.status(502).json({ error: d?.RESULT?.MESSAGE || d?.['RESULT.MESSAGE'] || '데이터가 없어요', top: Object.keys(d) });
    if (debug) {
      const shape = {};
      for (const [k, v] of Object.entries(c)) shape[k] = Array.isArray(v) ? { n: v.length, first: v[0] && typeof v[0] === 'object' ? Object.fromEntries(Object.entries(v[0]).map(([a, b]) => [a, Array.isArray(b) ? `[${b.length}] ${JSON.stringify(b[0] || {}).slice(0, 300)}` : String(b).slice(0, 60)])) : v[0] } : typeof v === 'object' && v ? Object.keys(v) : String(v).slice(0, 60);
      return res.json(shape);
    }
    return res.json({ error: 'debug only' });

  } catch (e) {
    return res.status(502).json({ error: '서울시 데이터에 연결하지 못했어요', detail: String(e?.cause?.code || e?.name || '') });
  }
}
