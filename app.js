/* تحصين — الرقية الشرعية */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const app = $('#app');

  const RECITERS = [
    { id: 'MaherAlMuaiqly128kbps', name: 'ماهر المعيقلي' },
    { id: 'Alafasy_128kbps', name: 'مشاري العفاسي' },
    { id: 'Abdurrahmaan_As-Sudais_192kbps', name: 'عبدالرحمن السديس' },
    { id: 'Saood_ash-Shuraym_128kbps', name: 'سعود الشريم' },
    { id: 'Ghamadi_40kbps', name: 'سعد الغامدي' },
    { id: 'Yasser_Ad-Dussary_128kbps', name: 'ياسر الدوسري' },
    { id: 'Husary_128kbps', name: 'محمود خليل الحصري' },
    { id: 'Minshawy_Murattal_128kbps', name: 'محمد صديق المنشاوي' }
  ];
  const VERSION = '1.8';
  const SITE = 'https://belalpark.github.io/tahseen/';
  const AUDIO_BASE = 'https://everyayah.com/data/';
  const MIN_SESSION_MS = 4 * 60 * 1000;      // a reading shorter than this is not counted
  const REMIND_MS = 6 * 60 * 60 * 1000;      // remind when this long has passed since the last counted reading
  const pad2 = n => String(n).padStart(2, '0');
  const pad3 = n => String(n).padStart(3, '0');
  const arDigits = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const plural = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : (n >= 3 && n <= 10) ? n + ' ' + few : n + ' ' + many;
  const ayahWord = n => plural(n, 'آية واحدة', 'آيتان', 'آيات', 'آية');
  const fmtDur = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + pad2(m) : pad2(m)) + ':' + pad2(s % 60); };
  const ago = ms => {
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'الآن';
    if (m < 60) return 'منذ ' + plural(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    const h = Math.floor(m / 60);
    if (h < 24) return 'منذ ' + plural(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    const d = Math.floor(h / 24);
    return 'منذ ' + plural(d, 'يوم', 'يومين', 'أيام', 'يوماً');
  };

  /* ---------- state (localStorage) ---------- */
  const KEY = 'tahseen.v2', OLD_KEY = 'tahseen.v1';
  const DEF = { fs: 1, theme: 'dark', mode: 'read', reciter: RECITERS[0].id, repeat: 1, auto: true, wake: true, nRuq: true, nZah: false, nAdhk: false, nPray: false };
  // ways of working out the prayer times (the same names the server knows)
  const METHODS = { UmmAlQura: 'أم القرى (السعودية)', MuslimWorldLeague: 'رابطة العالم الإسلامي', Egyptian: 'الهيئة المصرية العامة للمساحة', Karachi: 'جامعة العلوم الإسلامية بكراتشي', Dubai: 'دبي والخليج', Kuwait: 'الكويت', Qatar: 'قطر', Turkey: 'تركيا (ديانت)', Tehran: 'طهران', Singapore: 'سنغافورة وماليزيا وإندونيسيا', NorthAmerica: 'أمريكا الشمالية (ISNA)', MoonsightingCommittee: 'لجنة رؤية الهلال' };
  const fresh = () => ({ prefs: Object.assign({}, DEF), session: null, history: {}, lastRead: 0, total: 0, installSeen: 0, lastResult: null });
  // Saved state can be old, half-written or damaged: keep what is valid and drop the rest, so the app always opens.
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const num = (v, d) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : d);
  const validMark = (m, max) => (isObj(m) && isInt(m.page, 0, max) && isInt(m.q, 0, 1e5) ? { page: m.page, q: m.q, label: typeof m.label === 'string' ? m.label : '' } : null);
  function sanitize(j) {
    const o = Object.assign(fresh(), isObj(j) ? j : {});
    const p = o.prefs = Object.assign({}, DEF, isObj(o.prefs) ? o.prefs : {});
    p.fs = typeof p.fs === 'number' && isFinite(p.fs) ? Math.min(1.8, Math.max(0.7, p.fs)) : 1;
    if (p.theme !== 'light' && p.theme !== 'dark') p.theme = DEF.theme;
    if (p.mode !== 'read' && p.mode !== 'listen') p.mode = 'read';
    if (![1, 3, 7].includes(p.repeat)) p.repeat = 1;
    if (!RECITERS.some(r => r.id === p.reciter)) p.reciter = RECITERS[0].id;
    ['auto', 'wake', 'nRuq', 'nZah', 'nAdhk', 'nPray'].forEach(k => { if (typeof p[k] !== 'boolean') p[k] = DEF[k]; });
    const s = o.session;
    if (!isObj(s) || !isInt(s.page, 0, 50)) o.session = null;
    else {
      s.started = num(s.started, Date.now()); s.activeMs = num(s.activeMs, 0);
      if (!isObj(s.scroll)) s.scroll = {}; if (!isObj(s.ayah)) s.ayah = {};
      s.done = Array.isArray(s.done) ? [...new Set(s.done.filter(x => typeof x === 'string'))] : [];
      if (s.order !== undefined && !(Array.isArray(s.order) && s.order.every(x => typeof x === 'string'))) delete s.order;
      s.mark = validMark(s.mark, 50);
    }
    const h = {}; let total = 0;
    if (isObj(o.history)) Object.keys(o.history).forEach(k => {
      const v = o.history[k];
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && isObj(v) && isInt(v.count, 1, 1e6)) { h[k] = { count: v.count, ms: num(v.ms, 0) }; total += v.count; }
    });
    o.history = h; o.total = total;                      // the total is always the sum of the daily counts
    o.lastRead = num(o.lastRead, 0); o.installSeen = num(o.installSeen, 0);
    if (!isObj(o.lastResult)) o.lastResult = null;
    if (!(isObj(o.push) && typeof o.push.ok === 'string')) delete o.push;
    const z = o.zah;
    if (!isObj(z) || typeof z.day !== 'string') delete o.zah;
    else {
      z.done = Array.isArray(z.done) ? [...new Set(z.done.filter(x => isInt(x, 0, 6)))].sort((a, b) => a - b) : [];
      if (!isInt(z.page, 0, 6)) z.page = 0;
      if (!isObj(z.scroll)) z.scroll = {}; if (!isObj(z.ayah)) z.ayah = {};
      z.mark = validMark(z.mark, 6);
      const d = {}; if (isObj(z.days)) Object.keys(z.days).forEach(k => { if (isInt(z.days[k], 1, 7)) d[k] = z.days[k]; });
      z.days = d;
    }
    if (!(Array.isArray(o.zparts) && o.zparts.every(x => typeof x === 'string'))) delete o.zparts;
    if (!isInt(o.zlast, 0, 6)) delete o.zlast;
    if (o.last !== 'ruq' && o.last !== 'zah') delete o.last;
    const L = o.loc;
    if (isObj(L) && typeof L.lat === 'number' && isFinite(L.lat) && Math.abs(L.lat) <= 66 && typeof L.lon === 'number' && isFinite(L.lon) && Math.abs(L.lon) <= 180) o.loc = { lat: L.lat, lon: L.lon, name: typeof L.name === 'string' ? L.name.slice(0, 40) : '' };
    else delete o.loc;
    if (!Object.prototype.hasOwnProperty.call(METHODS, o.method)) delete o.method;
    const ad = o.adhk;
    if (!isObj(ad) || typeof ad.day !== 'string') delete o.adhk;
    else ['m', 'e'].forEach(k => { const c = {}; if (isObj(ad[k])) Object.keys(ad[k]).forEach(i => { if (isInt(+i, 0, 99) && isInt(ad[k][i], 1, 1000)) c[i] = ad[k][i]; }); ad[k] = c; });
    return o;
  }
  let S = fresh();
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (j) S = sanitize(j);
    else {
      const o = JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
      if (o && o.prefs) S = sanitize({ prefs: o.prefs });
      localStorage.removeItem(OLD_KEY);
    }
  } catch (e) { /* storage unavailable or unreadable: start clean */ }
  const hadOldSetup = !!S.pushSetup; delete S.pushSetup;   // key pair of the old setup page: no longer used anywhere
  let saveT;
  const writeNow = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };
  const save = now => { clearTimeout(saveT); if (now) writeNow(); else saveT = setTimeout(writeNow, 400); };
  if (hadOldSetup) writeNow();

  let DATA = null;             // data/ruqyah.json — الرقية
  let ZDATA = null;            // data/zahrawayn.json — الزهراوان (البقرة وآل عمران) in 7 daily parts, loaded when first needed
  let book = 'ruq';            // which text the reader is showing: 'ruq' or 'zah'
  let goMark = false;          // the next page render should scroll to the stop mark
  const pagesOf = () => (book === 'zah' ? ZDATA : DATA).pages;
  const base = () => (book === 'zah' ? '#/z/' : '#/p/');
  // الزهراوان: one part every two hours from 8:00, so the seventh ends before 22:00
  const ZAH_HOURS = [8, 10, 12, 14, 16, 18, 20];
  const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع'];
  const hourLabel = h => (h % 12 || 12) + ':00 ' + (h < 12 ? 'ص' : 'م');
  // today's progress in الزهراوان; a new day starts again from the first part
  function zahState() {
    const d = dayKey();
    if (!S.zah) S.zah = { day: d, done: [], page: 0, scroll: {}, ayah: {}, mark: null, days: {} };
    if (S.zah.day !== d) Object.assign(S.zah, { day: d, done: [], page: 0, scroll: {}, ayah: {}, mark: null });
    return S.zah;
  }
  const zahNext = () => { const z = zahState(); for (let k = 0; k < 7; k++) if (!z.done.includes(k)) return k; return -1; };
  // the reading state of the open text: { page, scroll, ayah, mark }
  const rstate = () => (book === 'zah' ? zahState() : S.session);
  function loadZ() {
    if (ZDATA) return Promise.resolve(ZDATA);
    return fetch('data/zahrawayn.json').then(r => r.json()).then(d => { ZDATA = d; S.zparts = d.pages.map(p => p.sub); save(); syncSWState(); return d; });
  }
  let pageIdx = -1, enterDir = '', turning = false;

  /* ---------- أذكار الصباح والمساء + مواقيت الصلاة ---------- */
  let ADATA = null;            // data/adhkar.json — من «حصن المسلم»
  function loadA() { return ADATA ? Promise.resolve(ADATA) : fetch('data/adhkar.json').then(r => r.json()).then(d => { ADATA = d; return d; }); }
  function adhkState() { const d = dayKey(); if (!S.adhk || S.adhk.day !== d) S.adhk = { day: d, m: {}, e: {} }; return S.adhk; }
  const escH = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // the method usual in the phone's own country, guessed from its time zone; it can be changed in the place sheet
  const TZ_METHOD = [[/^Asia\/(Riyadh|Aden)$/, 'UmmAlQura'], [/^Asia\/Kuwait$/, 'Kuwait'], [/^Asia\/Qatar$/, 'Qatar'], [/^Asia\/(Dubai|Muscat|Bahrain)$/, 'Dubai'],
    [/^(Africa\/(Cairo|Khartoum|Tripoli|Juba)|Asia\/(Damascus|Beirut|Amman|Baghdad|Gaza|Hebron|Jerusalem))$/, 'Egyptian'], [/^Asia\/(Karachi|Kolkata|Calcutta|Dhaka|Kabul|Colombo|Kathmandu)$/, 'Karachi'],
    [/^(Europe|Asia)\/Istanbul$/, 'Turkey'], [/^Asia\/Tehran$/, 'Tehran'], [/^Asia\/(Singapore|Kuala_Lumpur|Kuching|Brunei|Jakarta|Pontianak|Makassar|Jayapura)$/, 'Singapore'], [/^America\//, 'NorthAmerica']];
  const autoMethod = () => { let z = ''; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* unknown */ } const m = TZ_METHOD.find(x => x[0].test(z)); return m ? m[1] : 'MuslimWorldLeague'; };
  const methodKey = () => S.method || autoMethod();
  const PNAMES = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };
  const clock = d => { const h = d.getHours(); return (h % 12 || 12) + ':' + pad2(d.getMinutes()) + ' ' + (h < 12 ? 'ص' : 'م'); };
  // today's times at the saved place, or null when there is no place yet
  function ptimes(d) {
    const A = window.adhan; if (!A || !S.loc) return null;
    try {
      const t = new A.PrayerTimes(new A.Coordinates(S.loc.lat, S.loc.lon), d || new Date(), A.CalculationMethod[methodKey()]()), o = {};
      Object.keys(PNAMES).forEach(k => { o[k] = t[k]; });
      return Object.values(o).every(x => x instanceof Date && !isNaN(x)) ? o : null;
    } catch (e) { return null; }
  }
  const CITIES = [
    ['السعودية', [['الرياض', 24.71, 46.68], ['مكة المكرمة', 21.42, 39.83], ['المدينة المنورة', 24.47, 39.61], ['جدة', 21.54, 39.17], ['الدمام', 26.43, 50.10], ['الطائف', 21.27, 40.42], ['بريدة', 26.33, 43.97], ['تبوك', 28.38, 36.57], ['أبها', 18.22, 42.51], ['حائل', 27.52, 41.69], ['جازان', 16.89, 42.55], ['نجران', 17.49, 44.13], ['الأحساء', 25.38, 49.59]]],
    ['اليمن', [['صنعاء', 15.35, 44.21], ['عدن', 12.79, 45.02], ['تعز', 13.58, 44.02], ['الحديدة', 14.80, 42.95], ['المكلا', 14.54, 49.12], ['إب', 13.97, 44.18], ['ذمار', 14.54, 44.40], ['مأرب', 15.46, 45.33]]],
    ['الخليج', [['الكويت', 29.38, 47.99], ['الدوحة', 25.29, 51.53], ['المنامة', 26.23, 50.59], ['أبوظبي', 24.45, 54.38], ['دبي', 25.20, 55.27], ['الشارقة', 25.35, 55.39], ['مسقط', 23.59, 58.41]]],
    ['الشام والعراق', [['عمّان', 31.95, 35.93], ['القدس', 31.78, 35.23], ['غزة', 31.50, 34.47], ['دمشق', 33.51, 36.29], ['حلب', 36.20, 37.16], ['بيروت', 33.89, 35.50], ['بغداد', 33.31, 44.37], ['البصرة', 30.51, 47.81], ['الموصل', 36.34, 43.13]]],
    ['مصر والسودان وشمال أفريقيا', [['القاهرة', 30.04, 31.24], ['الإسكندرية', 31.20, 29.92], ['الخرطوم', 15.50, 32.56], ['طرابلس', 32.89, 13.19], ['تونس', 36.81, 10.18], ['الجزائر', 36.75, 3.06], ['الرباط', 34.02, -6.84], ['الدار البيضاء', 33.57, -7.59], ['نواكشوط', 18.08, -15.98]]],
    ['مدن أخرى', [['إسطنبول', 41.01, 28.98], ['كوالالمبور', 3.14, 101.69], ['جاكرتا', -6.21, 106.85], ['كراتشي', 24.86, 67.01], ['لندن', 51.51, -0.13], ['برلين', 52.52, 13.40], ['باريس', 48.86, 2.35], ['نيويورك', 40.71, -74.01]]]
  ];
  function nearestCity(la, lo) {
    let best = '', bd = 0.45;                            // about 50 km
    CITIES.forEach(g => g[1].forEach(c => { const d = Math.hypot(c[1] - la, (c[2] - lo) * Math.cos(la * Math.PI / 180)); if (d < bd) { bd = d; best = c[0]; } }));
    return best;
  }
  function setLoc(la, lo, name) {
    S.loc = { lat: Math.round(la * 100) / 100, lon: Math.round(lo * 100) / 100, name };
    save(true); reportProgress(); toast('الموقع: ' + name);
    if (onHome()) renderHome();
  }
  function openLocSheet() {
    closeSheet();
    const opts = CITIES.map(g => `<optgroup label="${g[0]}">${g[1].map(c => `<option value="${c[1]},${c[2]},${c[0]}"${S.loc && S.loc.name === c[0] ? ' selected' : ''}>${c[0]}</option>`).join('')}</optgroup>`).join('');
    openModal(`<div class="sheet-grip"></div><h2>موقعك لحساب المواقيت</h2>
      <p class="note">يُستعمل لحساب أوقات الصلاة والشروق والغروب فقط، ويُحفظ بدقة تقريبية (نحو كيلومتر).${S.loc ? ' الحالي: <b>' + escH(S.loc.name) + '</b>.' : ''}</p>
      <button class="btn gold block" id="lGeo">تحديد موقعي تلقائياً</button>
      <div class="set-row"><label for="lCity">أو اختر مدينتك</label><select id="lCity"><option value="">— اختر —</option>${opts}</select></div>
      <div class="set-row"><label for="lMethod">طريقة الحساب</label><select id="lMethod"><option value="">تلقائي: ${METHODS[autoMethod()]}</option>${Object.keys(METHODS).map(k => `<option value="${k}"${S.method === k ? ' selected' : ''}>${METHODS[k]}</option>`).join('')}</select></div>
      <button class="btn ghost block" data-close style="margin-top:10px">تم</button>`);
    $('#lGeo').addEventListener('click', () => {
      if (!navigator.geolocation) return toast('هذا المتصفح لا يحدّد الموقع — اختر مدينتك من القائمة');
      toast('جارٍ تحديد الموقع…');
      navigator.geolocation.getCurrentPosition(p => {
        const la = p.coords.latitude, lo = p.coords.longitude;
        if (!(Math.abs(la) <= 66)) return toast('تعذّر حساب المواقيت لهذا الموقع — اختر أقرب مدينة');
        closeModal(); setLoc(la, lo, nearestCity(la, lo) || 'موقعي الحالي');
      }, () => toast('تعذّر تحديد الموقع — اختر مدينتك من القائمة'), { timeout: 15000, maximumAge: 3600000 });
    });
    $('#lCity').addEventListener('change', e => { const v = e.target.value.split(','); if (v.length === 3) { closeModal(); setLoc(+v[0], +v[1], v[2]); } });
    $('#lMethod').addEventListener('change', e => { if (e.target.value) S.method = e.target.value; else delete S.method; save(true); reportProgress(); if (onHome()) renderHome(); });
  }
  function ptimesHTML() {
    const t = ptimes(); if (!t) return '';
    const now = Date.now(), keys = Object.keys(PNAMES), nx = keys.find(k => k !== 'sunrise' && t[k].getTime() > now);
    return `<div class="ptimes">${keys.map(k => `<div class="${k === nx ? 'nx' : ''}${k === 'sunrise' ? ' sr' : ''}"><small>${PNAMES[k]}</small><b>${clock(t[k]).replace(/ [صم]$/, '')}</b></div>`).join('')}</div>`;
  }
  function adhkCardHTML() {
    const st = adhkState(), eve = new Date().getHours() >= 12;
    const n = w => Object.keys(st[w]).length;
    return `<section class="box">
        <div class="sess-top"><div><h3>أذكار الصباح والمساء</h3><p class="sub">من «حصن المسلم»${n('m') || n('e') ? ' · بدأتها اليوم' : ''}</p></div></div>
        <div class="row2" style="grid-template-columns:1fr 1fr"><a class="btn ${eve ? 'ghost' : 'gold'}" href="#/d/m">أذكار الصباح</a><a class="btn ${eve ? 'gold' : 'ghost'}" href="#/d/e">أذكار المساء</a></div>
        ${S.loc ? ptimesHTML() + `<p class="sub" style="margin-top:8px">مواقيت ${escH(S.loc.name)} · ${METHODS[methodKey()]} · <a href="#" id="locBtn" class="lnk">تغيير</a></p>`
          : '<p class="sub" style="margin-top:10px">حدّد مدينتك لعرض مواقيت الصلاة، وللتذكير بالأذكار عند الشروق والغروب.</p><button class="btn ghost block" id="locBtn" style="margin-top:8px">تحديد الموقع</button>'}
      </section>`;
  }
  function renderAdhkar(w) {
    pageIdx = -1; releaseWake();
    if (!audio.paused) audio.pause();
    const st = adhkState()[w], list = ADATA.items.map((it, i) => [it, i]).filter(x => x[0].w === 0 || x[0].w === (w === 'm' ? 1 : 2));
    const times = n => (n === 1 ? 'مرة واحدة' : n === 2 ? 'مرتان' : n <= 10 ? n + ' مرات' : n + ' مرة');
    const prog = () => { const d = list.filter(x => (st[x[1]] || 0) >= x[0].n).length; return d >= list.length ? 'أتممتها — تقبّل الله منك' : 'أتممت ' + d + ' من ' + list.length; };
    app.innerHTML = `<div class="reader adhkar">
      <header class="topbar"><div class="row"><a class="icon-btn" href="#/" aria-label="الرئيسية">${I.home}</a>
        <div class="ttl"><b>${w === 'm' ? 'أذكار الصباح' : 'أذكار المساء'}</b><small id="dProg">${prog()}</small></div>
        <button class="icon-btn" id="gear" aria-label="الإعدادات">${I.gear}</button></div></header>
      ${list.map(([it, i]) => { const c = Math.min(st[i] || 0, it.n); return `<section class="box dh${c >= it.n ? ' ok' : ''}">
        ${it.q ? `<h3 class="dq">${it.q.title}</h3>${it.pre ? `<p class="dpre">${it.pre}</p>` : ''}${it.q.basmala ? `<p class="basmala">${DATA.basmala}</p>` : ''}<p class="mushaf">${it.q.ayahs.map(a => `${a[1]}&nbsp;<span class="an">۝${arDigits(a[0])}</span>`).join(' ')}</p>` : `<p class="dhikr">${escH(it.t)}</p>`}
        <button class="cnt" data-i="${i}" data-n="${it.n}" aria-label="عدّ"><b>${c}</b><span> / ${it.n} · ${times(it.n)}</span></button>
        ${it.f || it.r ? `<details class="dsrc"><summary>الفضل والمصدر</summary>${it.f ? `<p>${escH(it.f)}</p>` : ''}${it.r ? `<p class="r">${escH(it.r)}</p>` : ''}</details>` : ''}
      </section>`; }).join('')}
      <p class="note">${escH(ADATA.source)}</p>
      <div class="row2" style="grid-template-columns:1fr 1fr"><a class="btn ghost" href="#/d/${w === 'm' ? 'e' : 'm'}">${w === 'm' ? 'أذكار المساء' : 'أذكار الصباح'}</a><a class="btn gold" href="#/">الرئيسية</a></div>
    </div>`;
    $('#gear').addEventListener('click', openSheet);
    app.querySelectorAll('.cnt').forEach(b => b.addEventListener('click', () => {
      const i = b.dataset.i, n = +b.dataset.n, cur = adhkState()[w];
      if ((cur[i] || 0) >= n) return;
      cur[i] = (cur[i] || 0) + 1; st[i] = cur[i]; save();
      b.querySelector('b').textContent = cur[i];
      if (navigator.vibrate) { try { navigator.vibrate(cur[i] >= n ? 30 : 8); } catch (e) { /* ignore */ } }
      if (cur[i] >= n) { b.closest('.dh').classList.add('ok'); $('#dProg').textContent = prog(); }
    }));
  }
  // «حان وقت الأذان»: opened from a prayer notification; the takbir plays here because a notification itself cannot carry a sound
  const takbir = new Audio(); takbir.preload = 'none';
  function renderAdhan(p) {
    pageIdx = -1; releaseWake();
    const t = ptimes(), name = PNAMES[p] && p !== 'sunrise' ? PNAMES[p] : '';
    app.innerHTML = `<header class="apphead"><img src="icons/logo-mark.png" alt="" width="46" height="46"><h1 class="goldtxt">تحصين</h1><a class="icon-btn" href="#/" aria-label="الرئيسية">${I.home}</a></header>
      <section class="box" style="text-align:center"><p class="sub">الله أكبر · الله أكبر</p><h2 class="goldtxt" style="font:700 34px/1.5 'Ruqaa';margin:6px 0">حان وقت ${name ? 'صلاة ' + name : 'الصلاة'}</h2>
        <p class="sub">${t && name ? clock(t[p]) + ' · ' + escH(S.loc.name) : ''}</p>
        <button class="btn gold block" id="takBtn" hidden style="margin-top:12px">تشغيل التكبير</button></section>
      ${S.loc ? '<section class="box">' + ptimesHTML() + '</section>' : ''}
      <a class="btn ghost block" href="#/">الرئيسية</a>`;
    const b = $('#takBtn'), play = () => { takbir.src = 'audio/takbir.mp3'; takbir.currentTime = 0; return takbir.play(); };
    fetch('audio/takbir.mp3', { method: 'HEAD' }).then(r => {
      if (!r.ok || !$('#takBtn')) return;
      b.hidden = false; b.addEventListener('click', () => play().catch(() => toast('تعذّر تشغيل الصوت')));
      play().catch(() => { /* the phone wants a tap first: the button is there */ });
    }).catch(() => {});
  }

  /* ---------- icons ---------- */
  const I = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M2.5 5.5c3-1.6 6.6-1.6 9.5.8 2.9-2.4 6.5-2.4 9.5-.8v13c-3-1.6-6.6-1.6-9.5.8-2.9-2.4-6.5-2.4-9.5-.8z"/><path d="M12 6.3v13"/></svg>',
    head: '<svg viewBox="0 0 24 24"><path d="M3.5 15v-3a8.5 8.5 0 0 1 17 0v3"/><rect x="2.5" y="14" width="5" height="7" rx="2"/><rect x="16.5" y="14" width="5" height="7" rx="2"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>',
    skipF: '<svg viewBox="0 0 24 24"><path d="M5 5v14l10-7z"/><rect x="16" y="5" width="3" height="14" rx="1"/></svg>',
    skipB: '<svg viewBox="0 0 24 24"><path d="M19 5v14L9 12z"/><rect x="5" y="5" width="3" height="14" rx="1"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/></svg>',
    bell: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v9h14v-9h-1"/></svg>',
    plusSq: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
    swipe: '<svg viewBox="0 0 24 24"><path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/></svg>',
    mark: '<svg viewBox="0 0 24 24"><path d="M7 3.5h10v17l-5-4-5 4z"/></svg>'
  };
  const frame = '<svg viewBox="0 0 440 64" aria-hidden="true"><defs><linearGradient id="fg" x1="0" x2="1"><stop offset="0" stop-color="#8a6224"/><stop offset=".5" stop-color="#fff0c0"/><stop offset="1" stop-color="#8a6224"/></linearGradient></defs><path d="M30 3H410L437 32L410 61H30L3 32Z" fill="none" stroke="url(#fg)" stroke-width="2.5"/><path d="M38 10H402L422 32L402 54H38L18 32Z" fill="none" stroke="url(#fg)" stroke-width="1" opacity=".7"/><path d="M14 32l6-6 6 6-6 6zM414 32l6-6 6 6-6 6z" fill="url(#fg)"/></svg>';
  const star = n => `<span class="star" aria-hidden="true"><i></i><span>${n}</span></span>`;

  /* ---------- prefs ---------- */
  function applyPrefs() {
    const root = document.documentElement;
    root.style.setProperty('--fs', S.prefs.fs);
    root.dataset.theme = S.prefs.theme;
    const tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.content = S.prefs.theme === 'light' ? '#f5eedc' : '#041a10';
  }
  const reciterName = () => (RECITERS.find(r => r.id === S.prefs.reciter) || RECITERS[0]).name;

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg, act, fn) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    if (act) {                                            // e.g. «تراجع» after a tap that moved the stop mark
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = act;
      b.addEventListener('click', () => { t.hidden = true; fn(); });
      t.appendChild(b);
    }
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, act ? 6000 : 3400);
  }
  // leave the current view without keeping it in the back history (page turns, finishing)
  const go = (h, replace) => { if (replace) location.replace(h); else location.hash = h; };
  const inReader = () => /^#\/[pz]\/\d+/.test(location.hash);

  /* ---------- session & timer ---------- */
  function ensureSession(i) {
    if (!S.session) S.session = { started: Date.now(), activeMs: 0, page: i, scroll: {}, ayah: {}, done: [], order: DATA ? DATA.pages.map(p => p.id) : undefined };
    return S.session;
  }
  // A saved session keeps page numbers; if the page order changed since, move them to the same pages in the new order.
  const OLD_ORDER = ['fatiha', 'baqarah', 'zalzalah', 'haqqah', 'dukhan', 'saffat', 'anfal', 'tahrij', 'tahseen'];
  function remapSession(ids) {
    const s = S.session; if (!s) return;
    const from = Array.isArray(s.order) ? s.order : OLD_ORDER;
    if (from.join() !== ids.join()) {
      const to = k => ids.indexOf(from[k]);
      const re = o => { const n = {}; Object.keys(o || {}).forEach(k => { const j = to(+k); if (j >= 0) n[j] = o[k]; }); return n; };
      s.scroll = re(s.scroll); s.ayah = re(s.ayah);
      const j = to(s.page); s.page = j >= 0 ? j : 0;
      if (s.mark) { const m = to(s.mark.page); if (m >= 0) s.mark.page = m; else s.mark = null; }
    }
    s.order = ids; save();
  }
  // a reader page opened and left at once (a stray tap, «رجوع» after finishing) is not a reading in progress
  function dropEmptySession() {
    const x = S.session;
    if (x && x.activeMs < 3000 && !x.done.length && !x.mark) { S.session = null; save(); }
  }
  const markDone = id => { const s = S.session; if (s && !s.done.includes(id)) { s.done.push(id); save(); } };
  function saveScroll() {
    const t = rstate(); if (pageIdx >= 0 && t) { t.scroll[pageIdx] = Math.round(window.scrollY); t.page = pageIdx; save(); }
  }
  let lastTick = Date.now();
  const isActive = () => book === 'ruq' && !!S.session && ((document.visibilityState === 'visible' && pageIdx >= 0) || (!audio.paused && !!audio.getAttribute('src')));
  function updateTimer() {
    if (!S.session) return;
    const ok = S.session.activeMs >= MIN_SESSION_MS;
    document.querySelectorAll('.tchip[data-live]').forEach(c => {
      c.querySelector('b').textContent = fmtDur(S.session.activeMs);
      c.classList.toggle('ok', ok);
      c.title = ok ? 'تجاوزت الجلسة 4 دقائق وستُحتسب عند الإتمام' : 'تُحتسب القراءة إذا تجاوزت الجلسة 4 دقائق';
    });
  }
  setInterval(() => {
    const now = Date.now(), d = Math.min(now - lastTick, 5000);
    lastTick = now;
    if (isActive()) { S.session.activeMs += d; save(); updateTimer(); }
  }, 1000);

  function finish() {
    const s = S.session;
    if (pageIdx >= 0 && DATA) markDone(DATA.pages[pageIdx].id);
    if (!s) { if (location.hash !== '#/done') go('#/', true); return; }   // already finished (double tap): stay on the result
    const ms = s.activeMs, ok = ms >= MIN_SESSION_MS;
    if (ok) {
      const k = dayKey(), h = S.history[k] || { count: 0, ms: 0 };
      h.count++; h.ms += ms; S.history[k] = h;
      S.total = (S.total || 0) + 1; S.lastRead = Date.now();
      const keep = Object.keys(S.history).sort().slice(-400);          // keep about a year
      S.history = Object.fromEntries(keep.map(x => [x, S.history[x]]));
    }
    S.lastResult = { ok, ms, at: Date.now() };
    S.session = null;
    stopAudio(); save(true); syncSWState(); clearBadge();
    go('#/done', true);                                   // «رجوع» after finishing leaves the reader instead of reopening the last page
  }
  // «إتمام الرقية»: a session under 4 minutes is not counted — ask before throwing it away
  function tryFinish() {
    const s = S.session;
    if (!inReader()) return;
    if (!s || s.activeMs >= MIN_SESSION_MS) return finish();
    openModal(`<div class="sheet-grip"></div><h2>لم تكتمل 4 دقائق</h2>
      <p class="note" style="font-size:17px">مدة الجلسة <b dir="ltr">${fmtDur(s.activeMs)}</b>، ولا تُحتسب القراءة إلا إذا تجاوزت 4 دقائق. بقي <b dir="ltr">${fmtDur(MIN_SESSION_MS - s.activeMs)}</b>.</p>
      <div class="modal-actions"><button class="btn ghost" id="mEnd">إنهاء دون احتساب</button><button class="btn gold" data-close>أكمل القراءة</button></div>`);
    $('#mEnd').addEventListener('click', () => { closeModal(); finish(); });
  }
  const clearBadge = () => { try { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } catch (e) { /* unsupported */ } };
  function streak() {
    const has = d => !!(S.history[dayKey(d)] || {}).count;
    const d = new Date(); let n = 0;
    if (!has(d)) d.setDate(d.getDate() - 1);          // today not read yet: the streak still stands until midnight
    while (has(d)) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  async function shareApp() {
    const data = { title: 'تحصين · الرقية الشرعية', text: 'تحصين — الرقية الشرعية مرتبة صفحةً صفحة، قراءة واستماع، مع تذكير «هل قرأت التحصين؟»', url: SITE };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(SITE); toast('نُسخ رابط التطبيق'); }
    } catch (e) { if (!e || e.name !== 'AbortError') toast('رابط التطبيق: ' + SITE); }
  }
  function startOver() { book = 'ruq'; S.session = null; ensureSession(0); save(true); enterDir = ''; if (location.hash === '#/p/1') route(); else location.hash = '#/p/1'; }

  /* ---------- wake lock ---------- */
  let wake = null;
  async function requestWake() {
    try {
      if (S.prefs.wake && pageIdx >= 0 && !wake && 'wakeLock' in navigator && document.visibilityState === 'visible') {
        wake = await navigator.wakeLock.request('screen');
        wake.addEventListener('release', () => { wake = null; });
      }
    } catch (e) { wake = null; }
  }
  function releaseWake() { try { if (wake) wake.release(); } catch (e) { /* ignore */ } wake = null; }

  /* ---------- install to home screen ---------- */
  const onHome = () => !!DATA && pageIdx < 0 && (!location.hash || location.hash === '#/' || location.hash === '#');
  let deferredPrompt = null;
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; if (onHome()) renderHome(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('تم تثبيت تحصين على جهازك'); if (onHome()) renderHome(); });
  function installCard() {
    if (standalone() || (!deferredPrompt && !isIOS)) return '';
    return `<div class="install"><img src="icons/apple-touch-icon.png" alt="">
      <div><b>ثبّت «تحصين» على الشاشة الرئيسية</b><small>يفتح كتطبيق مستقل بملء الشاشة، ويعمل دون إنترنت.</small></div>
      <button class="btn gold small" id="instBtn">تثبيت</button></div>`;
  }
  function iosInstallSheet() {
    openModal(`<div class="sheet-grip"></div><h2>أضف «تحصين» إلى الشاشة الرئيسية</h2>
      <ol class="steps">
        <li><span class="n">1</span><span>اضغط زر المشاركة ${I.share} أسفل المتصفح (أو أعلاه).</span></li>
        <li><span class="n">2</span><span>اختر «إضافة إلى الشاشة الرئيسية» ${I.plusSq}</span></li>
        <li><span class="n">3</span><span>اضغط «إضافة»، ثم افتح «تحصين» من أيقونته كتطبيق.</span></li>
      </ol>
      <p class="note">على آيفون لا يسمح النظام لأي موقع بإضافة نفسه تلقائياً؛ هذه الخطوات الثلاث مرة واحدة فقط.</p>
      <button class="btn gold block" data-close>فهمت</button>`);
  }
  function doInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.finally(() => { deferredPrompt = null; if (onHome()) renderHome(); });
    } else if (isIOS) iosInstallSheet();
  }

  /* ---------- modal ---------- */
  function openModal(html) {
    const m = $('#modal'); m.innerHTML = html; m.hidden = false; $('#modalBackdrop').hidden = false;
    m.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  }
  function closeModal() { $('#modal').hidden = true; $('#modalBackdrop').hidden = true; }
  function confirmSheet(title, text, okLabel, onOk) {
    openModal(`<div class="sheet-grip"></div><h2>${title}</h2><p class="note" style="font-size:17px">${text}</p>
      <div class="modal-actions"><button class="btn ghost" data-close>إلغاء</button><button class="btn gold" id="mOk">${okLabel}</button></div>`);
    $('#mOk').addEventListener('click', () => { closeModal(); onOk(); });
  }

  /* ---------- push notifications ----------
     «هل قرأت التحصين؟» is sent every 6 hours by the tahseen-push Cloudflare Worker (folder worker/).
     A device turns it on with one tap: allow notifications → subscribe → the subscription is sent to the
     worker. No account or login for anyone. data/push.json holds the worker's address. */
  let PUSH = null;   // { api } from data/push.json
  let SERVER_KEY = null;
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  const pushCapable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  function loadPushConfig() {
    return fetch('data/push.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => {
      PUSH = j && j.api ? { api: String(j.api).replace(/\/+$/, '') } : null;
      return PUSH;
    }).catch(() => PUSH);
  }
  const api = (path, body) => fetch(PUSH.api + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' })
    .then(r => r.json().then(j => Object.assign({ status: r.status }, j)));
  async function serverKey() {
    if (!SERVER_KEY) { const j = await api('/key'); if (!j.publicKey) throw new Error('no key'); SERVER_KEY = j.publicKey; }
    return SERVER_KEY;
  }
  // the service worker reads these to word the notification and to renew an expired subscription
  function syncSWState() {
    try { caches.open('tahseen-state').then(c => c.put('state.json', new Response(JSON.stringify({ lastRead: S.lastRead || 0, api: PUSH ? PUSH.api : '', zah: S.zah ? { day: S.zah.day, done: S.zah.done } : null, zparts: S.zparts || null }), { headers: { 'Content-Type': 'application/json' } }))); } catch (e) { /* ignore */ }
  }
  async function currentSub() {
    if (!pushCapable()) return null;
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }
  function deviceLabel() {
    const ua = navigator.userAgent;
    const os = /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad'
      : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : 'device';
    const br = /edg\//i.test(ua) ? 'Edge' : /samsungbrowser/i.test(ua) ? 'Samsung' : /firefox|fxios/i.test(ua) ? 'Firefox' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : '';
    return os + (br ? ' · ' + br : '');
  }
  const subKey = sub => sub.options && sub.options.applicationServerKey ? b64u(sub.options.applicationServerKey) : '';
  async function register(sub) {
    const z = zahState();
    const r = await api('/subscribe', {
      subscription: sub.toJSON(), device: deviceLabel(),
      tz: -new Date().getTimezoneOffset(),                                   // reminders follow the phone's own clock
      topics: { ruq: S.prefs.nRuq !== false, zah: !!S.prefs.nZah, adhk: !!S.prefs.nAdhk, pray: !!S.prefs.nPray },
      loc: S.loc ? { lat: S.loc.lat, lon: S.loc.lon } : undefined, method: methodKey(),
      zah: { day: z.day, count: z.done.length }                              // the server skips parts already read today
    });
    if (!r.ok) throw new Error(r.error || 'subscribe');
    S.push = { ok: sub.endpoint, at: Date.now(), v: 2 }; save(true);
  }
  // tell the server what changed (which reminders, or today's progress in الزهراوان)
  // Requests go out one after another, so quick taps can never leave the server with an older choice than the phone.
  let regRun = null, regAgain = false;
  function reportProgress() {
    if (!S.push || !PUSH) return Promise.resolve();
    if (regRun) { regAgain = true; return regRun; }
    regRun = (async () => {
      do {
        regAgain = false;
        try { const sub = await currentSub(); if (sub && S.push) await register(sub); } catch (e) { /* retried on the next daily check */ }
      } while (regAgain);
      regRun = null;
    })();
    return regRun;
  }
  async function enableZahReminders() {
    S.prefs.nZah = true; save();
    if (S.push) { await reportProgress(); toast('فُعّل تذكير الأقسام'); if (location.hash === '#/z') renderZah(); }
    else openPushSheet();
  }
  async function pushState() {
    if (!pushCapable()) return isIOS && !standalone() ? 'ios-browser' : 'unsupported';
    if (!PUSH) await loadPushConfig();
    if (!PUSH) return 'no-server';
    if (Notification.permission === 'denied') return 'denied';
    let key; try { key = await serverKey(); } catch (e) { return 'offline'; }
    const sub = await currentSub();
    if (!sub) return 'off';
    if (subKey(sub) && subKey(sub) !== key) return 'off';         // made for an older key → subscribe again
    if (S.push && S.push.ok === sub.endpoint) {
      if (S.push.v !== 2 || !(Date.now() - (S.push.at || 0) < 24 * 3600 * 1000)) register(sub).catch(() => {});   // once a day: make sure the server still has this device
      return 'on';
    }
    try { await register(sub); return 'on'; } catch (e) { return 'offline'; }   // subscribed but the server never got it
  }
  let pushBusy = false;
  async function enablePush() {
    if (pushBusy) return;                                 // a second tap while the first is still working
    pushBusy = true;
    try { await enablePush1(); } finally { pushBusy = false; }
  }
  async function enablePush1() {
    // iOS needs the permission request to come straight from the tap, so it is the first thing awaited
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('لم يُسمح بالإشعارات'); return openPushSheet(); }
    try {
      const key = await serverKey();
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && subKey(sub) && subKey(sub) !== key) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) });
      await register(sub); syncSWState();
      toast('تم تفعيل الإشعارات ✓');
      if (location.hash === '#/z' && ZDATA) renderZah();
    } catch (e) { toast('تعذّر تفعيل الإشعارات. تحقّق من الاتصال وأعد المحاولة'); }
    openPushSheet();
  }
  async function disablePush() {
    if (pushBusy) return;
    pushBusy = true;
    try { await disablePush1(); } finally { pushBusy = false; }
  }
  async function disablePush1() {
    if (regRun) await regRun.catch(() => {});             // let a registration that is on its way finish first, or it would re-add this device
    const sub = await currentSub();
    if (sub) { try { await api('/unsubscribe', { subscription: sub.toJSON() }); } catch (e) { /* the server drops it on the next send anyway */ } await sub.unsubscribe().catch(() => {}); }
    S.push = null; save(); closeModal(); toast('أُوقفت الإشعارات على هذا الجهاز'); refreshPushBtn();
  }
  async function testNotification() {
    const sub = await currentSub(); if (!sub) return;
    const body = { subscription: sub.toJSON() };
    toast('جارٍ الإرسال من الخادم…');
    try {
      let r = await api('/test', body);
      if (r.error === 'not-registered') { await register(sub); r = await api('/test', body); }
      // a brand-new subscription can take a few seconds before the push service accepts it
      for (let i = 0; i < 3 && r.error === 'not-ready'; i++) {
        toast('الاشتراك جديد — لحظات ويُرسل الإشعار…');
        await new Promise(res => setTimeout(res, 5000));
        r = await api('/test', body);
      }
      if (r.ok) toast('أُرسل الإشعار التجريبي — سيظهر خلال ثوانٍ');
      else if (r.error === 'too-soon') toast('انتظر قليلاً ثم أعد المحاولة');
      else if (r.error === 'not-ready') toast('لم يجهز الاشتراك بعد. أعد المحاولة بعد دقيقة');
      else toast('تعذّر الإرسال الآن، أعد المحاولة لاحقاً');
    } catch (e) { toast('تعذّر الاتصال بالخادم'); }
  }
  async function refreshPushBtn() {
    const b = $('#pushBtn'); if (!b) return;
    const st = await pushState();
    b.textContent = st === 'on' ? 'مفعّلة ✓' : 'تفعيل';
  }
  async function openPushSheet() {
    closeSheet();
    openModal('<div class="sheet-grip"></div><h2>الإشعارات</h2><p class="note">جارٍ التحقق…</p>');
    const st = await pushState();
    const times = '<p class="note">تذكير الرقية «هل قرأت التحصين؟»: 5 فجراً، 11 ظهراً، 5 عصراً، 11 مساءً. تذكير الزهراوين: قسم كل ساعتين من 8 صباحاً إلى 8 مساءً. الأذكار والصلوات بحسب موقعك، ويصل إشعارها بنغمة الجوال المعتادة.</p>';
    const topics = `<div class="set-row"><label for="nRuq">تذكير الرقية (كل 6 ساعات)</label><input type="checkbox" id="nRuq" class="switch"${S.prefs.nRuq !== false ? ' checked' : ''}></div>
      <div class="set-row"><label for="nZah">تذكير الزهراوين (7 أقسام في اليوم)</label><input type="checkbox" id="nZah" class="switch"${S.prefs.nZah ? ' checked' : ''}></div>
      <div class="set-row"><label for="nAdhk">أذكار الصباح والمساء (عند الشروق والغروب)</label><input type="checkbox" id="nAdhk" class="switch"${S.prefs.nAdhk ? ' checked' : ''}></div>
      <div class="set-row"><label for="nPray">أوقات الصلاة (عند الأذان)</label><input type="checkbox" id="nPray" class="switch"${S.prefs.nPray ? ' checked' : ''}></div>
      <div class="set-row"><label>الموقع: <b>${S.loc ? escH(S.loc.name) : 'لم يُحدَّد'}</b></label><button class="btn ghost small" id="pLoc">${S.loc ? 'تغيير' : 'تحديد'}</button></div>`;
    const H = t => `<div class="sheet-grip"></div><h2>${t}</h2>`;
    let html;
    if (st === 'ios-browser') html = H('الإشعارات على آيفون') + `<p class="note" style="font-size:17px">آيفون يسمح بالإشعارات فقط للتطبيق المضاف إلى الشاشة الرئيسية (iOS 16.4 أو أحدث). أضِف «تحصين» إلى الشاشة الرئيسية، ثم افتحه من أيقونته وفعّل الإشعارات.</p>
      <div class="modal-actions"><button class="btn ghost" data-close>لاحقاً</button><button class="btn gold" id="pIos">طريقة الإضافة</button></div>`;
    else if (st === 'unsupported') html = H('الإشعارات') + '<p class="note" style="font-size:17px">هذا المتصفح لا يدعم الإشعارات. جرّب Chrome أو Safari بنسخة حديثة.</p><button class="btn gold block" data-close>حسناً</button>';
    else if (st === 'no-server') html = H('الإشعارات') + '<p class="note" style="font-size:17px">الإشعارات قيد التجهيز، وستتوفر قريباً بإذن الله.</p><button class="btn gold block" data-close>حسناً</button>';
    else if (st === 'offline') html = H('الإشعارات') + '<p class="note" style="font-size:17px">تعذّر الاتصال بخادم الإشعارات. تأكد من الإنترنت ثم أعد المحاولة.</p><div class="modal-actions"><button class="btn ghost" data-close>إغلاق</button><button class="btn gold" id="pRetry">إعادة المحاولة</button></div>';
    else if (st === 'denied') html = H('الإشعارات محظورة') + '<p class="note" style="font-size:17px">سبق رفض الإشعارات لهذا التطبيق. فعّلها من إعدادات الجهاز: الإعدادات ← الإشعارات ← تحصين (آيفون)، أو من إعدادات الموقع في المتصفح (أندرويد)، ثم ارجع هنا.</p><button class="btn gold block" data-close>حسناً</button>';
    else if (st === 'off') html = H('فعّل التذكير') + topics + times + `<div class="modal-actions"><button class="btn ghost" data-close>لاحقاً</button><button class="btn gold" id="pOn">تفعيل الإشعارات</button></div>`;
    else html = H('الإشعارات مفعّلة ✓') + topics + times + `<div class="modal-actions"><button class="btn gold" id="pTest">إشعار تجريبي</button><button class="btn ghost" id="pOff">إيقاف</button></div><button class="btn ghost block" data-close>تم</button>`;
    openModal(html);
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    on('#pIos', iosInstallSheet);
    on('#pOn', enablePush);
    on('#pOff', disablePush);
    on('#pTest', testNotification);
    on('#pRetry', openPushSheet);
    on('#pLoc', openLocSheet);
    ['nRuq', 'nZah', 'nAdhk', 'nPray'].forEach(k => { const c = $('#' + k); if (c) c.addEventListener('change', () => {
      S.prefs[k] = c.checked; save(); reportProgress();
      if (location.hash === '#/z' && ZDATA) renderZah();
      if (c.checked && (k === 'nAdhk' || k === 'nPray') && !S.loc) openLocSheet();        // these two need a place
    }); });
    refreshPushBtn();
  }

  /* ---------- audio engine ---------- */
  const audio = new Audio(); audio.preload = 'auto';
  const pre = new Audio(); pre.preload = 'auto';
  let Q = [], qi = -1, rep = 0, autoStart = false;
  const urlFor = it => AUDIO_BASE + S.prefs.reciter + '/' + pad3(it.s) + pad3(it.n) + '.mp3';

  function buildQueue(p) {
    const q = [];
    if (p.kind !== 'quran') return q;
    p.parts.forEach(pt => {
      if (pt.basmala) q.push({ s: 1, n: 1, b: true });
      pt.ayahs.forEach(([n]) => q.push({ s: pt.s, n }));
    });
    return q;
  }
  function highlight(k, scroll = true) {
    document.querySelectorAll('.cur').forEach(e => e.classList.remove('cur'));
    const el = document.querySelector(`[data-q="${k}"]`);
    if (!el) return;
    el.classList.add('cur');
    if (scroll) {
      const r = el.getBoundingClientRect(), vh = window.innerHeight;
      if (r.top < 90 || r.bottom > vh - 190) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
  function playAt(k) {
    if (!Q[k]) return;
    qi = k;
    if (rstate() && pageIdx >= 0) { rstate().ayah[pageIdx] = k; setMark(pageIdx, k, true); }   // the stop mark follows the recitation
    highlight(k);
    audio.src = urlFor(Q[k]);
    const pr = audio.play();
    if (pr) pr.catch(err => { if (err && err.name !== 'AbortError') toast('تعذّر تشغيل التلاوة. تحقّق من الاتصال بالإنترنت.'); ui(); });
    if (Q[k + 1]) pre.src = urlFor(Q[k + 1]);
    mediaMeta(); ui();
  }
  function toggle() {
    if (!Q.length) return;
    if (audio.paused) {
      if (qi < 0 || !audio.getAttribute('src')) {
        const saved = rstate() && rstate().ayah[pageIdx];
        playAt(Number.isInteger(saved) && saved >= 0 && saved < Q.length ? saved : 0);
      } else audio.play().catch(() => {});
    } else audio.pause();
    ui();
  }
  function stopAudio() { audio.pause(); audio.removeAttribute('src'); audio.load(); qi = -1; rep = 0; ui(); }
  function onPageEnd() {
    rep++;
    if (rep < S.prefs.repeat) { playAt(0); return; }
    rep = 0;
    if (rstate()) delete rstate().ayah[pageIdx];
    if (book === 'zah') { qi = -1; ui(); toast('انتهت تلاوة القسم — اضغط «أنجزت»'); return; }
    markDone(DATA.pages[pageIdx].id);
    if (pageIdx + 1 >= DATA.pages.length) { tryFinish(); return; }
    if (S.prefs.auto) { autoStart = DATA.pages[pageIdx + 1].kind === 'quran'; turn('next'); }
    else { qi = -1; ui(); toast('انتهت تلاوة هذه الصفحة'); }
  }
  audio.addEventListener('ended', () => { if (qi + 1 < Q.length) playAt(qi + 1); else onPageEnd(); });
  audio.addEventListener('playing', () => { busy(false); ui(); });
  audio.addEventListener('pause', ui);
  audio.addEventListener('waiting', () => busy(true));
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return;
    busy(false); ui(); toast('تعذّر تحميل التلاوة. تحقّق من الاتصال بالإنترنت.');
  });
  function busy(b) { const pb = $('#pPlay'); if (pb) pb.classList.toggle('busy', b); }
  function ui() {
    const pb = $('#pPlay'); if (!pb) return;
    const playing = !audio.paused && !!audio.getAttribute('src');
    pb.innerHTML = playing ? I.pause : I.play;
    pb.setAttribute('aria-label', playing ? 'إيقاف مؤقت' : 'تشغيل');
    const it = Q[qi], now = $('#pNow');
    if (now) now.textContent = it ? (it.b ? 'البسملة' : 'الآية ' + it.n) : 'اضغط ▶ للبدء';
    const rec = $('#pRec'); if (rec) rec.textContent = reciterName() + (S.prefs.repeat > 1 ? ` · المرة ${Math.min(rep + 1, S.prefs.repeat)} من ${S.prefs.repeat}` : '');
    const rb = $('#pRep'); if (rb) rb.textContent = S.prefs.repeat > 1 ? 'تكرار ' + S.prefs.repeat : 'بلا تكرار';
  }
  function mediaMeta() {
    if (!('mediaSession' in navigator) || pageIdx < 0) return;
    const p = pagesOf()[pageIdx], it = Q[qi];
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: p.short + (it && !it.b ? ' · الآية ' + it.n : ''), artist: reciterName(), album: 'تحصين',
        artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }]
      });
    } catch (e) { /* unsupported */ }
  }
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => toggle());
      ms.setActionHandler('pause', () => toggle());
      ms.setActionHandler('nexttrack', () => playAt(Math.min(qi + 1, Q.length - 1)));
      ms.setActionHandler('previoustrack', () => playAt(Math.max(qi - 1, 0)));
    } catch (e) { /* ignore */ }
  }

  /* ---------- page turning ---------- */
  function setFlip(el, x) {
    const p = Math.max(-1, Math.min(1, x / window.innerWidth));
    el.style.transformOrigin = x > 0 ? 'right center' : 'left center';
    el.style.transform = `perspective(1400px) translateX(${x}px) rotateY(${p * -12}deg)`;
    el.style.opacity = String(1 - Math.abs(p) * 0.35);
  }
  function springBack(el) {
    el.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1), opacity .28s';
    el.style.transform = ''; el.style.opacity = '';
    setTimeout(() => { el.style.transition = ''; }, 300);
  }
  // RTL book: the next page lies to the left, so a finger moving left→right (dx > 0) turns forward.
  function turn(dir) {
    if (turning || !DATA || pageIdx < 0 || !inReader()) return;
    const j = dir === 'next' ? pageIdx + 1 : pageIdx - 1;
    if (j < 0 || j >= pagesOf().length) return;
    turning = true;
    if (dir === 'next' && book === 'ruq') markDone(DATA.pages[pageIdx].id);
    saveScroll();
    const st = $('#stage');
    if (st) {
      st.style.transition = 'transform .24s ease-in, opacity .24s ease-in';
      setFlip(st, (dir === 'next' ? 1 : -1) * window.innerWidth * 1.05);
    }
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) { /* ignore */ } }
    const from = location.hash;
    setTimeout(() => { turning = false; if (location.hash !== from) return; enterDir = dir; go(base() + (j + 1), true); }, 230);   // skipped if the user went elsewhere meanwhile
  }
  function attachSwipe(stage) {
    let g = null, pinch = null;
    stage.addEventListener('touchstart', e => {
      if (e.touches.length > 1) {              // two fingers do nothing: the text size changes only with the أ+ / أ- buttons
        if (g && g.on) { stage.classList.remove('dragging'); springBack(stage); }
        g = null; pinch = true;
        return;
      }
      if (e.touches.length !== 1 || turning) { g = null; return; }
      const t = e.touches[0]; g = { x: t.clientX, y: t.clientY, t: performance.now(), dx: 0, on: false };
    }, { passive: true });
    stage.addEventListener('touchmove', e => {
      if (pinch || !g) return;
      const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (!g.on) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) { g.on = true; stage.classList.add('dragging'); }
        else if (Math.abs(dy) > 12) { g = null; return; }
        else return;
      }
      const canNext = pageIdx < pagesOf().length - 1, canPrev = pageIdx > 0;
      let x = dx;
      if ((x > 0 && !canNext) || (x < 0 && !canPrev)) x *= 0.25;   // resist at the ends
      g.dx = x; setFlip(stage, x);
    }, { passive: true });
    const end = e => {
      if (pinch) { if (!e.touches || !e.touches.length) pinch = null; g = null; return; }
      if (!g || !g.on) { g = null; return; }
      stage.classList.remove('dragging');
      const w = window.innerWidth, v = Math.abs(g.dx) / Math.max(1, performance.now() - g.t);
      const dir = g.dx > 0 ? 'next' : 'prev';
      const allowed = dir === 'next' ? pageIdx < pagesOf().length - 1 : pageIdx > 0;
      if (allowed && (Math.abs(g.dx) > w * 0.22 || (v > 0.6 && Math.abs(g.dx) > 40))) turn(dir);
      else springBack(stage);
      g = null;
    };
    stage.addEventListener('touchend', end);
    stage.addEventListener('touchcancel', end);
  }

  /* ---------- text size (buttons, settings) ---------- */
  const topbarH = () => { const t = $('.topbar'); return t ? t.offsetHeight : 0; };
  // the first ayah still visible under the top bar — kept in place while the size changes
  function anchorEl() {
    const top = topbarH() + 4;
    return [...document.querySelectorAll('#stage [data-q]')].find(e => e.getBoundingClientRect().bottom > top) || null;
  }
  // justified like the mushaf while a line holds enough words; centred when the text is large (no wide gaps)
  function fitText() {
    const stg = $('#stage'), m = stg && stg.querySelector('.mushaf');
    if (m) stg.classList.toggle('loose', m.clientWidth / parseFloat(getComputedStyle(m).fontSize) < 12.5);
  }
  function setZoom(fs, a) {
    fs = Math.min(1.8, Math.max(0.7, Math.round(fs * 100) / 100));
    if (fs === S.prefs.fs) return;
    a = a || anchorEl();
    const before = a ? a.getBoundingClientRect().top : 0;
    S.prefs.fs = fs; applyPrefs(); fitText();
    if (a) window.scrollBy(0, a.getBoundingClientRect().top - before);
    save();
  }

  /* ---------- stop mark (علامة التوقف) ---------- */
  function setMark(i, q, quiet) {
    const t = rstate(); if (!t) return;
    const el = document.querySelector(`#stage [data-q="${q}"]`);
    const same = t.mark && t.mark.page === i && t.mark.q === q;
    const prev = t.mark ? Object.assign({}, t.mark) : null, bk = book;
    const paint = () => {
      document.querySelectorAll('#stage .mark').forEach(e => e.classList.remove('mark'));
      const m = t.mark, e = m && m.page === pageIdx ? document.querySelector(`#stage [data-q="${m.q}"]`) : null;
      if (e) e.classList.add('mark');
      const mb = $('#markBtn'); if (mb) mb.classList.toggle('on', !!m);
    };
    // a stray tap must not silently lose the real stopping place: every change can be taken back
    const undo = () => { if (book !== bk || rstate() !== t) return; t.mark = prev; paint(); save(true); toast(prev ? 'أُعيدت علامة التوقف' : 'أُزيلت علامة التوقف'); };
    if (same && !quiet) { t.mark = null; toast('أُزيلت علامة التوقف', 'تراجع', undo); }
    else {
      const label = el ? (el.dataset.n ? 'سورة ' + el.dataset.s + ' · الآية ' + el.dataset.n : 'البسملة') : '';
      t.mark = { page: i, q, label };
      if (!quiet) toast('علامة التوقف عند ' + (el && el.dataset.n ? 'الآية ' + el.dataset.n : 'البسملة'), 'تراجع', undo);
    }
    paint();
    save(!quiet);
  }
  function scrollToMark() {
    const el = $('#stage .mark'); if (!el) return false;
    const go = () => { const r = el.getClientRects()[0] || el.getBoundingClientRect(); window.scrollTo(0, Math.max(0, window.scrollY + r.top - topbarH() - 28)); };
    go();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(go));
    return true;
  }
  function gotoMark() {
    const t = rstate(), m = t && t.mark;
    if (!m) return toast(S.prefs.mode === 'listen' ? 'علامة التوقف تتبع الآية التي تُتلى' : 'اضغط على أي آية لوضع علامة التوقف عندها');
    if (m.page === pageIdx) scrollToMark(); else { goMark = true; enterDir = ''; go(base() + (m.page + 1), true); }
  }

  /* ---------- views ---------- */
  function meta(p) {
    if (p.kind === 'dhikr') return 'ذِكر';
    const n = p.parts.reduce((a, pt) => a + pt.ayahs.length, 0);
    return p.sub ? p.sub : ayahWord(n);
  }
  const timerChip = (big) => S.session
    ? `<span class="tchip${S.session.activeMs >= MIN_SESSION_MS ? ' ok' : ''}" data-live${big ? ' style="font-size:16px"' : ''}>${I.clock}<b>${fmtDur(S.session.activeMs)}</b></span>` : '';

  function weekHTML() {
    const names = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
    const days = [];
    for (let k = 6; k >= 0; k--) { const d = new Date(); d.setDate(d.getDate() - k); days.push(d); }
    const counts = days.map(d => (S.history[dayKey(d)] || { count: 0 }).count);
    const max = Math.max(1, ...counts);
    return '<div class="week" aria-label="قراءات آخر 7 أيام">' + days.map((d, i) =>
      `<div class="${i === 6 ? 'wk-today' : ''}"><em>${counts[i] || ''}</em><i style="height:${Math.round(counts[i] / max * 46) + 4}px"></i><span>${names[d.getDay()]}</span></div>`).join('') + '</div>';
  }

  const zahChips = z => '<div class="zchips">' + ZAH_HOURS.map((h, k) => `<i class="${z.done.includes(k) ? 'ok' : k === zahNext() ? 'nx' : ''}">${k + 1}</i>`).join('') + '</div>';
  function zahCardHTML() {
    const z = zahState(), nx = zahNext();
    const line = nx < 0 ? 'أتممت أقسام اليوم السبعة — تقبّل الله منك.'
      : `القسم ${ORD[nx]}${S.zparts ? ' · ' + S.zparts[nx] : ''} · موعده ${hourLabel(ZAH_HOURS[nx])}`;
    return `<section class="box">
        <div class="sess-top"><div><h3>الزهراوان</h3><p class="sub">البقرة وآل عمران · 7 أقسام في اليوم</p></div><span class="tchip" style="font-size:16px"><b>${z.done.length} / 7</b></span></div>
        ${zahChips(z)}
        <p class="sub" style="margin-top:8px">${line}</p>
        <div class="row2">${nx < 0 ? '<a class="btn gold" href="#/z">عرض الأقسام</a>' : `<a class="btn gold" href="#/z/${nx + 1}" id="zGo">اقرأ القسم ${ORD[nx]}</a>`}<a class="btn ghost" href="#/z">${nx < 0 ? 'الورد' : 'الأقسام'}</a></div>
      </section>`;
  }

  function renderHome() {
    pageIdx = -1; releaseWake();
    if (!audio.paused) audio.pause();
    dropEmptySession();
    const P = DATA.pages, s = S.session, done = new Set(s ? s.done : []);
    const today = (S.history[dayKey()] || { count: 0, ms: 0 });
    const listen = S.prefs.mode === 'listen';
    const due = !S.lastRead || Date.now() - S.lastRead >= REMIND_MS;
    const stk = streak();
    const tp = s ? (s.mark ? s.mark.page : s.page) : 0;      // where «أكمل من حيث توقفت» goes
    const sess = s ? `
      <section class="box">
        <div class="sess-top"><div><h3>الرقية</h3><p class="sub">جلسة جارية · الصفحة ${tp + 1} من ${P.length} · ${P[tp].short}</p></div>${timerChip(true)}</div>
        <div class="prog"><i style="width:${Math.round(done.size / P.length * 100)}%"></i></div>
        <p class="sub" style="margin-top:8px">${s.mark ? 'علامة التوقف: ' + s.mark.label + '.' : (s.activeMs >= MIN_SESSION_MS ? 'تجاوزت 4 دقائق — ستُحتسب القراءة عند الإتمام.' : 'تُحتسب القراءة إذا تجاوزت مدة الجلسة 4 دقائق.')}</p>
        <div class="row2"><a class="btn gold" href="#/p/${tp + 1}" id="resumeBtn">أكمل من حيث توقفت</a><button class="btn ghost" id="restartBtn">ابدأ من جديد</button></div>
      </section>` : `
      <section class="box">
        <h3>الرقية</h3><p class="sub">${P.length} صفحات · تُحتسب القراءة إذا تجاوزت 4 دقائق</p>
        <div style="margin-top:12px"><button class="btn gold block" id="startBtn">${listen ? 'ابدأ الاستماع' : 'ابدأ القراءة'}</button></div>
      </section>`;
    app.innerHTML = `
      <header class="apphead">
        <img src="icons/logo-mark.png" alt="شعار تحصين" width="46" height="46">
        <h1 class="goldtxt">تحصين</h1>
        <button class="icon-btn" id="gear" aria-label="الإعدادات">${I.gear}</button>
      </header>
      ${installCard()}
      ${due ? `<div class="remind">${I.bell}<div><b>هل قرأت التحصين؟</b><small>${S.lastRead ? 'آخر قراءة محتسبة ' + ago(Date.now() - S.lastRead) : 'لم تُسجَّل قراءة محتسبة بعد'}</small></div><button class="btn ghost small" id="remPush" style="flex:none;padding:7px 10px;font-size:14.5px" hidden>فعّل الإشعارات</button></div>` : ''}
      ${sess}
      ${zahCardHTML()}
      ${adhkCardHTML()}
      <section class="box">
        <div class="stats">
          <div class="big"><div><b>${today.count}</b><small>رقية اليوم</small></div></div>
          ${weekHTML()}
        </div>
        <div class="statline" style="flex-wrap:wrap"><span>المجموع: <b>${S.total || 0}</b>${stk >= 2 ? ' · أيام متتالية: <b>' + stk + '</b>' : ''}</span><span>${S.lastRead ? 'آخر قراءة: <b>' + ago(Date.now() - S.lastRead) + '</b>' : 'لا قراءات بعد'}</span></div>
      </section>
      <div class="modes" role="group" aria-label="طريقة الاستخدام">
        <button class="mode" data-mode="read" aria-pressed="${!listen}"><span class="tag">الأساسي</span>${I.book}<h3>القراءة</h3><p>بخط مصحف المدينة، صفحةً بعد صفحة.</p></button>
        <button class="mode" data-mode="listen" aria-pressed="${listen}">${I.head}<h3>الاستماع</h3><p>تلاوة مع تظليل الآية التي تُتلى.</p></button>
      </div>
      <h3 class="sec">صفحات الرقية</h3>
      <ol class="index">${P.map((p, i) => `<li class="${done.has(p.id) ? 'done' : ''}"><a href="#/p/${i + 1}">${star(i + 1)}<span class="tt"><b>${p.short}</b><small>${meta(p)}</small></span><span class="chk">${I.check}</span></a></li>`).join('')}</ol>
      <button class="btn ghost block" id="shareBtn" style="margin-top:16px"><span style="display:inline-flex;width:20px;height:20px">${I.share.replace('<svg ', '<svg style="width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round" ')}</span> شارك التطبيق</button>
      <p class="foot">${DATA.source}<br>التلاوات الصوتية من موقع <a href="https://everyayah.com" target="_blank" rel="noopener">EveryAyah</a>.</p>`;
    app.querySelectorAll('.mode').forEach(b => b.addEventListener('click', () => { S.prefs.mode = b.dataset.mode; save(); renderHome(); }));
    $('#gear').addEventListener('click', openSheet);
    $('#shareBtn').addEventListener('click', shareApp);
    const ib = $('#instBtn'); if (ib) ib.addEventListener('click', doInstall);
    const rp = $('#remPush');
    if (rp) { rp.addEventListener('click', openPushSheet); pushState().then(x => { if (['off', 'ios-browser'].includes(x)) rp.hidden = false; }).catch(() => {}); }
    const sb = $('#startBtn'); if (sb) sb.addEventListener('click', startOver);
    const rs = $('#resumeBtn'); if (rs) rs.addEventListener('click', () => { goMark = true; });
    const zg = $('#zGo'); if (zg) zg.addEventListener('click', () => { goMark = true; });
    const lb = $('#locBtn'); if (lb) lb.addEventListener('click', e => { e.preventDefault(); openLocSheet(); });
    const rb = $('#restartBtn'); if (rb) rb.addEventListener('click', () => confirmSheet('البدء من جديد', 'ستبدأ جلسة جديدة من الصفحة الأولى، ويُصفَّر عدّاد الجلسة الحالية دون احتسابها.', 'ابدأ من جديد', startOver));
  }

  /* ---------- الزهراوان: the day's seven parts ---------- */
  function renderZah() {
    pageIdx = -1; releaseWake();
    if (!audio.paused) audio.pause();
    const z = zahState(), P = ZDATA.pages, nx = zahNext();
    const full = Object.values(z.days || {}).filter(n => n >= 7).length;
    app.innerHTML = `
      <header class="apphead">
        <a class="icon-btn" href="#/" aria-label="الرئيسية">${I.home}</a>
        <h1 class="goldtxt">الزهراوان</h1>
        <button class="icon-btn" id="gear" aria-label="الإعدادات">${I.gear}</button>
      </header>
      <section class="box">
        <div class="sess-top"><div><h3>ورد اليوم</h3><p class="sub">البقرة وآل عمران في 7 أقسام</p></div><span class="tchip" style="font-size:16px"><b>${z.done.length} / 7</b></span></div>
        ${zahChips(z)}
        <p class="sub" style="margin-top:8px">قسم كل ساعتين من 8 صباحاً، فيكتمل الورد قبل 10 مساءً. اقرأ القسم ثم اضغط «أنجزت»، ويبدأ العدّ من جديد كل يوم.${full ? ' أيام مكتملة: <b>' + full + '</b>.' : ''}</p>
        <div style="margin-top:12px" id="zRem"></div>
      </section>
      <ol class="index">${P.map((p, k) => `<li class="${z.done.includes(k) ? 'done' : ''}"><a href="#/z/${k + 1}">${star(k + 1)}<span class="tt"><b>${p.title}${k === nx ? ' <span style="font-size:13px;color:var(--gold);border:1px solid var(--line);border-radius:999px;padding:0 8px">التالي</span>' : ''}</b><small>${p.sub} · ${hourLabel(ZAH_HOURS[k])}</small></span><span class="chk">${I.check}</span></a></li>`).join('')}</ol>
      <p class="foot">${ZDATA.source}</p>`;
    $('#gear').addEventListener('click', openSheet);
    app.querySelectorAll('.index a').forEach(a => a.addEventListener('click', () => { goMark = true; }));
    // reminder state: offer to turn the part reminders on
    const box = $('#zRem');
    const paint = on => { if (!box.isConnected) return; box.innerHTML = on
      ? '<p class="sub" style="margin:0">🔔 تذكير الأقسام مفعّل على هذا الجهاز.</p>'
      : '<button class="btn ghost block" id="zRemBtn">فعّل تذكير الأقسام</button>';
      const b = $('#zRemBtn'); if (b) b.addEventListener('click', enableZahReminders); };
    paint(!!S.push && !!S.prefs.nZah);
  }
  function zahFinishPart(i) {
    const done = () => {
      if (location.hash !== '#/z/' + (i + 1)) return;      // the view changed while the question was open
      const z = zahState();
      if (!z.done.includes(i)) z.done.push(i);
      z.done.sort((x, y) => x - y);
      if (z.mark && z.mark.page === i) z.mark = null;
      delete z.scroll[i]; delete z.ayah[i];
      z.days = z.days || {}; z.days[z.day] = z.done.length;
      Object.keys(z.days).sort().slice(0, -400).forEach(k => delete z.days[k]);
      S.zlast = i;
      stopAudio(); save(true); syncSWState(); clearBadge(); reportProgress();
      go('#/zdone', true);
    };
    const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 700;
    if (atEnd) done(); else confirmSheet('لم تصل إلى آخر القسم', 'هل أتممت قراءة هذا القسم كاملاً؟', 'نعم، أنجزت', done);
  }
  function renderZDone() {
    pageIdx = -1; releaseWake();
    const z = zahState(), nx = zahNext(), i = Number.isInteger(S.zlast) ? S.zlast : 0;
    const now = new Date().getHours();
    app.innerHTML = `<article class="card finish result" style="margin-top:36px">
        <img src="icons/logo-mark.png" alt="" width="104" height="104">
        <h3 class="goldtxt">${nx < 0 ? 'أتممت الزهراوين اليوم' : 'أحسنت — تم القسم ' + ORD[i]}</h3>
        <div class="dur">${z.done.length} / 7</div>
        ${zahChips(z)}
        <p style="font-size:18px;color:var(--ink2);margin:12px 0 18px">${nx < 0 ? 'تقبّل الله منك. يبدأ ورد جديد غداً.' : `القسم ${ORD[nx]} موعده ${hourLabel(ZAH_HOURS[nx])}${ZAH_HOURS[nx] <= now ? ' (حان وقته)' : ''}.`}</p>
        ${nx < 0 ? '' : `<a class="btn gold block" href="#/z/${nx + 1}">اقرأ القسم ${ORD[nx]} الآن</a>`}
        <a class="btn ${nx < 0 ? 'gold' : 'ghost'} block" style="margin-top:10px" href="#/">العودة إلى الرئيسية</a>
      </article>`;
  }

  function renderPage(i) {
    const zah = book === 'zah';
    const P = pagesOf(), p = P[i];
    const keepPlaying = autoStart; autoStart = false;
    if (pageIdx !== i) { if (!keepPlaying) audio.pause(); qi = -1; rep = 0; }
    pageIdx = i;
    const t = zah ? zahState() : ensureSession(i);
    t.page = i; S.last = book; save();
    const listen = S.prefs.mode === 'listen';
    Q = buildQueue(p);
    const isDone = k => (zah ? t.done.includes(k) : t.done.includes(P[k].id));
    const mk = t.mark && t.mark.page === i ? t.mark.q : -1;
    let body, qk = 0;
    if (p.kind === 'dhikr') {
      body = `<article class="card">
        <div class="dhikr-head">${star(i + 1)}<h2 class="goldtxt">${p.title}</h2></div>
        <p class="dhikr"><span class="p">(</span> ${p.text} <span class="p">)</span></p>
        ${listen ? '<p class="note">هذا الذكر يُقرأ بصوتك، ثم انتقل إلى الصفحة التالية.</p>' : ''}
      </article>`;
    } else {
      body = '<article class="card">' + p.parts.map((pt, k) => {
        const whole = pt.from === 1 && pt.to === pt.total;
        const sub = pt.label || (whole ? ayahWord(pt.ayahs.length) : (pt.from === pt.to ? 'الآية ' + pt.from : 'الآيات ' + pt.from + ' – ' + pt.to));
        const lbl = pt.label ? 'color:var(--gold);font-size:18px;' : '';
        const newSurah = k === 0 || p.parts[k - 1].s !== pt.s;
        let h = newSurah
          ? `${k ? '<div style="height:18px"></div>' : ''}<div class="surah-head">${frame}<b class="goldtxt">سورة ${pt.sname}</b></div><p class="part-sub" style="${lbl}">${sub}</p>`
          : `<div class="sep-orn" aria-hidden="true"><i></i><b></b><i></i></div><p class="part-sub" style="margin-top:0;${lbl}">${sub}</p>`;
        if (pt.basmala) { h += `<p class="basmala${qk === mk ? ' mark' : ''}" data-q="${qk}">${(zah ? ZDATA : DATA).basmala}</p>`; qk++; }
        h += '<p class="mushaf">' + pt.ayahs.map(([n, tx]) => { const q = qk++; return `<span class="ayah${q === mk ? ' mark' : ''}" data-q="${q}" data-n="${n}" data-s="${pt.sname}">${tx}&nbsp;<span class="an">۝${arDigits(n)}</span></span>`; }).join(' ') + '</p>';
        return h;
      }).join('') + '</article>';
    }
    const isLast = i === P.length - 1;
    const hint = !zah && i === 0 && !t.scroll[0] ? `<p class="swipe-hint">${I.swipe} اسحب الصفحة يميناً أو يساراً للتقليب</p>` : '';
    const mainBtn = zah
      ? (isDone(i) ? (isLast ? 'الأقسام ' + I.check : 'التالي ' + I.next) : 'أنجزت ' + I.check)
      : (isLast ? 'إتمام الرقية ' + I.check : 'التالي ' + I.next);
    app.innerHTML = `
      <div class="reader${listen ? ' listen' : ''}">
        <div class="topbar">
          <div class="row">
            <a class="icon-btn" href="#/" aria-label="الرئيسية">${I.home}</a>
            <div class="ttl"><b>${p.title}</b>${zah ? `<small>${p.sub}</small>` : timerChip(false)}</div>
            <button class="icon-btn" id="modeBtn" aria-label="${listen ? 'التبديل إلى القراءة' : 'التبديل إلى الاستماع'}">${listen ? I.book : I.head}</button>
            <button class="icon-btn" id="gear" aria-label="الإعدادات">${I.gear}</button>
          </div>
          <div class="bar"><i style="width:${(i + 1) / P.length * 100}%"></i></div>
          <div class="tools">
            <button class="tool" id="zIn" aria-label="تكبير الخط">أ+</button>
            <button class="tool" id="zOut" aria-label="تصغير الخط">أ−</button>
            <nav class="dots" aria-label="الصفحات">${P.map((q, k) => `<a href="${base()}${k + 1}" class="${k === i ? 'on' : isDone(k) ? 'ok' : ''}" aria-label="${q.short}"></a>`).join('')}</nav>
            <button class="tool${t.mark ? ' on' : ''}" id="markBtn" aria-label="الذهاب إلى علامة التوقف">${I.mark}</button>
          </div>
        </div>
        <main id="stage" class="stage${listen ? ' listen' : ''}${enterDir ? ' in-' + enterDir : ''}">${body}${hint}</main>
        ${listen && Q.length ? `<div class="player">
          <div class="prow">
            <div class="info"><b id="pNow" style="white-space:normal;line-height:1.3"></b><small id="pRec"></small></div>
            <button class="pbtn rep" id="pRep" aria-label="عدد مرات التكرار"></button>
            <div dir="ltr" style="display:flex;gap:6px;align-items:center">
              <button class="pbtn" id="pB" aria-label="الآية السابقة">${I.skipB}</button>
              <button class="pbtn main" id="pPlay" aria-label="تشغيل">${I.play}</button>
              <button class="pbtn" id="pF" aria-label="الآية التالية">${I.skipF}</button>
            </div>
          </div></div>` : ''}
        <nav class="pager">
          <button class="btn ghost" id="prevBtn"${i === 0 ? ' disabled style="opacity:.45"' : ''}>${I.prev} السابق</button>
          <span class="pg">${i + 1} من ${P.length}</span>
          <button class="btn gold" id="nextBtn">${mainBtn}</button>
        </nav>
      </div>`;
    enterDir = '';

    const stage = $('#stage');
    attachSwipe(stage);
    fitText();
    $('#nextBtn').addEventListener('click', () => {
      if (!inReader() || !$('#modal').hidden) return;      // a second tap after «أنجزت» / «إتمام الرقية» does nothing
      if (zah) { if (!isDone(i)) zahFinishPart(i); else if (isLast) go('#/z', true); else turn('next'); }
      else if (isLast) tryFinish(); else turn('next');
    });
    $('#prevBtn').addEventListener('click', () => turn('prev'));
    $('#gear').addEventListener('click', openSheet);
    $('#zIn').addEventListener('click', () => setZoom(S.prefs.fs + 0.1));
    $('#zOut').addEventListener('click', () => setZoom(S.prefs.fs - 0.1));
    $('#markBtn').addEventListener('click', gotoMark);
    $('#modeBtn').addEventListener('click', () => { S.prefs.mode = listen ? 'read' : 'listen'; save(); audio.pause(); saveScroll(); renderPage(i); restoreScroll(i); });
    if (listen && Q.length) {
      $('#pPlay').addEventListener('click', toggle);
      $('#pF').addEventListener('click', () => playAt(Math.min((qi < 0 ? -1 : qi) + 1, Q.length - 1)));
      $('#pB').addEventListener('click', () => playAt(Math.max(qi - 1, 0)));
      $('#pRep').addEventListener('click', () => { const o = [1, 3, 7]; S.prefs.repeat = o[(o.indexOf(S.prefs.repeat) + 1) % o.length]; save(); ui(); toast(S.prefs.repeat > 1 ? `تكرار الصفحة ${S.prefs.repeat} مرات` : 'بلا تكرار'); });
      stage.addEventListener('click', e => { const el = e.target.closest('[data-q]'); if (el) { rep = 0; playAt(+el.dataset.q); } });
      ui();
      if (keepPlaying) playAt(0);
      else {
        const saved = t.ayah[i];
        if (Number.isInteger(saved) && saved >= 0) highlight(saved, false);
      }
    } else if (Q.length) {
      // reading: a tap on an ayah puts the stop mark there (a second tap removes it)
      stage.addEventListener('click', e => {
        if (String(window.getSelection && window.getSelection()).length) return;   // the tap ended a text selection
        const el = e.target.closest('[data-q]'); if (el) setMark(i, +el.dataset.q);
      });
      if (!S.hintMark) { S.hintMark = 1; save(); setTimeout(() => { if ($('#toast').hidden && pageIdx >= 0) toast('اضغط على أي آية لوضع علامة التوقف عندها'); }, 900); }   // never over a message that is already showing
    }
    requestWake();
    updateTimer();
  }
  function restoreScroll(i) {
    const y = (rstate() && rstate().scroll[i]) || 0;
    const go = () => window.scrollTo(0, y);
    go();
    if (y && document.fonts && document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(go));
  }

  function renderDone() {
    pageIdx = -1; releaseWake();
    const r = S.lastResult;
    const today = (S.history[dayKey()] || { count: 0 }).count;
    if (!r) { go('#/', true); return; }
    app.innerHTML = r.ok ? `<article class="card finish result" style="margin-top:36px">
        <img src="icons/logo-mark.png" alt="" width="104" height="104">
        <h3 class="goldtxt">تقبّل الله منك</h3>
        <p style="font-size:18px;color:var(--ink2);margin:0">تم احتساب القراءة · مدة الجلسة</p>
        <div class="dur">${fmtDur(r.ms)}</div>
        <p style="font-size:18px;margin:0 0 18px">قراءات اليوم: <b class="goldtxt">${today}</b> · المجموع: <b class="goldtxt">${S.total}</b></p>
        <a class="btn gold block" href="#/">العودة إلى الرئيسية</a>
      </article>` : `<article class="card finish result bad" style="margin-top:36px">
        <img src="icons/logo-mark.png" alt="" width="104" height="104">
        <h3 class="goldtxt">لم تُحتسب هذه الجلسة</h3>
        <div class="dur">${fmtDur(r.ms)}</div>
        <p style="font-size:18px;color:var(--ink2);margin:0 0 18px">مدة الجلسة أقل من 4 دقائق، فالغالب أنها فُتحت وأُغلقت بالخطأ أو لم تكتمل القراءة. ابدأ جلسة جديدة لتُحتسب.</p>
        <button class="btn gold block" id="againBtn">ابدأ جلسة جديدة</button>
        <a class="btn ghost block" style="margin-top:10px" href="#/">العودة إلى الرئيسية</a>
      </article>`;
    const a = $('#againBtn'); if (a) a.addEventListener('click', startOver);
  }

  /* ---------- settings sheet ---------- */
  function syncSheet() {
    $('#fsRange').value = S.prefs.fs;
    document.querySelectorAll('#themeSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.theme === S.prefs.theme));
    document.querySelectorAll('#repeatSeg button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.rep === S.prefs.repeat));
    $('#reciterSel').value = S.prefs.reciter;
    $('#autoChk').checked = !!S.prefs.auto;
    refreshPushBtn();
    $('#wakeChk').checked = !!S.prefs.wake;
    const v = $('#ver'); if (v) v.textContent = 'تحصين · الإصدار ' + VERSION;
  }
  function openSheet() { syncSheet(); $('#sheet').hidden = false; $('#sheetBackdrop').hidden = false; }
  function closeSheet() { $('#sheet').hidden = true; $('#sheetBackdrop').hidden = true; }
  function initSheet() {
    $('#reciterSel').innerHTML = RECITERS.map(r => `<option value="${r.id}">${r.name}</option>`).join('');
    $('#fsRange').addEventListener('input', e => { S.prefs.fs = +e.target.value; applyPrefs(); fitText(); save(); });
    document.querySelectorAll('[data-fs]').forEach(b => b.addEventListener('click', () => {
      S.prefs.fs = Math.min(1.8, Math.max(0.7, +(S.prefs.fs + (b.dataset.fs === '+' ? 0.1 : -0.1)).toFixed(2))); applyPrefs(); fitText(); save(); syncSheet();
    }));
    document.querySelectorAll('#themeSeg button').forEach(b => b.addEventListener('click', () => { S.prefs.theme = b.dataset.theme; applyPrefs(); save(); syncSheet(); }));
    document.querySelectorAll('#repeatSeg button').forEach(b => b.addEventListener('click', () => { S.prefs.repeat = +b.dataset.rep; save(); syncSheet(); ui(); }));
    $('#reciterSel').addEventListener('change', e => { S.prefs.reciter = e.target.value; save(); ui(); if (!audio.paused && qi >= 0) playAt(qi); });
    $('#autoChk').addEventListener('change', e => { S.prefs.auto = e.target.checked; save(); });
    $('#wakeChk').addEventListener('change', e => { S.prefs.wake = e.target.checked; save(); if (S.prefs.wake) requestWake(); else releaseWake(); });
    $('#resetBtn').addEventListener('click', () => { closeSheet(); confirmSheet('تصفير الجلسة', 'سيُمسح موضعك الحالي وعدّاد الجلسة دون احتسابها. لا يتأثر سجل القراءات.', 'تصفير', () => { stopAudio(); S.session = null; save(true); toast('تم تصفير الجلسة'); location.hash = '#/'; route(); }); });
    $('#clearHistBtn').addEventListener('click', () => { closeSheet(); confirmSheet('مسح سجل القراءات', 'سيُمسح عدد القراءات اليومية والمجموع نهائياً من هذا الجهاز.', 'مسح', () => { S.history = {}; S.total = 0; S.lastRead = 0; save(true); syncSWState(); toast('تم مسح السجل'); route(); }); });
    $('#pushBtn').addEventListener('click', openPushSheet);
    $('#sheetClose').addEventListener('click', closeSheet);
    $('#sheetBackdrop').addEventListener('click', closeSheet);
    $('#modalBackdrop').addEventListener('click', closeModal);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); closeModal(); } });
  }

  /* ---------- router ---------- */
  function route() {
    if (!DATA) return;
    const h = location.hash || '#/';
    const m = h.match(/^#\/p\/(\d+)/), z = h.match(/^#\/z\/(\d+)/);
    if ((z || h === '#/z' || h === '#/zdone') && !ZDATA) {            // الزهراوان text is loaded on first use
      app.innerHTML = '<div class="splash"><img src="icons/logo-mark.png" alt="" width="120" height="120"><b class="goldtxt">الزهراوان</b></div>';
      loadZ().then(route).catch(() => { app.innerHTML = '<p class="note" style="margin-top:40vh">تعذّر تحميل النص. تحقّق من الاتصال ثم أعد المحاولة.</p><p style="text-align:center"><a class="btn ghost" href="#/">الرئيسية</a></p>'; });
      return;
    }
    const dm = h.match(/^#\/d\/([me])$/), am = h.match(/^#\/adhan\/([a-z]+)$/);
    if (dm) {
      if (!ADATA) {
        app.innerHTML = '<div class="splash"><img src="icons/logo-mark.png" alt="" width="120" height="120"><b class="goldtxt">الأذكار</b></div>';
        loadA().then(route).catch(() => { app.innerHTML = '<p class="note" style="margin-top:40vh">تعذّر تحميل الأذكار. تحقّق من الاتصال ثم أعد المحاولة.</p><p style="text-align:center"><a class="btn ghost" href="#/">الرئيسية</a></p>'; });
        return;
      }
      saveScroll(); stopAudio(); renderAdhkar(dm[1]); window.scrollTo(0, 0); return;
    }
    if (am) { saveScroll(); stopAudio(); renderAdhan(am[1]); window.scrollTo(0, 0); return; }
    if (m || z) {
      const nb = z ? 'zah' : 'ruq';
      if (nb !== book) { saveScroll(); stopAudio(); pageIdx = -1; book = nb; }
      const i = Math.min(Math.max(+(m || z)[1] - 1, 0), pagesOf().length - 1);
      const dir = enterDir, gm = goMark; goMark = false;
      renderPage(i);
      const t = rstate();
      if (gm && t.mark && t.mark.page === i && scrollToMark()) { /* at the stop mark */ }
      else if (dir === 'next' && !(t.scroll[i] > 0)) window.scrollTo(0, 0); else restoreScroll(i);
    } else if (h === '#/start') {
      book = 'ruq'; goMark = true;
      const s0 = S.session; if (!s0) ensureSession(0);
      history.replaceState(null, '', '#/p/' + (s0 ? (s0.mark ? s0.mark.page : s0.page) + 1 : 1));
      route();
    } else if (h === '#/done') renderDone();
    else if (h === '#/z') { renderZah(); window.scrollTo(0, 0); }
    else if (h === '#/zdone') { renderZDone(); window.scrollTo(0, 0); }
    else { renderHome(); window.scrollTo(0, 0); }
  }
  window.addEventListener('hashchange', () => { closeSheet(); closeModal(); route(); });   // «رجوع» with a sheet open must not leave it over the next view

  // The app open twice (two tabs, or a tab and the installed app): take what the other one saved instead of overwriting it.
  window.addEventListener('storage', e => {
    if (e.key !== KEY || e.newValue === null) return;
    let j; try { j = JSON.parse(e.newValue); } catch (x) { return; }
    clearTimeout(saveT);
    S = sanitize(j);
    if (DATA && S.session) { if (S.session.page >= DATA.pages.length) S.session.page = 0; if (S.session.mark && S.session.mark.page >= DATA.pages.length) S.session.mark = null; }
    applyPrefs();
    if (!DATA) return;
    if (pageIdx >= 0) {                                   // reading here: stay on the page unless the reading was ended over there
      if (book === 'ruq' && !S.session) { stopAudio(); go('#/', true); }
      else if (book === 'zah' && zahState().done.includes(pageIdx)) go('#/z', true);
    } else if ($('#modal').hidden && $('#sheet').hidden) route();
  });

  document.addEventListener('keydown', e => {
    if (pageIdx < 0 || !$('#sheet').hidden || !$('#modal').hidden || /input|select|textarea/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { const b = $('#nextBtn'); if (b) b.click(); }
    else if (e.key === 'ArrowRight') turn('prev');
    else if (e.key === ' ' && Q.length && S.prefs.mode === 'listen') { e.preventDefault(); toggle(); }
  });
  let scrollT;
  window.addEventListener('scroll', () => { if (pageIdx < 0) return; clearTimeout(scrollT); scrollT = setTimeout(saveScroll, 250); }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    lastTick = Date.now();
    if (document.visibilityState === 'hidden') { saveScroll(); save(true); }
    else { requestWake(); clearBadge(); if (onHome()) renderHome(); else if (location.hash === '#/z' && ZDATA) renderZah(); }
  });
  window.addEventListener('pagehide', () => { saveScroll(); save(true); });
  window.addEventListener('resize', fitText);
  // Like an installed app: the page itself never zooms. (iOS ignores the viewport setting, so the gestures are refused here.)
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
  let lastTap = 0;
  document.addEventListener('touchend', e => {          // double tap must not zoom either
    const now = Date.now(), dbl = now - lastTap < 320; lastTap = now;
    if (dbl && e.cancelable && !e.target.closest('button, a, input, select, label, .ayah')) e.preventDefault();
  }, { passive: false });

  /* ---------- boot ---------- */
  applyPrefs();
  initSheet();
  loadPushConfig().then(() => { syncSWState(); if (S.push) pushState().catch(() => {}); }); clearBadge();
  fetch('data/ruqyah.json').then(r => r.json()).then(d => {
    DATA = d;
    remapSession(DATA.pages.map(p => p.id));
    if (S.session && S.session.page >= DATA.pages.length) S.session.page = 0;
    if (S.session && S.session.mark && S.session.mark.page >= DATA.pages.length) S.session.mark = null;
    dropEmptySession();
    const h = location.hash;
    if (!h || h === '#/' || h === '#') {                // resume where you stopped, in the text that was open last
      const z = S.zah && S.zah.day === dayKey() ? S.zah : null, s0 = S.session;
      if (S.last === 'zah' && z && !z.done.includes(z.page) && (z.mark || z.scroll[z.page] > 0)) { goMark = true; history.replaceState(null, '', '#/z/' + ((z.mark ? z.mark.page : z.page) + 1)); }
      else if (s0) { goMark = true; history.replaceState(null, '', '#/p/' + ((s0.mark ? s0.mark.page : s0.page) + 1)); }
    }
    route();
    loadZ().then(() => { if (onHome()) renderHome(); }).catch(() => {});
    if (isIOS && !standalone() && !S.installSeen) { S.installSeen = Date.now(); save(); setTimeout(iosInstallSheet, 900); }
  }).catch(() => { app.innerHTML = '<p class="note" style="margin-top:40vh">تعذّر تحميل المحتوى. أعد تحميل الصفحة.</p>'; });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {   // a new version took over → show it once
      if (hadController && !reloaded) { reloaded = true; saveScroll(); save(true); location.reload(); }
    });
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go) { goMark = true; location.hash = e.data.go; } });   // a tapped notification
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
