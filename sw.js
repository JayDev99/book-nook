// Book Nook service worker: offline app shell + reminder notifications.
const VERSION = 'bn-v6';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/badge-96.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('bn-v') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Fonts: keep a copy so the app looks right offline.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open('bn-fonts').then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  // Book covers: keep a copy so they show offline.
  if (req.destination === 'image' && (url.hostname.endsWith('openlibrary.org') || url.hostname.endsWith('archive.org') || url.hostname === 'books.google.com' || url.hostname.endsWith('mzstatic.com'))) {
    e.respondWith(caches.open('bn-covers').then(async (c) => {
      const hit = await c.match(req); if (hit) return hit;
      const r = await fetch(req); if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r;
    }));
    return;
  }
  if (url.origin !== location.origin) return; // account sync goes straight to the network
  // Pages and app files: network first so updates arrive, cache when offline.
  e.respondWith(fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req.mode === 'navigate' ? './' : req, copy)); }
    return r;
  }).catch(async () => (await caches.match(req.mode === 'navigate' ? './' : req, { ignoreSearch: true })) || caches.match('./')));
});

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

async function checkReminder() {
  const c = await caches.open('bn-state');
  const r = await c.match('reminder.json');
  if (!r) return;
  const s = await r.json();
  if (!s.notify) return;
  const now = new Date(); const today = ymd(now);
  if (s.lastRead === today) return;
  const [h, m] = (s.time || '20:00').split(':').map(Number);
  const due = new Date(); due.setHours(h, m, 0, 0);
  if (now < due) return;
  const sent = await c.match('nudged.txt');
  if (sent && (await sent.text()) === today) return;
  await c.put('nudged.txt', new Response(today));
  await self.registration.showNotification('Did you read today?', {
    body: 'Hi ' + (s.name || 'there') + '! Even a few pages keeps your streak going.',
    icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: 'bn-reminder'
  });
}

self.addEventListener('periodicsync', (e) => { if (e.tag === 'bn-reminder') e.waitUntil(checkReminder()); });

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const w of list) if ('focus' in w) return w.focus();
    return self.clients.openWindow('./');
  }));
});
