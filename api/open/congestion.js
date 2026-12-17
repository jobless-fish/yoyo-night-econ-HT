// 서울시 실시간 도시데이터(OA-21285) 장소 혼잡도. 인증키는 버셀 환경변수 SEOUL_API_KEY 에만 둔다(화면 코드에 안 들어감).
// GET /api/open/congestion?area=성수카페거리 → { area, level(0~3), label, msg, observedAt(ms), fetchedAt }
const LEVEL = { '여유': 0, '보통': 1, '약간 붐빔': 2, '붐빔': 3 };
const ALLOWED = new Set(['성수카페거리', '뚝섬한강공원', '서울숲공원', '동대문 관광특구', 'DDP(동대문디자인플라자)']);
const cache = new Map(); // 같은 장소는 60초 동안 다시 묻지 않는다

// "2026-12-16 09:40" (한국 시각) → ms
const kstToMs = (s) => {
  const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]) : 0;
};

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const key = String(process.env.SEOUL_API_KEY || '').trim();
  const area = String(req.query.area || '성수카페거리');
  if (!ALLOWED.has(area)) return res.status(400).json({ error: '지원하지 않는 장소예요' });
  if (!key) return res.status(503).json({ error: '인증키가 설정되지 않았어요', connected: false });
  const hit = cache.get(area);
  if (hit && Date.now() - hit.fetchedAt < 60000) return res.json(hit);
  try {
    const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/citydata_ppltn/1/5/${encodeURIComponent(area)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const raw = await r.text();
    let d;
    try { d = JSON.parse(raw); } catch { return res.status(502).json({ error: '서울시 응답을 읽지 못했어요', status: r.status, detail: raw.split(key).join('KEY').replace(/\s+/g, ' ').slice(0, 300) }); }
    const row = (d['SeoulRtd.citydata_ppltn'] || [])[0];
    if (!row) return res.status(502).json({ error: d?.RESULT?.MESSAGE || d?.['RESULT.MESSAGE'] || '데이터가 없어요', connected: true });
    const out = {
      area: row.AREA_NM,
      level: LEVEL[row.AREA_CONGEST_LVL] ?? null,
      label: row.AREA_CONGEST_LVL,
      msg: row.AREA_CONGEST_MSG,
      observedAt: kstToMs(row.PPLTN_TIME),
      fetchedAt: Date.now(),
      source: '서울시 실시간 도시데이터(OA-21285)',
      connected: true,
    };
    cache.set(area, out);
    return res.json(out);
  } catch (e) {
    return res.status(502).json({ error: '서울시 데이터에 연결하지 못했어요', connected: false, detail: String(e?.cause?.code || e?.name || '') });
  }
}
