// تحصين — خادم الإشعارات.
// Keeps the list of devices that turned reminders on. Once an hour it sends, by each device's own clock:
//  - الرقية «هل قرأت التحصين؟» at 05, 11, 17, 23
//  - الزهراوان (7 parts a day) at 08, 10, 12, 14, 16, 18, 20 — skipped for parts the device reports as read
// and, to the minute, for devices that gave a place:
//  - أذكار الصباح at sunrise and أذكار المساء at sunset
//  - the five prayers at their times (the place is kept rounded to about 1 km, only to work out these times)
// No login for anyone: a device registers itself with its push subscription. The VAPID keys are made
// here on first use and never leave Cloudflare.
import { DurableObject } from 'cloudflare:workers';
import { newVapidKeys, sendPush } from './webpush.js';
import { Coordinates, CalculationMethod, PrayerTimes } from './adhan.js';

const SUBJECT = 'https://belalpark.github.io/tahseen/';
const ALLOWED_ORIGINS = ['https://belalpark.github.io'];
// only real browser push services may be stored or called
const PUSH_HOSTS = [/\.push\.apple\.com$/, /(^|\.)fcm\.googleapis\.com$/, /(^|\.)google\.com$/, /(^|\.)googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const BATCH = 40;                 // pushes per invocation (stays under the free plan's 50 outgoing requests)
const RETRIES = 8;                // per batch: second attempts after a temporary failure of the push service
const MAX_DEVICES = 5000;         // guard against someone flooding /subscribe
const REMIND = JSON.stringify({ title: 'هل قرأت التحصين؟', kind: 'remind', url: './' });
const RUQ_HOURS = [5, 11, 17, 23], ZAH_HOURS = [8, 10, 12, 14, 16, 18, 20];
const zahPayload = slot => JSON.stringify({ title: 'الزهراوان', kind: 'zah', slot, url: './#/z' });
// what is due for one device at time t (ms): its local hour decides
function dueFor(rec, t) {
  const tz = Number.isFinite(rec.tz) ? rec.tz : 180;                 // minutes east of UTC; Riyadh for devices registered before this was stored
  const local = new Date(t + tz * 60000), h = local.getUTCHours(), day = local.toISOString().slice(0, 10);
  if (rec.ruq !== false && RUQ_HOURS.includes(h)) return REMIND;
  const k = ZAH_HOURS.indexOf(h);
  if (rec.zah === true && k >= 0 && !(rec.zahDay === day && rec.zahCount > k)) return zahPayload(k + 1);
  return null;
}
// ---- timed reminders (prayers, morning and evening adhkar) ----
const METHODS = ['MuslimWorldLeague', 'Egyptian', 'Karachi', 'UmmAlQura', 'Dubai', 'MoonsightingCommittee', 'NorthAmerica', 'Kuwait', 'Qatar', 'Singapore', 'Tehran', 'Turkey'];
const PRAYERS = { f: ['fajr', 'الفجر'], d: ['dhuhr', 'الظهر'], a: ['asr', 'العصر'], m: ['maghrib', 'المغرب'], i: ['isha', 'العشاء'] };
const AHEAD = 36 * 3600 * 1000, LATE = 10;      // events are planned 36 h ahead; one that is more than 10 minutes late is dropped, not sent
const pad = m => String(m).padStart(9, '0');
const hasPlace = rec => Number.isFinite(rec.lat) && Number.isFinite(rec.lon);
// every event of this device in (from, to] as [epoch minute, code]
function eventsFor(rec, from, to) {
  const out = [];
  if (!hasPlace(rec) || !(rec.pray || rec.adhk)) return out;
  const params = CalculationMethod[METHODS.includes(rec.method) ? rec.method : 'MuslimWorldLeague'](), co = new Coordinates(rec.lat, rec.lon);
  const tz = Number.isFinite(rec.tz) ? rec.tz : 180, base = new Date(from + tz * 60000);
  for (let o = -1; o <= 2; o++) {
    let t; try { t = new PrayerTimes(co, new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + o, 12)), params); } catch (e) { continue; }
    const add = (d, c) => { const ms = d && d.getTime(); if (Number.isFinite(ms) && ms > from && ms <= to) out.push([Math.floor(ms / 60000), c]); };
    if (rec.pray) { add(t.fajr, 'f'); add(t.dhuhr, 'd'); add(t.asr, 'a'); add(t.isha, 'i'); add(t.maghrib, rec.adhk ? 'mE' : 'm'); }
    if (rec.adhk) { add(t.sunrise, 'M'); if (!rec.pray) add(t.maghrib, 'E'); }
  }
  return out.sort((a, b) => a[0] - b[0]);
}
function timedPayload(code, rec, minute) {
  const tz = Number.isFinite(rec.tz) ? rec.tz : 180, l = new Date(minute * 60000 + tz * 60000), h = l.getUTCHours();
  const at = (h % 12 || 12) + ':' + String(l.getUTCMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'ص' : 'م');
  if (code === 'M') return { title: 'أذكار الصباح', body: 'أشرقت الشمس — حان وقت أذكار الصباح. اضغط للقراءة.', kind: 'adhk', url: './#/d/m' };
  if (code === 'E') return { title: 'أذكار المساء', body: 'غربت الشمس — حان وقت أذكار المساء. اضغط للقراءة.', kind: 'adhk', url: './#/d/e' };
  const p = PRAYERS[code[0]]; if (!p) return null;
  return { title: 'حان الآن وقت أذان ' + p[1], body: at + (code === 'mE' ? ' · ولا تنسَ أذكار المساء' : ' · حسب موقعك'), kind: 'pray', p: p[0], url: './#/adhan/' + p[0] };
}
const TEST = JSON.stringify({ title: 'هل قرأت التحصين؟', body: 'إشعار تجريبي من الخادم — الإشعارات تعمل على هذا الجهاز ✓', kind: 'test', url: './' });

