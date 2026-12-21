// 흐름 체험 페이지(demo.html) 전용 서비스워커.
// demo.html 안의 iframe(손님 앱 · 사장님 화면 · 운영 대시보드)이 보내는 /api 요청만 가로채, 부모 페이지(demo.html)의 가상 서버로 넘긴다.
// iframe이 아닌 일반 방문(요요 앱을 그냥 연 경우)의 /api 요청은 건드리지 않고 그대로 네트워크로 보낸다.
// 하위 경로 배포(GitHub Pages: /저장소이름/)에서는 앱이 쓰는 루트 경로(/assets · /icons · /owner.html …)를 그 경로 아래로 옮겨 준다.
const BASE = new URL(self.registration.scope).pathname;   // 로컬 '/', GitHub Pages '/yoyo-night-econ-HT/'
const SUB = BASE !== '/';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/open/')) {
    // 공공데이터 프록시는 정적 호스팅(하위 경로 배포)에 없다. 앱은 실패하면 기본 값을 보여 준다.
    if (SUB) e.respondWith(json(503, { error: '시연 페이지에는 공공데이터 프록시가 없어요' }));
    return;
  }
  if (p.startsWith('/api/')) { e.respondWith(route(e)); return; }
  if (SUB && !p.startsWith(BASE) && e.request.mode !== 'navigate') e.respondWith(fetch(new Request(BASE + p.slice(1) + url.search, e.request)));
});

const json = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-yoyo-demo': '1' } });

async function route(e) {
  const from = e.clientId ? await self.clients.get(e.clientId) : null;
  if (!from || from.frameType !== 'nested') return fetch(e.request);
  const tops = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter(c => c.frameType === 'top-level' && new URL(c.url).pathname === BASE + 'demo.html');
  if (!tops.length) return fetch(e.request);
  const top = tops.find(c => c.focused) || tops[tops.length - 1];
  const url = new URL(e.request.url), headers = {};
  e.request.headers.forEach((v, k) => { headers[k] = v; });
  const body = ['GET', 'HEAD'].includes(e.request.method) ? undefined : await e.request.text();
  const ch = new MessageChannel();
  const reply = new Promise(ok => {
    ch.port1.onmessage = m => ok(m.data);
    setTimeout(() => ok({ status: 503, body: JSON.stringify({ error: '시연 서버가 응답하지 않아요. 체험 페이지를 새로고침해 주세요.' }) }), 8000);
  });
  const fromPath = '/' + new URL(from.url).pathname.slice(BASE.length);   // '/', '/owner.html', '/admin.html'
  top.postMessage({ type: 'yoyo-demo-api', method: e.request.method, path: url.pathname, query: url.search, headers, body, from: fromPath }, [ch.port2]);
  const r = await reply;
  return json(r.status, r.body);
}
