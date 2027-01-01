// Muzilyrical — Service Worker v18 (network-first: updates always reach users)
const CACHE = 'muzilyrical-v18';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/config.js',
  './js/links.js',
  './js/download.js',
  './js/lyrics.js',
  './js/albumart.js',
  './js/studio.js',
  './js/export.js',
  './js/ragina.js',
  './js/frame.js',
  './js/voice.js',
  './js/sunoapi.js',
  './js/github.js',
  './manifest.json',
  './assets/muzilyrical-logo.svg',
  './assets/muzilyrical-logo.png',
  './config.yml.example'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only handle same-origin; let audio/API cross-origin requests go straight to network
  if (url.origin !== self.location.origin) return;

  const isHTML = request.mode === 'navigate' ||
    url.pathname.endsWith('/') || url.pathname.endsWith('index.html');

  if (isHTML) {
    // Network-first for the page itself so new deploys show immediately
    e.respondWith(
      fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy));
        return res;
      }).catch(() => caches.match(request).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for JS/CSS/assets: serve cache instantly, refresh in background
  e.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
