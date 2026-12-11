/*
 * 수족관 관리자 설치(PWA)용. 늘 인터넷의 새 파일을 먼저 쓰고(고친 앱이 바로 보이게), 인터넷이 없으면 저장해 둔 것을 쓴다.
 * 2026-12-11: 브라우저 HTTP 캐시(GitHub Pages 10분)를 거치면 고친 뒤에도 예전 앱이 떠서 늘 서버에 확인한다(cache: no-cache, 같으면 304).
 * 기본 수족관 파일(base/*.aqua)도 한 번 받으면 저장해 둔다.
 */
const CACHE = 'aquarium-manager-v2';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'link.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if ((req.headers.get('accept') || '').includes('text/event-stream')) return;   // 시험용 다리(bridge)의 끝없는 흐름은 그대로
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req).then(m => m || caches.match('index.html'))));
});
