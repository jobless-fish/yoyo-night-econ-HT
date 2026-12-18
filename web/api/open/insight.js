// 사장님 상권 요약: 생활인구(OA-14991 행정동 생활인구, 시간대별) + 상권분석 추정매출(OA-22175 행정동)
// GET /api/open/insight?dong=11200650 → { dong, people: { date, byHour[24] }, sales: { quarter, kinds[] } }
// 인증키는 버셀 환경변수 SEOUL_API_KEY 에만 둔다. 둘 다 며칠~분기 늦게 올라오는 통계라 하루 한 번만 묻는다.
const DONGS = { '11200650': '성수1가1동', '11200660': '성수1가2동', '11200670': '성수2가1동', '11200690': '성수2가3동' };
const cache = new Map();
const base = (key) => `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json`;
const ymd = (t) => new Date(t + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');

async function get(url, key) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  const raw = await r.text();
  try { return JSON.parse(raw); } catch { return { _raw: raw.split(key).join('KEY').replace(/\s+/g, ' ').slice(0, 200) }; }
}
const rows = (d) => { const k = Object.keys(d || {}).find((x) => d[x] && Array.isArray(d[x].row)); return k ? d[k].row : []; };
const msg = (d) => { const k = Object.keys(d || {}).find((x) => d[x]?.RESULT); return (k ? d[k].RESULT : d?.RESULT)?.MESSAGE || d?._raw || ''; };

// 생활인구: 서울시 공개가 4~5달 늦다. 가장 최근 날짜를 먼저 찾고, 그날까지 7일 평균을 시간대별로 낸다
async function people(key, dong) {
  const head = rows(await get(`${base(key)}/SPOP_LOCAL_RESD_DONG/1/1`, key))[0];
  if (!head) return null;
  const last = String(head.STDR_DE_ID);
  const t0 = Date.UTC(+last.slice(0, 4), +last.slice(4, 6) - 1, +last.slice(6, 8));
  const days = Array.from({ length: 7 }, (_, i) => new Date(t0 - i * 86400000).toISOString().slice(0, 10).replace(/-/g, ''));
  const sum = Array(24).fill(0), cnt = Array(24).fill(0);
  await Promise.all(days.map(async (date) => {
    for (const r of rows(await get(`${base(key)}/SPOP_LOCAL_RESD_DONG/1/24/${date}/%20/${dong}`, key))) {
      const h = +r.TMZON_PD_SE; sum[h] += +r.TOT_LVPOP_CO; cnt[h] += 1;
    }
  }));
  if (!cnt.some(Boolean)) return null;
  return { from: days[6], to: last, byHour: sum.map((v, h) => (cnt[h] ? Math.round(v / cnt[h]) : null)) };
}

// 추정매출: 최근 분기부터 거꾸로 찾아 이 동의 업종별 매출·저녁(17~21시)·밤(21~24시) 비율을 읽는다
async function sales(key, dong) {
  const now = new Date(Date.now() + 9 * 3600000);
  let y = now.getUTCFullYear(), q = Math.floor(now.getUTCMonth() / 3) + 1;
  for (let i = 0; i < 8; i++) {
    q -= 1; if (q === 0) { q = 4; y -= 1; }
    const yq = `${y}${q}`;
    // 이 API는 분기로만 거를 수 있다. 행은 동 코드 순이라 앞에서부터 1000줄씩 4쪽씩 읽다가 이 동을 지나면 멈춘다
    const rs = [];
    let empty = false;
    for (let page = 0; page < 20 && !empty; page += 4) {
      const pages = await Promise.all([0, 1, 2, 3].map((k) => get(`${base(key)}/VwsmAdstrdSelngW/${(page + k) * 1000 + 1}/${(page + k + 1) * 1000}/${yq}`, key).then(rows)));
      for (const pr of pages) rs.push(...pr.filter((r) => String(r.ADSTRD_CD) === dong));
      const tail = pages.flat().at(-1);
      if (!tail) empty = true;
      else if (String(tail.ADSTRD_CD) > dong && rs.length) break;
      if (page === 0 && !pages[0].length) break; // 이 분기 자료 없음
    }
    if (rs.length) {
      const kinds = rs.map((r) => {
        const total = +r.THSMON_SELNG_AMT || 0;
        return {
          name: r.SVC_INDUTY_CD_NM,
          total,
          evening: total ? Math.round(((+r.TMZON_17_21_SELNG_AMT || 0) / total) * 100) : null,
          night: total ? Math.round(((+r.TMZON_21_24_SELNG_AMT || 0) / total) * 100) : null,
        };
      }).filter((k) => /한식|중식|일식|양식|분식|호프|간이주점|커피|제과|패스트푸드|치킨/.test(k.name || '')).sort((a, b) => b.total - a.total).slice(0, 6);
      return { quarter: `${y}년 ${q}분기`, kinds };
    }
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const key = String(process.env.SEOUL_API_KEY || '').trim();
  const dong = String(req.query.dong || '11200650');
  if (!DONGS[dong]) return res.status(400).json({ error: '지원하지 않는 동이에요' });
  if (!key) return res.status(503).json({ error: '인증키가 설정되지 않았어요' });
  if (req.query.probe === 'spop' || req.query.probe === 'selng') {
    const date = String(req.query.date || ymd(Date.now() - 5 * 86400000));
    const url = req.query.probe === 'spop' ? `${base(key)}/SPOP_LOCAL_RESD_DONG/1/3${req.query.nodate ? "" : `/${date}`}${req.query.nodong ? '' : `/%20/${dong}`}` : `${base(key)}/VwsmAdstrdSelngW/${+req.query.at || 1}/${+req.query.at || 1}/${String(req.query.yq || '20252')}${/^[0-9A-Z_/]*$/.test(String(req.query.tail || '')) ? String(req.query.tail || '').replace(/_/g, '%20') : ''}`;
    const d = await get(url, key);
    const k0 = Object.keys(d || {})[0];
    return res.json({ message: msg(d), total: d?.[k0]?.list_total_count, first: rows(d)[0] || null });
  }
  const hit = cache.get(dong);
  if (hit && Date.now() - hit.fetchedAt < 6 * 3600000) return res.json(hit);
  try {
    const [p, s] = await Promise.all([people(key, dong).catch(() => null), sales(key, dong).catch(() => null)]);
    const out = { dong, dongName: DONGS[dong], people: p, sales: s, fetchedAt: Date.now(), source: '서울시 생활인구 · 상권분석서비스 추정매출' };
    if (p || s) cache.set(dong, out);
    return res.json(out);
  } catch (e) {
    return res.status(502).json({ error: '서울시 데이터에 연결하지 못했어요', detail: String(e?.name || '') });
  }
}
