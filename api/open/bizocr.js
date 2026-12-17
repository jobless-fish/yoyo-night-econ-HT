// 사업자등록증 사진 → 상호·등록번호·대표자·개업일 (구글 Gemini 무료 등급으로 읽기)
// POST /api/open/bizocr { image: base64(JPEG), mediaType } → { name, no, rep, open, source:'ai' }
// 키는 버셀 환경변수 GEMINI_API_KEY 에만 둔다. 사진은 읽기만 하고 우리 쪽에 저장하지 않는다.
// 주의: 무료 등급은 구글이 보낸 내용을 서비스 개선에 쓸 수 있다 → 시연용. 실서비스는 유료 등급으로 바꾼다.
// 키가 없거나 실패하면 화면이 무료 글자 인식(tesseract)으로 돌아간다.

// 무료 등급에서 쓸 수 있는 가벼운 모델을 순서대로 시도한다(없는 이름이면 다음 것). GEMINI_MODEL 로 고정할 수 있다.
const MODELS = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite,gemini-2.5-flash').split(',').map((s) => s.trim()).filter(Boolean);

const PROMPT = `이 사진은 한국 사업자등록증이다. 아래 네 칸을 사진에 적힌 그대로 읽어 JSON으로만 답해라.
- name: 상호 또는 법인명(단체명). 괄호 안 영문 표기는 빼라.
- no: 등록번호 숫자 10자리만 (하이픈 없이).
- rep: 대표자 또는 성명.
- open: 개업연월일을 YYYYMMDD 8자리로.
읽을 수 없거나 사업자등록증이 아니면 그 칸은 빈 문자열로 둬라. 추측해서 채우지 마라.`;

const SCHEMA = {
  type: 'OBJECT',
  properties: { name: { type: 'STRING' }, no: { type: 'STRING' }, rep: { type: 'STRING' }, open: { type: 'STRING' } },
  required: ['name', 'no', 'rep', 'open'],
};

async function ask(model, key, image, mediaType) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mediaType, data: image } }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0 },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const d = await r.json().catch(() => ({}));
  return { status: r.status, d };
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST만 돼요' });
  const key = String(process.env.GEMINI_API_KEY || '').trim();
  if (!key) return res.status(503).json({ error: 'AI 사진 읽기 키가 아직 없어요' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const image = String(body.image || '');
  const mediaType = ['image/jpeg', 'image/png', 'image/webp'].includes(body.mediaType) ? body.mediaType : 'image/jpeg';
  if (!image || image.length > 4_000_000) return res.status(400).json({ error: '사진이 없거나 너무 커요' });
  let last = null;
  try {
    for (const model of MODELS) {
      const { status, d } = await ask(model, key, image, mediaType);
      // 없는 모델(404/400)이나 일시 과부하(500/503)면 다음 모델로
      if (status === 404 || status >= 500 || status === 400 && /model/i.test(d?.error?.message || '')) { last = { status, model }; continue; }
      if (status !== 200) return res.status(status === 429 ? 429 : 502).json({ error: status === 429 ? '무료 사용량을 넘었어요. 잠시 후 다시 해 주세요' : 'AI 사진 읽기에 실패했어요', status, model });
      const text = d?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      let r;
      try { r = JSON.parse(text); } catch { return res.status(502).json({ error: 'AI 답을 읽지 못했어요', model }); }
      return res.json({
        name: String(r.name || '').trim().slice(0, 40),
        no: String(r.no || '').replace(/\D/g, '').slice(0, 10),
        rep: String(r.rep || '').replace(/\s/g, '').slice(0, 10),
        open: String(r.open || '').replace(/\D/g, '').slice(0, 8),
        model,
        source: 'ai',
      });
    }
    return res.status(502).json({ error: '쓸 수 있는 AI 모델을 찾지 못했어요', last });
  } catch (e) {
    return res.status(502).json({ error: 'AI 사진 읽기에 연결하지 못했어요', detail: String(e?.name || '') });
  }
}
