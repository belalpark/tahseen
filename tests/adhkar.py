# الأذكار ومواقيت الصلاة: python3 tests/adhkar.py   (needs the site on :8123)
import asyncio, json, subprocess, os, sys
from playwright.async_api import async_playwright
U='http://localhost:8123/'; LS="JSON.parse(localStorage.getItem('tahseen.v2')||'null')"
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R=[]
def ok(n,c,i=''): R.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)))
def node_times(lat,lon,method,tzmin):
    js=f"""import * as A from '{ROOT}/worker/src/adhan.js'; const n=new Date(Date.now()+{tzmin}*60000);
const t=new A.PrayerTimes(new A.Coordinates({lat},{lon}), new Date(Date.UTC(n.getUTCFullYear(),n.getUTCMonth(),n.getUTCDate(),12)), A.CalculationMethod.{method}());
console.log(JSON.stringify(['fajr','sunrise','dhuhr','asr','maghrib','isha'].map(k=>{{const x=new Date(t[k].getTime()+{tzmin}*60000); return (x.getUTCHours()%12||12)+':'+String(x.getUTCMinutes()).padStart(2,'0')}})));"""
    open('/tmp/_t.mjs','w').write(js); return json.loads(subprocess.check_output(['node','/tmp/_t.mjs']))
async def ctx(b, state=None, **kw):
    c=await b.new_context(viewport={'width':402,'height':874},has_touch=True,is_mobile=True,service_workers='block',**kw)
    pg=await c.new_page(); pg.errs=[]; pg.on('pageerror',lambda e: pg.errs.append(str(e)[:200]))
    if state is not None:
        await pg.goto(U+'manifest.webmanifest'); await pg.evaluate("s=>localStorage.setItem('tahseen.v2', s)", state if isinstance(state,str) else json.dumps(state))
    return c,pg
