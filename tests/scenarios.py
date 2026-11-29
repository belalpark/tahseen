import asyncio, json, sys, time
from playwright.async_api import async_playwright
U='http://localhost:8123/'
LS="JSON.parse(localStorage.getItem('tahseen.v2')||'null')"
R=[]
def ok(name, cond, info=''): R.append((name, bool(cond), info)); print(('PASS ' if cond else 'FAIL ')+name+(' — '+str(info) if info and not cond else ''))
async def ctx(b, state=None, w=390, h=800):
    c=await b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=True,service_workers='block',
        user_agent='Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36')
    pg=await c.new_page(); pg.errs=[]
    pg.on('pageerror',lambda e: pg.errs.append(str(e)[:200]))
    if state is not None:
        await pg.goto(U+'manifest.webmanifest'); await pg.evaluate("s=>localStorage.setItem('tahseen.v2', s)", state if isinstance(state,str) else json.dumps(state))
    return c,pg
def sess(ms=300000, page=8): return {'prefs':{}, 'session':{'started':int(time.time()*1000)-ms,'activeMs':ms,'page':page,'scroll':{},'ayah':{},'done':[],'order':['tahrij','tahseen','fatiha','baqarah','zalzalah','haqqah','dukhan','saffat','anfal']}, 'history':{}, 'total':0}
async def end(pg): await pg.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)"); await pg.wait_for_timeout(350)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        # A: double tap «إتمام الرقية»
        c,pg=await ctx(b, sess()); await pg.goto(U+'#/p/9'); await pg.wait_for_timeout(700); await end(pg)
        await pg.evaluate("()=>{const b=document.getElementById('nextBtn'); b.click(); b.click();}"); await pg.wait_for_timeout(600)
        st=await pg.evaluate(LS); ok('A double tap finish: lands on the done page', await pg.evaluate("location.hash")=='#/done', await pg.evaluate("location.hash")); ok('A counted exactly once', st['total']==1, st['total'])
        # C: back button after finishing must not start a phantom session
        await pg.go_back(); await pg.wait_for_timeout(600); st=await pg.evaluate(LS)
        ok('C back after finishing: no phantom session', not st.get('session'), [await pg.evaluate("location.hash"), bool(st.get('session'))])
        await pg.goto(U); await pg.wait_for_timeout(600)
        ok('C reopening the app shows home, not a resumed reader', await pg.evaluate("location.hash") in ('','#/'), await pg.evaluate("location.hash")); await c.close()
        # B: double tap «أنجزت»
        c,pg=await ctx(b, {'prefs':{}}); await pg.goto(U+'#/z/1'); await pg.wait_for_timeout(1200); await end(pg)
        await pg.evaluate("()=>{const b=document.getElementById('nextBtn'); b.click(); b.click();}"); await pg.wait_for_timeout(900)
        st=await pg.evaluate(LS); ok('B double tap done-part: lands on zdone', await pg.evaluate("location.hash")=='#/zdone', await pg.evaluate("location.hash")); ok('B part recorded once', st['zah']['done']==[0], st['zah']['done'])
        await pg.go_back(); await pg.wait_for_timeout(600); ok('B back after done-part does not reopen the finished part reader', not (await pg.evaluate("location.hash")).startswith('#/z/'), await pg.evaluate("location.hash")); await c.close()
        # D: two tabs — the second must not erase what the first recorded
        c,pg=await ctx(b, sess()); await pg.goto(U+'#/p/9'); await pg.wait_for_timeout(700)
        pg2=await c.new_page(); await pg2.goto(U+'#/p/2'); await pg2.wait_for_timeout(700)
        await end(pg); await pg.click('#nextBtn'); await pg.wait_for_timeout(500)
        await pg2.bring_to_front(); await pg2.wait_for_timeout(300)
        ok('D other tab leaves the finished reading', await pg2.evaluate("location.hash") in ('','#/'), await pg2.evaluate("location.hash"))
        await pg2.evaluate("location.hash='#/p/2'"); await pg2.wait_for_timeout(400); await pg2.click('#zIn'); await pg2.wait_for_timeout(900); await pg2.evaluate("window.dispatchEvent(new Event('pagehide'))")
        st=await pg2.evaluate(LS); ok('D two tabs: finished count survives the other tab saving', st['total']==1, [st['total'], bool(st.get('session'))])
        ok('D second tab keeps its own change (zoom)', abs(st['prefs'].get('fs',1)-1.1)<0.01, st['prefs'].get('fs')); await c.close()
        # E: navigation while a sheet / modal is open
        c,pg=await ctx(b, sess(60000)); await pg.goto(U+'#/p/9'); await pg.wait_for_timeout(700)
        await pg.click('#gear'); await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(300)
        ok('E settings sheet closes when the view changes', await pg.evaluate("document.getElementById('sheet').hidden"))
        await pg.goto(U+'#/p/9'); await pg.wait_for_timeout(700); await pg.reload(); await pg.wait_for_timeout(700); await end(pg); await pg.click('#nextBtn'); await pg.wait_for_timeout(200)
        ok('E short session asks before ending', not await pg.evaluate("document.getElementById('modal').hidden"))
        await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(300)
        ok('E confirm dialog closes when the view changes', await pg.evaluate("document.getElementById('modal').hidden")); await c.close()
        # G: a stray tap moves the stop mark → «تراجع» brings it back
        c,pg=await ctx(b, sess(60000,2)); await pg.goto(U+'#/p/3'); await pg.wait_for_timeout(700)
        ay=await pg.evaluate("[...document.querySelectorAll('#stage .ayah')].slice(0,6).map(e=>e.dataset.q)")
        await pg.evaluate("q=>document.querySelector(`#stage [data-q='${q}']`).click()", ay[1]); await pg.wait_for_timeout(200)
        await pg.evaluate("q=>document.querySelector(`#stage [data-q='${q}']`).click()", ay[4]); await pg.wait_for_timeout(200)
        st=await pg.evaluate(LS); ok('G mark moved by the second tap', str(st['session']['mark']['q'])==ay[4])
        await pg.click('.toast-act'); await pg.wait_for_timeout(200); st=await pg.evaluate(LS)
        ok('G undo restores the previous mark', st['session']['mark'] and str(st['session']['mark']['q'])==ay[1] and await pg.evaluate("document.querySelectorAll('#stage .mark').length")==1, st['session'].get('mark'))
        await pg.evaluate("q=>document.querySelector(`#stage [data-q='${q}']`).click()", ay[1]); await pg.wait_for_timeout(200); await pg.click('.toast-act'); await pg.wait_for_timeout(200); st=await pg.evaluate(LS)
        ok('G undo after removing the mark puts it back', st['session']['mark'] and str(st['session']['mark']['q'])==ay[1]); await c.close()
        # I: a page opened by mistake and left at once is not shown as a reading in progress
        c,pg=await ctx(b, {'prefs':{}}); await pg.goto(U); await pg.wait_for_timeout(600); await pg.evaluate("location.hash='#/p/4'"); await pg.wait_for_timeout(300); await pg.go_back(); await pg.wait_for_timeout(400)
        st=await pg.evaluate(LS); ok('I stray open leaves no session', not st.get('session')); await c.close()
        # J: fast page turns (10 quick taps on «التالي») never skip beyond bounds or break
        c,pg=await ctx(b, sess(60000,0)); await pg.goto(U+'#/p/1'); await pg.wait_for_timeout(700)
        for k in range(12): await pg.evaluate("document.getElementById('nextBtn').click()"); await pg.wait_for_timeout(60)
        await pg.wait_for_timeout(500); hs=await pg.evaluate("location.hash"); ok('J rapid next taps stay in range', hs.startswith('#/p/') and 1<=int(hs[4:])<=9 and not pg.errs, [hs, pg.errs[:1]])
        n=await pg.evaluate("history.length"); await pg.go_back(); await pg.wait_for_timeout(400)
        ok('J back from the reader leaves it in one step', not (await pg.evaluate("location.href")).count('#/p/'), await pg.evaluate("location.href")); await c.close()
        # K: midnight passes while a part is open
        c,pg=await ctx(b, {'prefs':{}}); await pg.clock.install(time=__import__('datetime').datetime(2026,11,29,23,58,0)); await pg.goto(U+'#/z/2'); await pg.wait_for_timeout(1200)
        await pg.evaluate("document.querySelector('#stage .ayah').click()"); await pg.clock.fast_forward(5*60*1000); await pg.clock.run_for(2000); await end(pg)
        await pg.evaluate("document.getElementById('nextBtn').click()"); await pg.wait_for_timeout(500); st=await pg.evaluate(LS)
        ok('K part finished after midnight is recorded without error', not pg.errs and await pg.evaluate("location.hash")=='#/zdone' and st['zah']['done']==[1] and st['zah']['day']=='2026-11-30', [pg.errs[:1], await pg.evaluate("location.hash"), st.get('zah',{}).get('done'), st.get('zah',{}).get('day')]); await c.close()
        # L: connection lost while opening الزهراوان, then «رجوع» and retry
        c,pg=await ctx(b, {'prefs':{}}); await c.route('**/data/zahrawayn.json', lambda r: r.abort()); await pg.goto(U); await pg.wait_for_timeout(700)
        await pg.evaluate("location.hash='#/z/3'"); await pg.wait_for_timeout(600)
        ok('L offline: a clear message instead of a stuck screen', 'تعذّر' in await pg.evaluate("document.getElementById('app').innerText") and not pg.errs, pg.errs[:1])
        await c.unroute('**/data/zahrawayn.json'); await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(300); await pg.evaluate("location.hash='#/z/3'"); await pg.wait_for_timeout(900)
        ok('L works again once the connection is back', await pg.evaluate("!!document.querySelector('.pager')")); await c.close()
        # H: damaged or old-shaped saved state
        bad=[ '{"prefs":null,"session":{"page":3},"history":null,"total":"x"}', '{"session":{"page":99,"activeMs":-5,"done":"no","mark":{"page":44,"q":"zz"}},"zah":{"day":1,"done":[9,1,1,"a"],"page":50,"mark":7,"days":[]},"prefs":{"fs":"big","theme":7,"mode":"sing","repeat":0}}', '[]', '"hello"', '{"prefs":{"fs":50},"history":{"2026-11-29":{"count":-3},"bad":5},"total":7,"zah":"x","session":"y","push":"p"}', '{bad json' ]
        for i,s in enumerate(bad):
            c,pg=await ctx(b, s)
            for hsh in ['', '#/p/9', '#/z', '#/z/3', '#/done']:
                await pg.goto(U+hsh); await pg.reload(); await pg.wait_for_timeout(900 if 'z' in hsh else 500)
                await pg.evaluate("()=>{const b=document.getElementById('nextBtn'); if(b) b.click(); const a=document.querySelector('#stage .ayah'); if(a) a.click();}"); await pg.wait_for_timeout(300)
            empty=await pg.evaluate("!document.getElementById('app').children.length || !!document.querySelector('.splash')")
            ok(f'H damaged state #{i}: app still works', not pg.errs and not empty, pg.errs[:2] or 'blank'); await c.close()
        await b.close()
    f=[r for r in R if not r[1]]; print(f'\n{len(R)-len(f)}/{len(R)} passed')
asyncio.run(main())