async function idFor(endpoint) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
  return [...h.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function validSub(s) {
  try {
    if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 1024 || !s.keys) return false;
    const u = new URL(s.endpoint);
    if (u.protocol !== 'https:' || !PUSH_HOSTS.some(r => r.test(u.hostname))) return false;
    const p = s.keys.p256dh, a = s.keys.auth;
    return typeof p === 'string' && typeof a === 'string' && /^[A-Za-z0-9_-]{86,88}$/.test(p) && /^[A-Za-z0-9_-]{21,24}$/.test(a);
  } catch (e) { return false; }
}

export class Store extends DurableObject {
  async keys() {
    let k = await this.ctx.storage.get('vapid');
    if (!k) { k = await newVapidKeys(); await this.ctx.storage.put('vapid', k); }
    return k;
  }
  async publicKey() { return (await this.keys()).publicKey; }
  async add(sub, body) {
    const id = await idFor(sub.endpoint);
    const old = await this.ctx.storage.get('sub:' + id);
    if (!old && await this.count() >= MAX_DEVICES) return null;
    const rec = { sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, device: String(body.device || '').slice(0, 40), added: old ? old.added : Date.now(), seen: Date.now() };
    // devices that registered before topics existed keep what they had: الرقية only, Riyadh time
    const tz = Number(body.tz);
    rec.tz = Number.isFinite(tz) && Math.abs(tz) <= 14 * 60 ? Math.round(tz) : (old && Number.isFinite(old.tz) ? old.tz : 180);
    const tp = body.topics;
    rec.ruq = tp && typeof tp.ruq === 'boolean' ? tp.ruq : (old ? old.ruq !== false : true);
    rec.zah = tp && typeof tp.zah === 'boolean' ? tp.zah : (old ? old.zah === true : false);
    rec.adhk = tp && typeof tp.adhk === 'boolean' ? tp.adhk : (old ? old.adhk === true : false);
    rec.pray = tp && typeof tp.pray === 'boolean' ? tp.pray : (old ? old.pray === true : false);
    const lc = body.loc, la = lc ? Number(lc.lat) : NaN, lo = lc ? Number(lc.lon) : NaN;
    if (lc && Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 66 && Math.abs(lo) <= 180) { rec.lat = Math.round(la * 100) / 100; rec.lon = Math.round(lo * 100) / 100; }
    else if (old && hasPlace(old)) { rec.lat = old.lat; rec.lon = old.lon; }
    rec.method = METHODS.includes(body.method) ? body.method : (old && old.method) || 'MuslimWorldLeague';
    const z = body.zah;
    if (z && /^\d{4}-\d{2}-\d{2}$/.test(z.day) && Number.isInteger(z.count) && z.count >= 0 && z.count <= 7) { rec.zahDay = z.day; rec.zahCount = z.count; }
    else if (old && old.zahDay) { rec.zahDay = old.zahDay; rec.zahCount = old.zahCount; }
    if (old && old.evs && old.evs.length) await this.ctx.storage.delete(old.evs.slice(0, 120).map(m => 'ev:' + pad(m) + ':' + id));
    await this.plan(id, rec, Date.now(), true);
    await this.ctx.storage.put('sub:' + id, rec);
    return id;
  }
  // write this device's coming timed reminders into the index «ev:<minute>:<id>» (does not save rec itself)
  async plan(id, rec, now, fresh) {
    const from = fresh || !rec.evUntil || rec.evUntil < now ? now : rec.evUntil, to = now + AHEAD;
    const ev = eventsFor(rec, from, to), puts = {};
    ev.forEach(([m, c]) => { puts['ev:' + pad(m) + ':' + id] = c; });
    if (ev.length) await this.ctx.storage.put(puts);
    const nowMin = Math.floor(now / 60000);
    rec.evs = (fresh ? [] : (rec.evs || []).filter(m => m >= nowMin - LATE)).concat(ev.map(e => e[0]));
    rec.evUntil = to;
  }
  async remove(endpoint) {
    const id = await idFor(endpoint), old = await this.ctx.storage.get('sub:' + id);
    const keys = ['sub:' + id, 'test:' + id].concat(old && old.evs ? old.evs.slice(0, 120).map(m => 'ev:' + pad(m) + ':' + id) : []);
    await this.ctx.storage.delete(keys);
  }
  async count() { return (await this.ctx.storage.list({ prefix: 'sub:' })).size; }
  // what the last reminder round did — shown at / so the schedule can be checked without the dashboard
  async status() {
    const all = await this.ctx.storage.list({ prefix: 'sub:' }); let zah = 0;
    let adhk = 0, pray = 0;
    for (const rec of all.values()) { if (rec.zah === true) zah++; if (rec.adhk && hasPlace(rec)) adhk++; if (rec.pray && hasPlace(rec)) pray++; }
    return { devices: all.size, zahDevices: zah, adhkarDevices: adhk, prayerDevices: pray, planned: (await this.ctx.storage.list({ prefix: 'ev:', limit: 2000 })).size, lastTimed: (await this.ctx.storage.get('lastTimed')) || null, lastRound: (await this.ctx.storage.get('round')) || null, lastSent: (await this.ctx.storage.get('lastSent')) || null };
  }
  async test(endpoint) {
    const id = await idFor(endpoint);
    const rec = await this.ctx.storage.get('sub:' + id);
    if (!rec) return { ok: false, error: 'not-registered' };
    const last = (await this.ctx.storage.get('test:' + id)) || 0;
    if (Date.now() - last < 3000) return { ok: false, error: 'too-soon' };
    await this.ctx.storage.put('test:' + id, Date.now());
    const keys = await this.keys(), go = () => sendPush(rec.sub, TEST, keys, SUBJECT, { ttl: 600, urgency: 'high' }).catch(e => ({ status: 0, text: String(e) }));
    let r = await go();
    if (r.status === 0 || r.status === 429 || r.status >= 500) r = await go();   // one more try after a temporary failure
    // Google's push service can answer 410 for the first seconds of a brand-new subscription and then accept it,
    // so a test never removes a device; the app waits and tries again.
    if (r.status === 404 || r.status === 410) return { ok: false, status: r.status, error: 'not-ready' };
    return { ok: r.status >= 200 && r.status < 300, status: r.status };
  }
  // A reminder round goes through the devices in batches, one alarm per batch.
  async startRound() {
    await this.ctx.storage.put('round', { started: new Date().toISOString(), t: Date.now(), finished: null, sent: 0, removed: 0, suspect: 0, failed: 0 });
    await this.ctx.storage.put('cursor', '');
  }
  // called by the cron every minute
  async tick(t) {
    const m = Math.floor(t / 60000);
    if (m % 60 === 0) await this.startRound();
    await this.ctx.storage.put('tickTo', m);
    await this.ctx.storage.setAlarm(Date.now());
  }
  // One alarm does all the sending, at most BATCH pushes per run: reminders that are due to the minute first, then the hourly round.
  async alarm() {
    let budget = BATCH, more = false;
    const to = await this.ctx.storage.get('tickTo');
    if (to !== undefined) {
      const keys = await this.keys();
      // anything too old to be useful (the service was down, or the phone asked late) is cleared, never sent late
      const stale = await this.ctx.storage.list({ start: 'ev:', end: 'ev:' + pad(to - LATE), limit: 128 });
      if (stale.size) await this.ctx.storage.delete([...stale.keys()]);
      const due = await this.ctx.storage.list({ start: 'ev:' + pad(to - LATE), end: 'ev:' + pad(to + 1), limit: budget + 1 });
      let n = 0, sent = 0;
      for (const [k, code] of due) {
        if (n >= budget) { more = true; break; }
        n++;
        const minute = +k.slice(3, 12), sk = 'sub:' + k.slice(13), rec = await this.ctx.storage.get(sk);
        await this.ctx.storage.delete(k);
        const on = rec && (code === 'M' || code === 'E' ? rec.adhk : rec.pray);
        const payload = on ? timedPayload(code === 'mE' && !rec.adhk ? 'm' : code, rec, minute) : null;
        if (!payload) continue;
        let r; try { r = await sendPush(rec.sub, JSON.stringify(payload), keys, SUBJECT, payload.kind === 'pray' ? { ttl: 900, urgency: 'high' } : { ttl: 2 * 3600 }); } catch (e) { r = { status: 0 }; }
        if (r.status >= 200 && r.status < 300) sent++;
        else if (r.status === 404 || r.status === 410) {      // same two-strike rule as the hourly round, on the record as it is now
          const cur = await this.ctx.storage.get(sk);
          if (cur && cur.seen === rec.seen) {
            if (cur.gone) await this.ctx.storage.delete([sk, 'test:' + sk.slice(4)].concat((cur.evs || []).slice(0, 120).map(m => 'ev:' + pad(m) + ':' + sk.slice(4))));
            else { cur.gone = 1; await this.ctx.storage.put(sk, cur); }
          }
        }
      }
      budget -= n;
      if (sent) await this.ctx.storage.put('lastTimed', { at: new Date().toISOString(), minute: to, sent });
    }
    if (budget > 0 && await this.roundBatch(budget)) more = true;
    else if (budget <= 0 && (await this.ctx.storage.get('cursor')) !== undefined) more = true;
    if (more) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }
  // one batch of the hourly round; true when there is more to do
  async roundBatch(limit) {
    const cursor = await this.ctx.storage.get('cursor');
    if (cursor === undefined) return false;
    const opts = { prefix: 'sub:', limit };
    if (cursor) opts.startAfter = cursor;
    const page = await this.ctx.storage.list(opts);
    const keys = await this.keys();
    let sent = 0, gone = 0, suspect = 0, failed = 0, last = '', retries = RETRIES;
    const round0 = (await this.ctx.storage.get('round')) || {}, now = round0.t || Date.now();
    const once = async (rec, payload) => { try { return await sendPush(rec.sub, payload, keys, SUBJECT, { ttl: 2 * 3600 }); } catch (e) { return { status: 0, text: String(e) }; } };
    const temporary = r => r.status === 0 || r.status === 429 || r.status >= 500;
    for (const [k, rec] of page) {
      last = k;
      // keep each device's timed reminders planned a day and a half ahead
      if ((rec.pray || rec.adhk) && hasPlace(rec) && !(rec.evUntil - Date.now() > 24 * 3600 * 1000)) {
        const cur0 = await this.ctx.storage.get(k);
        if (cur0 && cur0.seen === rec.seen) { await this.plan(k.slice(4), cur0, Date.now(), false); await this.ctx.storage.put(k, cur0); }
      }
      const payload = dueFor(rec, now);
      if (!payload) continue;                       // nothing for this device at this hour
      let r = await once(rec, payload);
      if (temporary(r) && retries > 0) { retries--; r = await once(rec, payload); }
      // While the push was on its way the device may have unsubscribed or changed its choices. Always work on the
      // record as it is now: never write the copy read before the send back over it.
      const cur = await this.ctx.storage.get(k);
      const same = cur && cur.seen === rec.seen;       // not registered again since this batch was read
      if (r.status === 404 || r.status === 410) {
        // removed only when two rounds in a row say the subscription is gone (a single 410 can be a false alarm)
        if (!same) { /* gone already, or just registered again: leave it alone */ }
        else if (cur.gone) { await this.ctx.storage.delete(k); await this.ctx.storage.delete('test:' + k.slice(4)); gone++; }
        else { cur.gone = 1; await this.ctx.storage.put(k, cur); suspect++; }
      } else if (r.status >= 200 && r.status < 300) {
        sent++;
        if (cur && cur.gone) { delete cur.gone; await this.ctx.storage.put(k, cur); }
      } else { failed++; console.log('push failed', rec.device, r.status, r.text); }
    }
    console.log(`round batch: sent ${sent}, removed ${gone}, suspect ${suspect}, failed ${failed}`);
    const more = page.size === limit;
    const round = (await this.ctx.storage.get('round')) || { started: null, sent: 0, removed: 0, failed: 0 };
    round.sent += sent; round.removed += gone; round.suspect = (round.suspect || 0) + suspect; round.failed += failed;
    if (!more) round.finished = new Date().toISOString();
    await this.ctx.storage.put('round', round);
    if (!more && round.sent + round.removed + round.suspect + round.failed > 0) await this.ctx.storage.put('lastSent', round);
    if (more) await this.ctx.storage.put('cursor', last); else await this.ctx.storage.delete('cursor');
    return more;
  }
}

