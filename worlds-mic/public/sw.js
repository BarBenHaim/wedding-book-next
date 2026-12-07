// service worker: app-shell cache (offline shell only; live data is never cached) + push with a deep link
const V = 'wm-v7'; const SHELL = ['/', '/styles.css', '/app.js', '/speak.js', '/sheets.js', '/core.js', '/icons.js', '/player.js', '/fx.js', '/manifest.webmanifest', '/art/halo.webp', '/art/grille.webp', '/art/lonely.webp'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/media/')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((m) => m || caches.match('/'))));
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'המיקרופון של העולם', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'המיקרופון של העולם', { body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', dir: 'rtl', lang: 'he', tag: d.kind || 'wm', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ('focus' in c) { c.postMessage({ type: 'deeplink', url }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
