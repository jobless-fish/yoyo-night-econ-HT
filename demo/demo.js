// 요요 흐름 체험: 실서버 코드(jaricall.mjs)를 이 탭에서 돌리고, iframe 세 개(손님 앱 · 사장님 화면 · 운영 대시보드)의 /api 요청을
// 서비스워커(/demo-sw.js)를 거쳐 여기로 받는다. 오른쪽 콘솔은 실서버 ops/watch-db.sh가 찍는 모양 그대로 legacy_items를 보여 준다.
import { useStore, handler, importDemoStores, demoBotTick } from './server/jaricall.js';
import DEMO_STORES from './server/demo-stores.js';
import { createMemoryStore } from './server/memory-store.js';

const $ = s => document.querySelector(s);
// 로컬은 '/', GitHub Pages는 '/yoyo-night-econ-HT/'처럼 하위 경로에 올라간다.
const BASE = location.pathname.replace(/demo\.html$/, '');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kst = ms => new Date(ms + 9 * 3600000).toISOString().slice(11, 19);

/* ---------- 시연 사장님 · 시연 매장 (이 탭 안에서만 만든다) ---------- */
const OWNER = { email: 'owner@example.com', password: 'yoyo-demo-1234', name: '시연 사장님', agree: true };
const STORE = {
  name: '시연 매장 · 성수 골목식탁', cat: '식당/카페', cuisine: '한식',
  menus: [{ name: '계란말이', price: 12000 }, { name: '김치찌개', price: 9000 }],
  max: 6, avg: 30000, nightAvg: 30000, seats: ['4인 테이블', '2인 테이블 × 2'],
  benefits: ['계란말이 12,000원', '전체 10% 할인'], lat: 37.5449, lng: 127.0565, open: true, tables: 3,
};
const TAG = 'tg_demo_store';   // 가게에 붙는 고정 QR 값 (손님 앱은 /?store=값 으로 열린다)

/* ---------- 콘솔: docker compose logs (app 컨테이너가 찍는 줄) ---------- */
const logs = $('#logs');
const appLog = (...a) => {
  logs.textContent += 'app-1  | ' + a.map(x => typeof x === 'string' ? x : x instanceof Error ? (x.stack || x.message) : JSON.stringify(x)).join(' ') + '\n';
  logs.scrollTop = logs.scrollHeight;
};
const realError = console.error.bind(console);
console.error = (...a) => { realError(...a); appLog(...a); };

/* ---------- 저장소 + 서버 ---------- */
const touched = new Map();   // pk → 마지막으로 바뀐 시각 (콘솔에서 잠깐 강조)
const db = createMemoryStore(pk => { if (pk) touched.set(pk, Date.now()); dirty = true; });
useStore(db);
let dirty = true, STORE_ID = '';

async function call(method, path, { query, headers = {}, body } = {}) {
  const r = await handler({
    requestContext: { http: { method } }, rawPath: path,
    queryStringParameters: query ? Object.fromEntries(new URLSearchParams(query)) : undefined,
    headers, body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body), isBase64Encoded: false,
  });
  return { status: r.statusCode, body: r.body };
}
const callJson = async (m, p, b, tok) => {
  const r = await call(m, p, { body: b, headers: tok ? { authorization: 'Bearer ' + tok } : {} });
  const d = JSON.parse(r.body); if (r.status >= 400) throw new Error(d.error || r.status); return d;
};

/* ---------- 요청 흐름 기록 ---------- */
const reqs = $('#reqs');
const WHO = { '/': ['손님', 'guest'], '/owner.html': ['사장님', 'owner'], '/admin.html': ['대시보드', 'admin'] };
let showGets = false;
function logReq(from, method, path, status) {
  if (method === 'GET' && !showGets) return;
  const [who, cls] = WHO[from] || [from, ''];
  const li = document.createElement('li');
  li.innerHTML = `<span class="t">${kst(Date.now())}</span><span class="who ${cls}">${esc(who)}</span><span class="p">${esc(method)} ${esc(path)}</span><span class="s${status >= 400 ? ' e' : ''}">${status}</span>`;
  reqs.append(li);
  while (reqs.children.length > 200) reqs.firstChild.remove();
  reqs.scrollTop = reqs.scrollHeight;
}

