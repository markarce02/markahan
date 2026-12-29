/* markAhan+ phone app: keeps the app's own small files (page, icons) on the phone.
   The portal itself always loads live from Google, so grades are never stale. */
var CACHE = 'markahan-shell-v2';
var FILES = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('markahan-shell-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;   // the portal is never cached
  e.respondWith(fetch(e.request).then(function (r) {
    var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return r;
  }).catch(function () { return caches.match(e.request).then(function (r) { return r || caches.match('index.html'); }); }));
});

/* phone & PC notifications sent by the portal (Firebase Cloud Messaging, data messages) */
self.addEventListener('push', function (e) {
  var d = {};
  try { var j = e.data ? e.data.json() : {}; d = j.data || (j.notification ? { title: j.notification.title, body: j.notification.body } : j); } catch (x) { d = { title: 'markAhan+', body: e.data ? e.data.text() : '' }; }
  var opt = { body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', data: { link: d.link || './' }, renotify: !!d.tag, tag: d.tag || undefined, vibrate: [200, 100, 200] };
  e.waitUntil(self.registration.showNotification(d.title || 'markAhan+', opt));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var link = (e.notification.data && e.notification.data.link) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if (list[i].url.indexOf(self.registration.scope) === 0 && 'focus' in list[i]) return list[i].focus(); }
    return self.clients.openWindow(link);
  }));
});
