// 홈 화면 설치용. 화면은 항상 서버에서 새로 받고, 버전이 붙은 화면 파일만 캐시합니다.
// 사용자 자료와 Firebase 응답은 저장하지 않습니다.
const SW_VERSION = 'v168-light3';
const CACHE_NAME = 'oninter-' + SW_VERSION;
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
  await self.clients.claim();
})()));
const STATIC_FILE = /\/(?:lite\/(?:app|firebase|ibsched|barcode|staff|staff-xlsx)\.js|barcode\.css|staff\.css|oninter_logo\.webp|data\/popup-products\.json)$/;
self.addEventListener('fetch', e => {
  const req = e.request;
  // 앱 화면은 항상 서버에서 새로 받아 옛 버전이 남지 않게 (안 되면 평소대로)
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => fetch(req)));
    return;
  }
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.searchParams.has('v') || !STATIC_FILE.test(url.pathname)) return;
  e.respondWith((async () => {
    let cache;
    try {
      cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(req);
      if (hit) return hit;
    } catch (err) { return fetch(req); }
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') {
      try { await cache.put(req, res.clone()); } catch (err) { }
    }
    return res;
  })());
});
