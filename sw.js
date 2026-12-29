// Offline support. Change VERSION whenever any app file changes.
const VERSION = 'markahan-scan-app-v11', READER = 'markahan-scan-reader-v1';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/store.js', 'js/config.js', 'js/drive.js', 'js/papers.js', 'js/record.js', 'js/layout.js', 'js/imaging.js', 'js/scanner.js', 'js/aim.js', 'js/ids.js', 'js/account.js', 'js/scan-core.js', 'js/scan-worker.js', 'js/match.js', 'js/reader.js', 'js/reader-worker.js', 'vendor/jsQR.js', 'vendor/qrcode.mjs', 'vendor/ort.wasm.bundle.min.mjs', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('markahan-scan-app-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// These two headers let the handwriting reader use more than one processor core.
const isolate = (r) => { if (!r || r.status !== 200 || r.type === 'opaque') return r; const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin'); return new Response(r.body, { status: 200, headers: h }); };
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const hit = await (await caches.open(READER)).match(e.request) || await (await caches.open(VERSION)).match(e.request, { ignoreSearch: true });
    return isolate(hit || await fetch(e.request));
  })());
});
