// Muzilyrical — Service Worker (PWA offline cache)
const CACHE = 'muzilyrical-v1';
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
  './manifest.json',
  './assets/muzilyrical-logo.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
});

self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then((r) => r || fetch(e.request))
  );
});