/* ---------- 서비스워커가 넘겨 준 /api 요청 처리 ---------- */
navigator.serviceWorker?.addEventListener('message', async e => {
  const d = e.data; if (!d || d.type !== 'yoyo-demo-api') return;
  let res;
  if (d.body && d.body.length > 1_000_000) res = { status: 413, body: JSON.stringify({ error: '요청이 너무 커요' }) };
  else {
    try { res = await call(d.method, d.path, { query: d.query.slice(1), headers: d.headers, body: d.body }); }
    catch (err) { console.error(err); res = { status: 500, body: JSON.stringify({ error: '서버 오류가 발생했어요' }) }; }
  }
  e.ports[0].postMessage(res);
  logReq(d.from, d.method, d.path + d.query, res.status);
});

/* ---------- 콘솔: watch-db.sh 화면 ---------- */
const started = Date.now();
function upFor(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 1) return 'Less than a second';
  if (s < 60) return s + ' seconds';
  if (s < 120) return 'About a minute';
  if (s < 3600) return Math.floor(s / 60) + ' minutes';
  return s < 7200 ? 'About an hour' : Math.floor(s / 3600) + ' hours';
}
// psql처럼 한글은 두 칸으로 센다
const cw = s => [...String(s)].reduce((n, c) => n + (/[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6×]/.test(c) ? 2 : 1), 0);
// 한글 폭이 글꼴마다 달라도 줄이 맞도록 칸마다 폭(ch)을 고정한다. 칸 폭 계산은 psql과 같이 한글을 두 칸으로 센다.
const cell = (s, w, center) => `<span class="c${center ? ' m' : ''}" style="width:${w}ch">${esc(s)}</span>`;
function psql(cols, rows) {
  const w = cols.map((c, i) => Math.max(cw(c), ...rows.map(r => cw(r[i]))));
  const line = (r, center) => ' ' + r.map((v, i) => cell(v, w[i], center)).join(' | ');
  return { head: line(cols, true), sep: w.map(n => '-'.repeat(n + 2)).join('+'), lines: rows.map(r => line(r)) };
}
const watch = $('#watch');
function paintWatch() {
  const up = upFor(Date.now() - started), t = Date.now();
  const at = d => Number(d.createdAt ?? d.at ?? 0);
  const mine = db.rows().filter(r => (r.t === 'post' && r.data.storeId === STORE_ID) || (r.t === 'call' && r.data.match && r.data.match.storeId === STORE_ID))
    .sort((a, b) => at(b.data) - at(a.data)).slice(0, 5);
  const rows = mine.map(r => [r.pk, r.t, r.data.seat ?? '', r.data.status ?? '', r.data.match?.status ?? '', r.data.match?.code ?? '', kst(Math.floor(at(r.data) / 1000) * 1000)]);
  const tb = psql(['pk', 't', 'seat', 'status', 'step', 'code', 'at'], rows);
  watch.innerHTML = [
    '<span class="p">$ docker compose ps</span>',
    `yoyo-app-1  Up ${up}`, `yoyo-caddy-1  Up ${up}`, `yoyo-db-1  Up ${up} (healthy)`, `yoyo-vapp-1  Up ${up}`, '',
    `<span class="p">$ psql  매칭요청(post) · 콜(call) — ${esc(STORE_ID)}   ${kst(t)}</span>`,
    tb.head, tb.sep,
    ...tb.lines.map((l, i) => t - (touched.get(mine[i].pk) || 0) < 1600 ? `<span class="hot">${l}</span>` : l),
    '', `<span class="dim">legacy_items 전체 ${db.rows().length}행 · 0.7초마다 다시 읽음 (ops/watch-db.sh와 같은 질의)</span>`,
  ].join('\n');
  paintSteps(mine.map(r => r.data));
}

/* ---------- 체험 순서 ---------- */
const STEPS = ['사장님 화면에서 매칭요청 보내기', '손님 앱에서 시연 매장 고르기', '가게 QR 찍기로 도착 인증', '사장님 화면에서 착석 확인'];
function paintSteps(items) {
  const calls = items.filter(d => d.t === 'call'), last = calls[0];
  const step = !items.some(d => d.t === 'post') ? 0 : !last ? 1
    : last.match.status === 'moving' ? 2 : last.match.status === 'arrived' ? 3 : last.match.status === 'seated' ? 4 : 1;
  $('#steps').innerHTML = STEPS.map((s, i) => `<li class="${i < step ? 'done' : i === step ? 'now' : ''}"><i>${i < step ? '✓' : i + 1}</i>${esc(s)}</li>`).join('');
  $('#qr').disabled = step !== 2;
}

