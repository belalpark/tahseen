/* تحصين — offline cache. Pages, code and texts: network first (so updates show at once), cache when offline.
   Fonts and icons: cache first. Audio streams from the network and is never cached here. */
const CACHE = 'tahseen-v11';
const STATE = 'tahseen-state';   // written by the app: time of the last counted reading
const ASSETS = [
  './', 'index.html', 'styles.css', 'app.js', 'data/ruqyah.json', 'data/zahrawayn.json', 'data/adhkar.json', 'vendor/adhan.js', 'data/push.json', 'manifest.webmanifest',
  'fonts/UthmanicHafs-v-3.0.ttf', 'fonts/amiri-700.woff2', 'fonts/amiri-latin-700.woff2',
  'fonts/ruqaa-700.woff2', 'fonts/ruqaa-latin-700.woff2',
  'icons/logo-mark.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== STATE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const put = (req, res) => { if (res && res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; };
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== self.location.origin) return;
  if (/\/(fonts|icons)\//.test(u.pathname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => put(req, res))));
    return;
  }
  const key = req.mode === 'navigate' ? new URL('./', self.location).href : req;
  e.respondWith(
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(res => put(key, res))
      .catch(() => caches.match(key, { ignoreSearch: true }))
  );
});

/* ---------- reminders (Web Push, sent every 6 hours by the tahseen-push Cloudflare Worker) ---------- */
const plural = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : (n >= 3 && n <= 10) ? n + ' ' + few : n + ' ' + many;
function ago(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 60) return 'منذ ' + plural(Math.max(m, 1), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
  const h = Math.floor(m / 60);
  if (h < 24) return 'منذ ' + plural(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
  const d = Math.floor(h / 24);
  return 'منذ ' + plural(d, 'يوم', 'يومين', 'أيام', 'يوماً');
}
const readState = () => caches.open(STATE).then(c => c.match('state.json')).then(r => r ? r.json() : {}).catch(() => ({}));
const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع'];
const dayKey = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const setBadge = () => { try { if (self.navigator.setAppBadge) self.navigator.setAppBadge(1).catch(() => {}); } catch (err) { /* unsupported */ } };
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  e.waitUntil(readState().then(st => {
    const opts = { icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', lang: 'ar', dir: 'rtl', renotify: true };
    if (d.kind === 'pray' || d.kind === 'adhk') {       // prayer time, or morning / evening adhkar: the server wrote the text for this device's place
      return self.registration.showNotification(d.title || 'تحصين', Object.assign(opts, { body: d.body || '', tag: 'tahseen-' + d.kind + (d.p || ''), data: { url: d.url || './' } }));
    }
    if (d.kind === 'zah') {
      // الزهراوان: name the next part that is still unread today (the app keeps today's progress in the state cache)
      const done = st.zah && st.zah.day === dayKey() ? st.zah.done || [] : [];
      let k = 0; while (k < 7 && done.includes(k)) k++;
      if (k >= 7) return self.registration.showNotification('الزهراوان', Object.assign(opts, { body: 'أتممت أقسام اليوم السبعة — تقبّل الله منك.', tag: 'tahseen-zah', data: { url: './#/z' } }));
      setBadge();
      const range = st.zparts && st.zparts[k] ? st.zparts[k] + '. ' : '';
      const left = 7 - done.length;
      return self.registration.showNotification('الزهراوان · القسم ' + ORD[k], Object.assign(opts, {
        body: range + (left > 1 ? 'بقي ' + left + ' أقسام اليوم. ' : 'هذا آخر أقسام اليوم. ') + 'اضغط للقراءة.',
        tag: 'tahseen-zah', data: { url: './#/z/' + (k + 1) }
      }));
    }
    const last = st.lastRead || 0, since = Date.now() - last;
    let body;
    if (!last) body = 'لم تُسجَّل قراءة محتسبة بعد. اضغط لبدء الرقية.';
    else if (since < 6 * 3600 * 1000) body = 'آخر قراءة محتسبة ' + ago(since) + ' — بارك الله فيك.';
    else body = 'آخر قراءة محتسبة ' + ago(since) + '. اضغط لبدء الرقية.';
    // a dot on the app icon while a reading is due (cleared when the app is opened)
    if (d.kind !== 'test' && (!last || since >= 6 * 3600 * 1000)) setBadge();
    return self.registration.showNotification(d.title || 'هل قرأت التحصين؟', Object.assign(opts, { body: d.body || body, tag: 'tahseen-remind', data: { url: d.url || './' } }));
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  try { if (self.navigator.clearAppBadge) self.navigator.clearAppBadge().catch(() => {}); } catch (err) { /* unsupported */ }
  const rel = (e.notification.data && e.notification.data.url) || './';
  const url = new URL(rel, self.registration.scope).href, hash = new URL(url).hash;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.registration.scope));
    if (!w) return self.clients.openWindow(url);
    if (hash) w.postMessage({ go: hash });          // the open app goes to the part named in the notification
    return w.focus();
  }));
});
// the browser renewed the subscription: subscribe again with the server's key and tell the server
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil(readState().then(async st => {
    if (!st.api) return;
    const key = (await (await fetch(st.api + '/key')).json()).publicKey;
    const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((key.length + 3) % 4)), c => c.charCodeAt(0));
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    await fetch(st.api + '/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), device: 'renewed' }) });
  }).catch(() => {}));
});
