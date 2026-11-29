import asyncio, json, random, sys, time
from playwright.async_api import async_playwright
U='http://localhost:8123/'
USERS=int(sys.argv[1]) if len(sys.argv)>1 else 20
STEPS=int(sys.argv[2]) if len(sys.argv)>2 else 90
SEED=int(sys.argv[3]) if len(sys.argv)>3 else 1
LS="JSON.parse(localStorage.getItem('tahseen.v2')||'null')"
INV = """() => {
  const out = [];
  let s; try { s = JSON.parse(localStorage.getItem('tahseen.v2') || 'null'); } catch (e) { return ['state is not JSON']; }
  const app = document.getElementById('app');
  if (!app || !app.children.length) out.push('empty app');
  if (app && app.querySelector('.splash')) out.push('splash');
  if (document.querySelectorAll('#stage .mark').length > 1) out.push('more than one stop mark in page');
  const h = location.hash;
  if (/^#\\/(p|z)\\/\\d+/.test(h) && !document.querySelector('.pager') && !app.querySelector('.splash')) out.push('reader route without pager: ' + h + ' :: ' + app.innerHTML.slice(0,160).replace(/\\s+/g,' ') + ' :: pageIdx/DATA? modal=' + !document.getElementById('modal').hidden);
  if (!s) return out;
  const hist = s.history || {}; let sum = 0;
  for (const k in hist) { const c = hist[k].count; if (!Number.isInteger(c) || c < 0) out.push('bad history count'); sum += c; }
  if ((s.total || 0) !== sum) out.push('total ' + s.total + ' != history sum ' + sum);
  if (s.session) { const x = s.session;
    if (!(x.page >= 0 && x.page < 9)) out.push('session.page out of range ' + x.page);
    if (!(x.activeMs >= 0)) out.push('bad activeMs');
    if (x.mark && !(x.mark.page >= 0 && x.mark.page < 9)) out.push('mark page out of range');
    if (new Set(x.done).size !== x.done.length) out.push('duplicate done pages');
  }
  if (s.zah) { const z = s.zah;
    if (new Set(z.done).size !== z.done.length) out.push('zah duplicate done');
    if (z.done.some(k => !(k >= 0 && k < 7))) out.push('zah done out of range');
    if (!(z.page >= 0 && z.page < 7)) out.push('zah page out of range ' + z.page);
    if (z.mark && !(z.mark.page >= 0 && z.mark.page < 7)) out.push('zah mark out of range');
  }
  if (!(s.prefs.fs >= 0.7 && s.prefs.fs <= 1.8)) out.push('fs out of range ' + s.prefs.fs);
  const m = document.getElementById('modal'), mb = document.getElementById('modalBackdrop');
  if (m.hidden !== mb.hidden) out.push('modal/backdrop mismatch');
  return out;
}"""
async def user(browser, n, results):
    rnd=random.Random(SEED*1000+n)
    c=await browser.new_context(viewport={'width':rnd.choice([360,375,390,430]),'height':rnd.choice([640,740,812,932])},has_touch=True,is_mobile=True,
        user_agent='Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36', service_workers='block')
    pg=await c.new_page(); errs=[]; log=[]
    pg.on('pageerror',lambda e: errs.append(('PAGEERR',str(e)[:300],log[-4:])))
    pg.on('console',lambda m: errs.append(('console',m.text[:200],log[-4:])) if m.type=='error' and 'everyayah' not in m.text and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
    await pg.clock.install()
    await pg.goto(U, wait_until='domcontentloaded'); await pg.wait_for_timeout(600)
    cdp=await c.new_cdp_session(pg)
    async def touch(t, pts): await cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in enumerate(pts)]})
    async def act():
        r=rnd.random(); vw=pg.viewport_size['width']; vh=pg.viewport_size['height']
        if r<0.34:      # tap a random visible control
            els=await pg.evaluate("""() => [...document.querySelectorAll('button, a[href], .ayah, .switch, select, .zchips i, input[type=range]')].map((e,i)=>{const r=e.getBoundingClientRect(); return (r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&!e.closest('[hidden]')&&!(e.href&&!e.href.startsWith(location.origin)))?[i,r.left+r.width/2,r.top+Math.min(r.height/2,20),(e.id||e.className||e.tagName).toString().slice(0,24)]:null}).filter(Boolean)""")
            if els:
                e=rnd.choice(els); log.append('tap '+e[3]); await pg.touchscreen.tap(e[1],e[2])
                if rnd.random()<0.3: log.append('tap again'); await pg.touchscreen.tap(e[1],e[2])     # impatient double tap
        elif r<0.46:    # swipe
            y=rnd.randint(250,vh-150); a,b=(40,vw-40) if rnd.random()<0.6 else (vw-40,40); log.append(f'swipe {a}->{b}')
            await touch('touchStart',[(a,y)])
            for k in range(1,7): await touch('touchMove',[(a+(b-a)*k/6,y+rnd.randint(-4,4))])
            await touch('touchEnd',[])
        elif r<0.56:    # scroll
            log.append('scroll'); await pg.evaluate("y=>window.scrollBy(0,y)", rnd.choice([-900,-300,400,1200,5000,99999]))
        elif r<0.64:    # jump by address
            hsh=rnd.choice(['#/','#/p/1','#/p/3','#/p/9','#/p/0','#/p/99','#/p/x','#/z','#/z/1','#/z/5','#/z/7','#/z/8','#/zdone','#/done','#/start','#/nope','']); log.append('hash '+hsh)
            await pg.evaluate("h=>{location.hash=h}", hsh)
        elif r<0.70:    # back / forward
            d=rnd.choice(['back','back','forward']); log.append(d)
            try: await (pg.go_back(timeout=1500) if d=='back' else pg.go_forward(timeout=1500))
            except Exception: pass
            if not pg.url.startswith(U): await pg.goto(U, wait_until='domcontentloaded')
        elif r<0.75:    # reload / reopen
            log.append('reload'); await pg.goto(U+rnd.choice(['','','#/p/4','#/z/2']), wait_until='domcontentloaded'); await pg.reload(wait_until='domcontentloaded')
        elif r<0.80:    # pinch
            log.append('pinch'); y=rnd.randint(300,vh-200); d=rnd.choice([-12,14])
            await touch('touchStart',[(140,y),(240,y)])
            for k in range(1,6): await touch('touchMove',[(140-d*k,y),(240+d*k,y)])
            await touch('touchEnd',[])
        elif r<0.88:    # time passes (minutes)
            ms=rnd.choice([1000,20000,130000,260000]); log.append(f'time +{ms}'); await pg.clock.fast_forward(ms)
        elif r<0.93:    # hide / show the app
            log.append('hide/show'); await pg.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); }")
        else:           # keyboard
            k=rnd.choice(['ArrowLeft','ArrowRight','Escape',' ']); log.append('key '+k); await pg.keyboard.press(k)
    bad=[]
    for step in range(STEPS):
        try:
            await act(); await pg.clock.run_for(rnd.choice([0,30,250,500]))
            inv=await pg.evaluate(INV)
            if inv:
                await pg.wait_for_timeout(400); await pg.clock.run_for(50); inv=await pg.evaluate(INV)
                if inv==['splash']: await pg.wait_for_timeout(4000); await pg.clock.run_for(50); inv=await pg.evaluate(INV)   # only failures that persist count
            if inv: bad.append((step, inv, log[-5:]))
        except Exception as ex:
            msg=str(ex)[:160]
            if 'navigation' in msg or 'context was destroyed' in msg or 'Target' in msg: await pg.wait_for_timeout(150); continue
            bad.append((step,'EXC '+msg,log[-5:]))
    await pg.clock.run_for(1500); await pg.wait_for_timeout(500)
    final=await pg.evaluate(INV)
    st=await pg.evaluate(LS)
    results.append({'user':n,'errors':errs,'bad':bad,'final':final,'total':st and st.get('total'),'zah':st and st.get('zah',{}) and st['zah'].get('done')})
    await c.close()
async def main():
    t=time.time()
    async with async_playwright() as p:
        b=await p.chromium.launch()
        res=[]
        await asyncio.gather(*[user(b,n,res) for n in range(USERS)])
        await b.close()
    nerr=0; seen=set()
    for r in sorted(res,key=lambda x:x['user']):
        for e in r['errors']:
            key=e[1][:90]
            if key not in seen: seen.add(key); print('ERROR u%d %s: %s\n    after: %s'%(r['user'],e[0],e[1],e[2]))
            nerr+=1
        for bd in r['bad']:
            key=str(bd[1])[:90]
            if key not in seen: seen.add(key); print('INVARIANT u%d step %d: %s\n    after: %s'%(r['user'],bd[0],bd[1],bd[2]))
            nerr+=1
        if r['final']: print('FINAL u%d: %s'%(r['user'],r['final'])); nerr+=1
    print(f'{USERS} users x {STEPS} steps in {time.time()-t:.0f}s: {nerr} problems; ruqyah totals', [r['total'] for r in res], 'zah done', [len(r['zah'] or []) for r in res])
asyncio.run(main())
