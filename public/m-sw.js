/* 言文字會員 PWA service worker：只快取 App 殼；/api、/auth 一律走網路。改版時換 VERSION。 */
const VERSION = 'm-v83';
const SHELL = ['/m', '/', '/vendor/qrcode.min.js', '/menu-lib.js?v=options-i18n-1', '/order-lib.js?v=options-i18n-1', '/brand-sites/stay-entry.js?v=stay-self-service-20270102', '/m-host.js', '/m-event.js', '/m.webmanifest', '/m-icon-192.png', '/m-icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  if (e.request.mode === 'navigate') {
    if (url.pathname !== '/' && !url.pathname.startsWith('/m') && !url.pathname.startsWith('/host')) return;
    const shell = url.pathname === '/' || url.pathname.startsWith('/host') ? '/' : '/m';
    e.respondWith(fetch(e.request).then(r => { if (r.ok) caches.open(VERSION).then(c => c.put(shell, r.clone())); return r; }).catch(() => caches.match(shell)));
    return;
  }
  e.respondWith(fetch(e.request).then(r => { if (r.ok && SHELL.includes(url.pathname + url.search)) caches.open(VERSION).then(c => c.put(e.request, r.clone())); return r; }).catch(() => caches.match(e.request)));
});
/* 館內公告推播（KK 12/19）：排程 venue-notice-push 送出 {title,body,url}；點通知開回 App */
self.addEventListener('push', e => { let m = {}; try { m = e.data ? e.data.json() : {}; } catch (x) {} e.waitUntil(self.registration.showNotification(String(m.title || '言文字館內公告'), { body: String(m.body || ''), icon: '/m-icon-192.png', badge: '/m-icon-192.png', tag: 'venue-notice', renotify: true, data: { url: String(m.url || '/') } })); });
self.addEventListener('notificationclick', e => { e.notification.close(); const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href; e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => { const w = ws.find(c => c.url.startsWith(self.location.origin)); if (w) return w.navigate(url).then(c => (c || w).focus()); return self.clients.openWindow(url); })); });
