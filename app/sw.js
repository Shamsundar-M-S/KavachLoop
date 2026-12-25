// Caches the app so it opens and works without internet after the first visit.
const C = 'kavachloop-v2';
const FILES = ['./', './index.html', './style.css', './app.js', './detector.js', './ranker.js', './hospitals.js', './demo-logs.js', './icon.svg', './manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES))));
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))); });
