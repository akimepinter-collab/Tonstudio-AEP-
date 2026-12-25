/* Offline-Speicher: die App laeuft nach dem ersten Laden auch ohne Internet. Neue Version = neuer Name. */
const V = 'aep-lite-web-2026-12-25-1600';
const FILES = ['./', './index.html', './css/style.css', './core.wasm', './manifest.webmanifest', './js/core.js', './js/store.js', './js/engine.js', './js/edit.js', './js/fxpanel.js', './js/ui.js', './js/worklets.js', './js/dspworker.js', './js/master.js', './js/pitch.js', './js/pitchdsp.js', './js/lame.min.js', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => { if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(cc => cc.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }))); });
