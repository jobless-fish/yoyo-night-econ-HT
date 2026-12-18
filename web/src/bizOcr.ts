// 사업자등록증 사진 → 상호·등록번호·대표자·개업일 자동 입력. 먼저 AI(서버 /api/open/bizocr)로 읽고, 안 되면 무료 글자 인식(tesseract.js, 폰 안에서 처리)으로 읽는다.
export type BizScan = { no?: string; rep?: string; open?: string; name?: string; raw?: string };

// 작은 사진은 글자를 못 읽어서, 가로 1400px 안팎으로 키우고 흑백으로 바꾼 뒤 읽는다.
async function prepare(file: File): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  // 작은 사진은 가로 2000px까지 키우고, 아주 큰 폰 사진은 2400px로 줄여 속도를 맞춘다
  const scale = bmp.width < 2000 ? Math.min(5.5, 2000 / bmp.width) : Math.min(1, 2400 / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.filter = 'grayscale(1)';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

// "주식회사 아임웹 Imweb Corp.)" → "주식회사 아임웹" (괄호·영문 표기 떼기)
const cleanName = (v: string) => v.split(/[(（]/)[0].replace(/\s+[A-Za-z0-9][A-Za-z0-9 .,&'-]*\)?\s*$/, '').trim();

export function parseBiz(text: string): BizScan {
  const t = text.replace(/[|]/g, ' ');
  const out: BizScan = {};
  const nums = [...t.matchAll(/(\d{3})\s*[-–—~]\s*(\d{2})\s*[-–—~]\s*(\d{5})/g)].map((m) => m[1] + m[2] + m[3]);
  if (nums.length) out.no = nums[0];
  // 대표자: "대 표 자 : 홍길동"처럼 콜론 뒤가 한글 이름 2~4자뿐인 줄
  const rep = t.match(/(?:표\s*자|성\s*명)\s*[:：]\s*([가-힣](?:[ ]?[가-힣]){1,4})/) || t.match(/[:：][ ]*([가-힣](?:[ ]?[가-힣]){1,3})[ ]*$/m);
  if (rep) out.rep = rep[1].replace(/\s/g, '').slice(0, 4);
  // 등록증에서 처음 나오는 날짜가 개업연월일이다(아래쪽 날짜는 발급일)
  const d = t.match(/((?:19|20)\d{2})\s*[년넌녀]\s*(\d{1,3})\s*\S{1,2}?\s*(\d{1,3})\s*[일잉]/);
  // 숫자가 하나 더 붙어 읽히면("083") 앞뒤 자리를 먼저 쓴다
  const two = (x: string) => [x.length === 3 ? x[0] + x[2] : x, x.slice(-2), x.slice(0, 2)].map(Number);
  if (d) {
    const mo = two(d[2]).find((v) => v >= 1 && v <= 12) ?? 0, day = two(d[3]).find((v) => v >= 1 && v <= 31) ?? 0;
    if (mo >= 1 && mo <= 12 && day >= 1 && day <= 31) out.open = d[1] + String(mo).padStart(2, '0') + String(day).padStart(2, '0');
  }
  const name = t.match(/(?:상\s*호|법\s*인\s*명[^:：]*)\s*[:：]\s*([^\n(]+)/);
  if (name) out.name = cleanName(name[1]);
  else {
    // 라벨을 못 읽었으면: 등록번호 줄 바로 다음 줄의 콜론 뒤가 상호(법인명)
    const lines = t.split('\n');
    const i = lines.findIndex((l) => /\d{3}\s*-\s*\d{2}\s*-\s*\d{5}/.test(l));
    const next = i >= 0 ? lines.slice(i + 1, i + 3).find((l) => /[:：]/.test(l)) : undefined;
    const v = next ? cleanName(next.split(/[:：]/).slice(1).join(':')) : '';
    if (v && v.length >= 2) out.name = v;
  }
  return out;
}

// AI 사진 읽기(서버 /api/open/bizocr, Gemini 무료)용: 가로 최대 1600px JPEG로 줄여 보낸다
async function toJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9).split(',')[1];
}

async function scanByAi(file: File): Promise<BizScan | null> {
  try {
    const r = await fetch('/api/open/bizocr', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: await toJpeg(file), mediaType: 'image/jpeg' }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    if (!d || d.source !== 'ai') return null;
    const out: BizScan = {};
    if (d.name) out.name = d.name;
    if (/^\d{10}$/.test(d.no)) out.no = d.no;
    if (d.rep) out.rep = d.rep;
    if (/^\d{8}$/.test(d.open)) out.open = d.open;
    return Object.keys(out).length ? { ...out, raw: 'ai' } : null;
  } catch {
    return null;
  }
}

// AI로 먼저 읽고, 안 되면(키 없음·연결 실패) 무료 글자 인식으로 읽는다
export async function scanBiz(file: File, onProgress: (p: number) => void): Promise<BizScan> {
  onProgress(0.1);
  const ai = await scanByAi(file);
  if (ai) { onProgress(1); return ai; }
  const [{ createWorker }, canvas] = await Promise.all([import('tesseract.js'), prepare(file)]);
  const worker = await createWorker(['kor', 'eng'], 1, {
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
  try {
    const { data } = await worker.recognize(canvas);
    return { ...parseBiz(data.text), raw: data.text };
  } finally {
    await worker.terminate();
  }
}
