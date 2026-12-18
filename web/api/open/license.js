// 서울시 일반음식점 인허가 정보(OA-23056, aiLOCALDATA_072404, 서울 전체 약 54만 건)로 사장님 가입 때 영업 중인지 확인한다.
// 서울시 API가 사업장명(BPLCNM)으로 바로 찾아 주므로 미리 받아 둘 필요가 없다.
// GET /api/open/license?q=가게이름 → { results:[{ name, addr, state, open, kind, since }], total }
// 인증키는 버셀 환경변수 SEOUL_API_KEY 에만 둔다.
const cache = new Map(); // 같은 이름은 10분 동안 다시 묻지 않는다

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const key = String(process.env.SEOUL_API_KEY || '').trim();
  const q = String(req.query.q || '').trim().slice(0, 30);
  if (q.length < 2) return res.status(400).json({ error: '가게 이름을 2글자 이상 입력해 주세요' });
  if (!key) return res.status(503).json({ error: '인증키가 설정되지 않았어요' });
  const hit = cache.get(q);
  if (hit && Date.now() - hit.at < 600000) return res.json(hit.body);
  try {
    // 순서: 인허가일자(빈칸) / 영업상태코드(빈칸=전체) / 사업장명
    const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/aiLOCALDATA_072404/1/40/%20/%20/${encodeURIComponent(q)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const raw = await r.text();
    let d;
    try { d = JSON.parse(raw); } catch { return res.status(502).json({ error: '서울시 응답을 읽지 못했어요', status: r.status, detail: raw.split(key).join('KEY').replace(/\s+/g, ' ').slice(0, 300) }); }
    const b = d.aiLOCALDATA_072404;
    const code = b?.RESULT?.CODE || d?.RESULT?.CODE;
    if (!b && code !== 'INFO-200') return res.status(502).json({ error: '서울시 인허가 데이터를 받지 못했어요' });
    const rows = (b?.row || []).map((x) => ({
      name: String(x.BPLCNM || '').trim(),
      addr: String(x.RDNWHLADDR || x.SITEWHLADDR || '').trim(),
      state: String(x.DTLSTATENM || x.TRDSTATENM || '').trim(),
      open: String(x.TRDSTATEGBN).trim() === '01',
      kind: String(x.UPTAENM || '').trim(),
      since: String(x.APVPERMYMD || '').trim(),
    }));
    // 영업 중 먼저, 이름이 똑같은 것 먼저, 성수동 먼저
    const score = (x) => (x.open ? 4 : 0) + (x.name === q ? 2 : 0) + (/성수/.test(x.addr) ? 1 : 0);
    rows.sort((a, b2) => score(b2) - score(a));
    const body = { results: rows.slice(0, 8), total: b?.list_total_count || 0, source: '서울시 일반음식점 인허가 정보(OA-23056)' };
    cache.set(q, { at: Date.now(), body });
    return res.json(body);
  } catch (e) {
    return res.status(502).json({ error: '서울시 인허가 데이터에 연결하지 못했어요', detail: String(e?.cause?.code || e?.name || '') });
  }
}
