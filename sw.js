/* Offline-Speicher: die App laeuft nach dem ersten Laden auch ohne Internet. Neue Version = neuer Name. */
const V = 'aep-lite-web-2026-12-30-0615';
const FILES = ['./', './index.html', './css/style.css', './core.wasm', './manifest.webmanifest', './js/core.js', './js/store.js', './js/engine.js', './js/edit.js', './js/fxpanel.js', './js/ui.js', './js/worklets.js', './js/dspworker.js', './js/master.js', './js/pitch.js', './js/pitchdsp.js', './js/bestof.js', './js/bestofdsp.js', './js/sepworker.js', './js/lame.min.js', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
/* Antworten bekommen Isolations-Kopfzeilen: dann darf die Trenn-KI mehrere Prozessorkerne nutzen (deutlich schneller) */
function coi(r) { if (!r || r.status === 0 || r.type === 'opaque') return r; const h = new Headers(r.headers);
  h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); }
self.addEventListener('fetch', e => { if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(cc => cc.put(e.request, c)); } return coi(r); }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(coi))); });