/* ---------- iframe 크기 맞추기 ---------- */
function fit() {
  for (const box of document.querySelectorAll('.fit')) {
    if (box.hidden) continue;
    const f = box.querySelector('iframe'), w = +box.dataset.w, phone = !!box.closest('.guest'), pad = phone ? 36 : 0;
    // 손님 앱은 폰 크기 그대로 줄이고, 사장님 화면 · 대시보드는 칸 높이를 꽉 채운다.
    const s = phone ? Math.min((box.clientWidth - pad) / w, (box.clientHeight - pad) / +box.dataset.h, 1) : Math.min(box.clientWidth / w, 1);
    const h = phone ? +box.dataset.h : Math.round(box.clientHeight / s);
    Object.assign(f.style, { width: w + 'px', height: h + 'px', transform: `translateX(-50%) scale(${s})` });
  }
}
addEventListener('resize', fit);
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => {
  document.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
  document.querySelectorAll('[data-tabpane]').forEach(p => { p.hidden = p.dataset.tabpane !== b.dataset.tab; });
  fit();
};

/* ---------- 시작 ---------- */
async function boot() {
  if (!('serviceWorker' in navigator)) throw new Error('이 브라우저는 서비스워커를 쓸 수 없어요. 크롬 · 엣지 · 사파리 최신판으로 열어 주세요.');
  await navigator.serviceWorker.register(BASE + 'demo-sw.js', { scope: BASE });
  await navigator.serviceWorker.ready;
  navigator.serviceWorker.startMessages();

  // 실서버 index.ts와 같은 시작 순서: 시연 가게 70곳을 넣고 봇을 한 번 돌린 뒤 1분마다 돌린다.
  appLog('demo stores', JSON.stringify(await importDemoStores(DEMO_STORES)));
  // 시연 사장님 가입 → 가게 등록 (앱이 부르는 주소 그대로)
  const { token } = await callJson('POST', '/api/auth/signup', OWNER);
  const { store } = await callJson('PUT', '/api/store', STORE, token);
  STORE_ID = store.id;
  await db.put({ ...(await db.get('S#' + STORE_ID)), tagId: TAG });   // 가게 고정 QR 발급
  const tick = async () => { try { const n = await demoBotTick(); if (n) appLog(`(체험 페이지) 시연 가게 봇: 매칭요청 ${n}개`); } catch (e) { console.error('demo bot failed', e.name); } };
  await tick(); setInterval(tick, 60_000);

  // 지난 체험의 로그인 · 화면 상태는 이 탭의 새 서버에 없으므로 지우고 시작한다.
  for (const k of ['yoyo_token', 'yoyo_state_v1', 'jaricall_state_v1']) localStorage.removeItem(k);
  sessionStorage.removeItem('yoyo_owner_token');
  localStorage.setItem('yoyo_owner_token', token);
  localStorage.setItem('yoyo_onboarded_v1', '1');   // 첫 실행 권한 안내는 건너뛴다 (QR로 다시 열 때 흐름을 가리지 않게)

  $('#guest').src = BASE + '?skipintro';
  $('#owner').src = BASE + 'owner.html';
  $('#admin').src = BASE + 'admin.html';
  fit();
  setInterval(paintWatch, 700); paintWatch();
  $('#boot').hidden = true;
}

$('#reset').onclick = () => location.reload();
$('#bot').onclick = async () => { const n = await demoBotTick(); appLog(`(체험 페이지) 시연 가게 봇: 매칭요청 ${n}개`); };
$('#qr').onclick = () => { $('#guest').contentWindow.location.href = BASE + '?store=' + TAG; };
const getToggle = document.createElement('label');
getToggle.innerHTML = ' <input type="checkbox"> GET도 보기';
getToggle.style.cssText = 'font:12px Pretendard,system-ui,sans-serif;color:#9FA8B6;margin-left:6px;cursor:pointer';
getToggle.querySelector('input').onchange = e => { showGets = e.target.checked; };
$('#reqs').previousElementSibling.append(getToggle);

boot().catch(e => { realError(e); const b = $('#boot'); b.textContent = '체험 페이지를 켜지 못했어요: ' + e.message; b.classList.add('err'); });
