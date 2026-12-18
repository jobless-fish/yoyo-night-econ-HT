// 서울시 야경명소 정보(OA-22579, 서비스명 viewNightSpot): 서울문화포털 '서울의 밤'에 올라온 야간 명소와 운영시간.
// GET /api/open/nightspot → { spots:[{ title, cat, lat, lng, time, free, url }], fetchedAt, source }
// 인증키는 버셀 환경변수 SEOUL_API_KEY 에만 둔다. 하루 한 번 갱신되는 데이터라 6시간 동안 다시 묻지 않는다.
let cache = null;
const num = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const key = String(process.env.SEOUL_API_KEY || '').trim();
  if (!key) return res.status(503).json({ error: '인증키가 설정되지 않았어요' });
  if (cache && Date.now() - cache.fetchedAt < 6 * 3600000) return res.json(cache);
  try {
    const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/viewNightSpot/1/1000/`;
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const raw = await r.text();
    let d;
    try { d = JSON.parse(raw); } catch { return res.status(502).json({ error: '서울시 응답을 읽지 못했어요', detail: raw.split(key).join('KEY').replace(/\s+/g, ' ').slice(0, 300) }); }
    const rows = d?.viewNightSpot?.row;
    if (!Array.isArray(rows)) return res.status(502).json({ error: d?.RESULT?.MESSAGE || d?.viewNightSpot?.RESULT?.MESSAGE || '데이터가 없어요' });
    const spots = rows.map((x) => ({
      title: String(x.TITLE || '').trim(),
      cat: String(x.SUBJECT_CD || '').trim(),
      lat: num(x.LA), lng: num(x.LO),
      time: String(x.OPERATING_TIME || '').replace(/\s+/g, ' ').trim(),
      free: String(x.FREE_YN || '').trim(),
      url: String(x.URL || '').trim(),
    })).filter((x) => x.title && x.lat && x.lng);
    cache = { spots, fetchedAt: Date.now(), source: '서울시 야경명소 정보(OA-22579)' };
    return res.json(cache);
  } catch (e) {
    return res.status(502).json({ error: '서울시 데이터에 연결하지 못했어요', detail: String(e?.cause?.code || e?.message || '') });
  }
}
