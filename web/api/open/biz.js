// 국세청 사업자등록정보 진위확인 및 상태조회(공공데이터포털 15081808)
// POST /api/open/biz { no, rep, open } → { valid, status, statusCode, message }
// 인증키는 버셀 환경변수 DATA_GO_KR_KEY(일반 인증키 Decoding)에만 둔다.
export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST만 돼요' });
  const key = String(process.env.DATA_GO_KR_KEY || '').trim();
  if (!key) return res.status(503).json({ error: '국세청 조회 인증키가 아직 없어요' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const no = String(body.no || '').replace(/\D/g, '');
  const rep = String(body.rep || '').trim();
  const open = String(body.open || '').replace(/\D/g, '');
  if (no.length !== 10 || !rep || open.length !== 8) return res.status(400).json({ error: '번호·대표자·개업일을 확인해 주세요' });
  try {
    const r = await fetch(`https://api.odcloud.kr/api/nts-businessman/v1/validate?serviceKey=${key.includes("%") ? key : encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ businesses: [{ b_no: no, start_dt: open, p_nm: rep }] }),
      signal: AbortSignal.timeout(10000),
    });
    const raw = await r.text();
    let d;
    try { d = JSON.parse(raw); } catch { return res.status(502).json({ error: '국세청 응답을 읽지 못했어요', detail: raw.split(key).join('KEY').slice(0, 200) }); }
    const row = d?.data?.[0];
    if (!row) return res.status(502).json({ error: d?.msg || '국세청 응답이 비어 있어요', code: d?.status_code || d?.code });
    let st = row.status || {};
    // 번호·대표자·개업일이 안 맞으면, 번호만으로 상태를 한 번 더 본다(번호는 맞는데 이름·날짜가 틀린 건지 알려 주려고)
    if (row.valid !== '01') {
      try {
        const s = await fetch(`https://api.odcloud.kr/api/nts-businessman/v1/status?serviceKey=${key.includes('%') ? key : encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ b_no: [no] }),
          signal: AbortSignal.timeout(8000),
        });
        st = (await s.json())?.data?.[0] || {};
      } catch { /* 상태 조회는 실패해도 괜찮다 */ }
    }
    return res.json({
      valid: row.valid === '01',
      message: row.valid === '01' ? '국세청 정보와 일치해요' : (row.valid_msg || '국세청 정보와 맞지 않아요'),
      status: st.b_stt || '',
      statusCode: st.b_stt_cd || '',
      source: '국세청 사업자등록정보 진위확인(공공데이터포털)',
    });
  } catch (e) {
    return res.status(502).json({ error: '국세청에 연결하지 못했어요', detail: String(e?.cause?.code || e?.name || '') });
  }
}