const store = env => env.STORE.get(env.STORE.idFromName('main'));
function cors(req) {
  const o = req.headers.get('Origin');
  return ALLOWED_ORIGINS.includes(o) ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : {};
}
const json = (req, data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req) } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    const s = store(env);
    if (req.method === 'GET' && url.pathname === '/key') return json(req, { publicKey: await s.publicKey() });
    if (req.method === 'GET' && url.pathname === '/') return json(req, { service: 'tahseen-push', ...(await s.status()) });
    if (req.method === 'POST' && ['/subscribe', '/unsubscribe', '/test'].includes(url.pathname)) {
      if (!cors(req)['Access-Control-Allow-Origin']) return json(req, { ok: false, error: 'origin' }, 403);
      const text = await req.text();
      if (text.length > 4096) return json(req, { ok: false, error: 'too-large' }, 413);
      let body; try { body = JSON.parse(text); } catch (e) { return json(req, { ok: false, error: 'bad-json' }, 400); }
      const sub = body && body.subscription;
      if (!validSub(sub)) return json(req, { ok: false, error: 'bad-subscription' }, 400);
      if (url.pathname === '/subscribe') { const id = await s.add(sub, body); return id ? json(req, { ok: true, id }) : json(req, { ok: false, error: 'full' }, 503); }
      if (url.pathname === '/unsubscribe') { await s.remove(sub.endpoint); return json(req, { ok: true }); }
      const r = await s.test(sub.endpoint);
      return json(req, r, r.ok ? 200 : r.error === 'not-registered' ? 404 : r.error === 'too-soon' ? 429 : r.error === 'not-ready' ? 409 : 502);
    }
    return json(req, { ok: false, error: 'not-found' }, 404);
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(store(env).tick(event.scheduledTime || Date.now())); }
};