async def main():
    shots=len(sys.argv)>1
    async with async_playwright() as p:
        b=await p.chromium.launch()
        c,pg=await ctx(b, {'prefs':{}}, timezone_id='Asia/Riyadh'); await pg.goto(U); await pg.wait_for_timeout(900)
        ok('home shows the adhkar card and asks for a place', await pg.evaluate("!!document.querySelector('a[href=\"#/d/m\"]') && !!document.getElementById('locBtn') && !document.querySelector('.ptimes')"))
        await pg.click('#locBtn'); await pg.wait_for_timeout(200)
        ok('method guessed from the time zone (Riyadh → أم القرى)', 'أم القرى' in await pg.evaluate("document.querySelector('#lMethod option').textContent"))
        if shots: await pg.screenshot(path='/tmp/s_loc.png')
        await pg.select_option('#lCity', label='الرياض'); await pg.wait_for_timeout(400)
        st=await pg.evaluate(LS); shown=await pg.evaluate("[...document.querySelectorAll('.ptimes b')].map(e=>e.textContent)")
        want=node_times(24.71,46.68,'UmmAlQura',180)
        ok('choosing a city saves it and shows the six times', st['loc']=={'lat':24.71,'lon':46.68,'name':'الرياض'} and shown==want, [st.get('loc'),shown,want])
        if shots: await pg.evaluate("document.querySelector('.ptimes').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200); await pg.screenshot(path='/tmp/s_home.png')
        await pg.evaluate("location.hash='#/d/m'"); await pg.wait_for_timeout(700)
        n=await pg.evaluate("document.querySelectorAll('.dh').length"); ok('morning adhkar: 26 cards', n==26 and not pg.errs, [n,pg.errs[:1]])
        if shots: await pg.screenshot(path='/tmp/s_adhkar.png')
        i3=await pg.evaluate("[...document.querySelectorAll('.cnt')].findIndex(b=>b.dataset.n==='3')")
        for _ in range(5): await pg.evaluate("i=>document.querySelectorAll('.cnt')[i].click()", i3)
        await pg.wait_for_timeout(600); st=await pg.evaluate(LS)
        okc=await pg.evaluate("i=>document.querySelectorAll('.dh')[i].classList.contains('ok') && document.querySelectorAll('.cnt b')[i].textContent==='3'", i3)
        ok('counter stops at the required number and marks the dhikr done', okc and 3 in st['adhk']['m'].values(), st.get('adhk'))
        await pg.reload(); await pg.wait_for_timeout(800); ok('progress is kept after reopening', await pg.evaluate("i=>document.querySelectorAll('.dh')[i].classList.contains('ok')", i3))
        await pg.evaluate("location.hash='#/d/e'"); await pg.wait_for_timeout(500); n=await pg.evaluate("document.querySelectorAll('.dh').length"); z=await pg.evaluate("document.querySelectorAll('.dh.ok').length")
        ok('evening adhkar: 24 cards, counted separately', n==24 and z==0, [n,z])
        await pg.evaluate("location.hash='#/adhan/dhuhr'"); await pg.wait_for_timeout(500); tx=await pg.evaluate("document.getElementById('app').innerText")
        ok('adhan screen names the prayer and its time', 'صلاة الظهر' in tx and want[2] in tx and not pg.errs, tx[:120])
        if shots: await pg.screenshot(path='/tmp/s_adhan.png')
        await pg.evaluate("location.hash='#/adhan/nonsense'"); await pg.wait_for_timeout(300); ok('unknown prayer name does not break', not pg.errs and 'حان وقت الصلاة' in await pg.evaluate("document.getElementById('app').innerText")); await c.close()
        # a new day starts the counters again
        c,pg=await ctx(b, {'prefs':{},'adhk':{'day':'2020-01-01','m':{'3':3},'e':{}}}); await pg.goto(U+'#/d/m'); await pg.wait_for_timeout(800)
        ok('a new day resets the counters', await pg.evaluate("document.querySelectorAll('.dh.ok').length")==0); await c.close()
        # automatic place
        c,pg=await ctx(b, {'prefs':{}}, timezone_id='Asia/Riyadh', geolocation={'latitude':21.5433,'longitude':39.1728}, permissions=['geolocation']); await pg.goto(U); await pg.wait_for_timeout(800)
        await pg.click('#locBtn'); await pg.click('#lGeo'); await pg.wait_for_timeout(900); st=await pg.evaluate(LS)
        ok('automatic place: Jeddah recognised, kept to two decimals', st.get('loc')=={'lat':21.54,'lon':39.17,'name':'جدة'}, st.get('loc')); await c.close()
        c,pg=await ctx(b, {'prefs':{}}, timezone_id='Africa/Cairo'); await pg.goto(U); await pg.wait_for_timeout(800); await pg.click('#locBtn')
        ok('Cairo time zone → الهيئة المصرية', 'المصرية' in await pg.evaluate("document.querySelector('#lMethod option').textContent")); await c.close()
        c,pg=await ctx(b, {'prefs':{}}, timezone_id='Asia/Riyadh', permissions=[]); await pg.goto(U); await pg.wait_for_timeout(800); await pg.click('#locBtn'); await pg.click('#lGeo'); await pg.wait_for_timeout(800)
        ok('place refused → stays usable with the city list', not pg.errs and await pg.evaluate("!!document.getElementById('lCity')")); await c.close()
        for i,sx in enumerate(['{"loc":"x","adhk":5,"method":"zzz","prefs":{"nPray":"yes"}}','{"loc":{"lat":999,"lon":1},"adhk":{"day":"d","m":"q","e":{"a":-1,"2":5000}}}']):
            c,pg=await ctx(b, sx)
            for hsh in ['','#/d/m','#/d/e','#/adhan/fajr']: await pg.goto(U+hsh); await pg.reload(); await pg.wait_for_timeout(600)
            ok(f'damaged saved state #{i} does not break the new screens', not pg.errs, pg.errs[:2]); await c.close()
        await b.close()
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
