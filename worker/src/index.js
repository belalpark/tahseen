// تحصين — خادم الإشعارات.
// Keeps the list of devices that turned reminders on. Once an hour it sends, by each device's own clock:
//  - الرقية «هل قرأت التحصين؟» at 05, 11, 17, 23
//  - الزهراوان (7 parts a day) at 08, 10, 12, 14, 16, 18, 20 — skipped for parts the device reports as read
// No login for anyone: a device registers itself with its push subscription. The VAPID keys are made
// here on first use and never leave Cloudflare.
import { DurableObject } from 'cloudflare:workers';
import { newVapidKeys, sendPush } from './webpush.js';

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
    const z = body.zah;
    if (z && /^\d{4}-\d{2}-\d{2}$/.test(z.day) && Number.isInteger(z.count) && z.count >= 0 && z.count <= 7) { rec.zahDay = z.day; rec.zahCount = z.count; }
    else if (old && old.zahDay) { rec.zahDay = old.zahDay; rec.zahCount = old.zahCount; }
    await this.ctx.storage.put('sub:' + id, rec);
    return id;
  }
  async remove(endpoint) { const id = await idFor(endpoint); await this.ctx.storage.delete(['sub:' + id, 'test:' + id]); }
  async count() { return (await this.ctx.storage.list({ prefix: 'sub:' })).size; }
  // what the last reminder round did — shown at / so the schedule can be checked without the dashboard
  async status() {
    const all = await this.ctx.storage.list({ prefix: 'sub:' }); let zah = 0;
    for (const rec of all.values()) if (rec.zah === true) zah++;
    return { devices: all.size, zahDevices: zah, lastRound: (await this.ctx.storage.get('round')) || null, lastSent: (await this.ctx.storage.get('lastSent')) || null };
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
    await this.ctx.storage.put('cursor', ''); await this.ctx.storage.setAlarm(Date.now());
  }
  async alarm() {
    const cursor = await this.ctx.storage.get('cursor');
    if (cursor === undefined) return;
    const opts = { prefix: 'sub:', limit: BATCH };
    if (cursor) opts.startAfter = cursor;
    const page = await this.ctx.storage.list(opts);
    const keys = await this.keys();
    let sent = 0, gone = 0, suspect = 0, failed = 0, last = '', retries = RETRIES;
    const round0 = (await this.ctx.storage.get('round')) || {}, now = round0.t || Date.now();
    const once = async (rec, payload) => { try { return await sendPush(rec.sub, payload, keys, SUBJECT, { ttl: 2 * 3600 }); } catch (e) { return { status: 0, text: String(e) }; } };
    const temporary = r => r.status === 0 || r.status === 429 || r.status >= 500;
    for (const [k, rec] of page) {
      last = k;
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
    const more = page.size === BATCH;
    const round = (await this.ctx.storage.get('round')) || { started: null, sent: 0, removed: 0, failed: 0 };
    round.sent += sent; round.removed += gone; round.suspect = (round.suspect || 0) + suspect; round.failed += failed;
    if (!more) round.finished = new Date().toISOString();
    await this.ctx.storage.put('round', round);
    if (!more && round.sent + round.removed + round.suspect + round.failed > 0) await this.ctx.storage.put('lastSent', round);
    if (more) { await this.ctx.storage.put('cursor', last); await this.ctx.storage.setAlarm(Date.now() + 1000); }
    else await this.ctx.storage.delete('cursor');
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
  async scheduled(event, env, ctx) { ctx.waitUntil(store(env).startRound()); }
};
