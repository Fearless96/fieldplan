/* FieldPlan service worker: app works as an installed phone app and the agenda/work orders stay readable without connection */
const VERSION = 'fp-v43';
const SHELL = ['/', '/index.html', '/app.css', '/core.js', '/i18n.js', '/i18n-d1.js', '/i18n-d2.js', '/i18n-d3.js', '/i18n-d4.js', '/i18n-d5.js', '/i18n-d6.js', '/i18n-d7.js', '/office.js', '/workorders.js', '/planning.js', '/docs.js', '/mechanic.js', '/extra.js', '/offline.js', '/desktop.js', '/knowledge.js', '/chat.js', '/setup-ui.js', '/help.js', '/mail.js', '/dunning-ui.js', '/custforms-ui.js', '/archive-ui.js', '/inventory-ui.js', '/picking-ui.js', '/outline-ui.js', '/companies-ui.js', '/finance-ui.js', '/orgtools-ui.js', '/lastchange-ui.js', '/vendor/zxing.min.js', '/icon.svg', '/icon-192.png', '/manifest.json'];
const API_CACHE = 'fp-api';
const CACHEABLE_API = [/^\/api\/me$/, /^\/api\/settings$/, /^\/api\/appointments/, /^\/api\/workorders(\/\d+)?(\?.*)?$/, /^\/api\/measurement-forms/, /^\/api\/objects\/\d+\/(history|measurements)$/, /^\/api\/items/, /^\/api\/mechanics$/, /^\/api\/manuals/, /^\/api\/manual-folders$/];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== API_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'logout') caches.delete(API_CACHE); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname + url.search;
  // API: network first, fall back to the last known answer
  if (url.pathname.startsWith('/api/')) {
    if (!CACHEABLE_API.some((r) => r.test(p))) return;
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(API_CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.open(API_CACHE).then((c) => c.match(req)).then((m) => m || new Response(JSON.stringify({ error: 'No connection — this information is not available offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))));
    return;
  }
  // photos and PDFs (e.g. product manuals): kept after the first download, so they also open without connection
  if (url.pathname.startsWith('/files/')) {
    const keep = (res) => res.ok && /^(image\/|application\/pdf)/.test(res.headers.get('content-type') || '') && Number(res.headers.get('content-length') || 0) < 30 * 1024 * 1024;
    e.respondWith(caches.open(API_CACHE).then((c) => c.match(req, { ignoreSearch: true }).then((m) => m || fetch(req).then((res) => { if (keep(res)) c.put(req, res.clone()); return res; }))));
    return;
  }
  if (url.pathname.startsWith('/print/')) return;
  // app shell: network first (always latest version), cache as fallback
  e.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req.mode === 'navigate' ? '/index.html' : req, copy)); } return res; })
    .catch(() => caches.match(req.mode === 'navigate' ? '/index.html' : req).then((m) => m || caches.match('/index.html'))));
});
