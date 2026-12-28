/* ============================================================
   모닝스터디 Service Worker
   - 앱 셸 프리캐시 (CACHE_NAME = morning-study-v3)
   - index.html / data/lessons.json / config.js / 내비게이션 요청: network-first
       → 매일 새 학습·설정 변경도 즉시 최신 반영, 오프라인 시 캐시 fallback
   - 아이콘 / CSS / JS 등 정적 자원: stale-while-revalidate
   - 외부 POST(Azure 정밀 채점 API) 및 다른 출처 요청: 가로채지 않고 그대로 통과
   ============================================================ */
const CACHE_NAME = 'morning-study-v4';

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css?v=3',
  './config.js?v=4',
  './app.js?v=3',
  './data/lessons.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './og-image.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isNetworkFirst(request, url) {
  if (request.mode === 'navigate') return true;
  let scopePath = '/';
  try {
    scopePath = new URL(self.registration.scope).pathname;
  } catch (err) {
    scopePath = '/';
  }
  const rel = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : url.pathname.replace(/^\//, '');
  return rel === '' || rel === 'index.html' || rel === 'data/lessons.json' || rel === 'config.js';
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // POST 등 API 요청과 다른 출처(정밀 채점 서버)는 서비스워커가 캐시하지 않고 바로 네트워크로 보낸다.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // ---------- network-first: HTML / 학습 데이터 / 설정 ----------
  if (isNetworkFirst(request, url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          if (request.mode === 'navigate') {
            const shell = await caches.match('./index.html');
            if (shell) return shell;
          }
          return new Response('오프라인 상태입니다. 연결 후 다시 시도해 주세요.', {
            status: 503,
            statusText: 'Offline',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        })
    );
    return;
  }

  // ---------- stale-while-revalidate: 정적 자원 ----------
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: true });

    const network = fetch(request)
      .then((response) => {
        if (response && response.ok) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
      .catch(() => null);

    if (cached) return cached;
    const fresh = await network;
    if (fresh) return fresh;
    return new Response('오프라인 상태입니다.', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  })());
});
