import asyncio, json, shutil, sys, urllib.request
from playwright.async_api import async_playwright
U='http://localhost:8123/'
def status(): return json.load(urllib.request.urlopen('http://localhost:8787/'))
R=[]
def ok(n,c,i=''): R.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)))
async def main():
    shutil.rmtree('/tmp/prof_e2e', ignore_errors=True)
    async with async_playwright() as p:
        c=await p.chromium.launch_persistent_context('/tmp/prof_e2e', channel='chromium', headless=True, viewport={'width':400,'height':820}, permissions=['notifications'])
        pg=c.pages[0] if c.pages else await c.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)[:200]))
        subs=[]; delay={'next':0}
        async def h(route):
            d=delay['next']; delay['next']=0; subs.append(json.loads(route.request.post_data)['topics'])
            if d: await asyncio.sleep(d)
            await route.continue_()
        await c.route('**/subscribe', h)
        await pg.goto(U); await pg.wait_for_timeout(2500)
        await pg.evaluate("document.querySelector('#gear, [data-open-sheet], .icon-btn[aria-label*=\"عدادات\"]').click()"); await pg.wait_for_timeout(300)
        await pg.click('#pushBtn'); await pg.wait_for_selector('#pOn', timeout=15000)
        await pg.evaluate("()=>{const b=document.getElementById('pOn'); b.click(); b.click();}")
        try: await pg.wait_for_selector('#pTest', timeout=30000)
        except Exception as e: print('enable failed:', await pg.evaluate("document.getElementById('modal').innerText.slice(0,200)"), await pg.evaluate("document.getElementById('toast').innerText")); await c.close(); return
        await pg.wait_for_timeout(1500)
        ok('double tap on «تفعيل الإشعارات» registers once', len(subs)==1 and status()['devices']==1, [len(subs), status()['devices']])
        async def taps(n):
            delay['next']=1.5
            for _ in range(n): await pg.click('#nZah'); await pg.wait_for_timeout(60)
            await pg.wait_for_timeout(3500)
        await taps(1); await taps(2); st=status(); ok('fast off/on of الزهراوان ends ON at the server', st['zahDevices']==1, [st['zahDevices'], subs[-3:]])
        await taps(1); await taps(2); st=status(); ok('fast on/off ends OFF at the server', st['zahDevices']==0, [st['zahDevices'], subs[-3:]])
        await taps(4); st=status(); ok('four fast taps: server matches the switch', st['zahDevices']==(1 if await pg.evaluate("document.getElementById('nZah').checked") else 0), st['zahDevices'])
        delay['next']=1.5; await pg.click('#nZah'); await pg.wait_for_timeout(100); await pg.click('#pOff'); await pg.wait_for_timeout(4000)
        st=status(); ok('«إيقاف» right after a change leaves no device at the server', st['devices']==0, st['devices'])
        ok('no page errors', not errs, errs[:2]); await c.close()
    print(f'{sum(R)}/{len(R)} passed')
asyncio.run(main())
