# timed reminders (prayers, adhkar) on the local worker: python3 tests/server_timed.py
import asyncio, aiohttp, base64, os, json, subprocess, time
API='http://localhost:8787'; MOCK='http://localhost:8790'; H={'Origin':'http://localhost:8123','Content-Type':'application/json'}
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def p256():
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives import serialization as s
    k=ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(s.Encoding.X962, s.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(k).decode().rstrip('=')
b64=lambda n: base64.urlsafe_b64encode(os.urandom(n)).decode().rstrip('=')
def dev(name, s='201'): return {'endpoint':f'{MOCK}/p/{name}?s={s}','keys':{'p256dh':p256(),'auth':b64(16)}}
def expected(lat, lon, method, hours=36):   # the same library, run outside the worker: [[minute, name], ...] from now
    js=f"""import * as A from '{ROOT}/worker/src/adhan.js';
const now=Date.now(), out=[]; for (let o=-1;o<=2;o++) {{ const d=new Date(now+o*864e5); const t=new A.PrayerTimes(new A.Coordinates({lat},{lon}), new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),12)), A.CalculationMethod.{method}());
for (const k of ['fajr','sunrise','dhuhr','asr','maghrib','isha']) {{ const ms=t[k].getTime(); if (ms>now && ms<=now+{hours}*36e5) out.push([Math.floor(ms/60000),k]); }} }}
out.sort((a,b)=>a[0]-b[0]); console.log(JSON.stringify(out));"""
    open('/tmp/_exp.mjs','w').write(js); return json.loads(subprocess.check_output(['node','/tmp/_exp.mjs']))
R=[]
def ok(n,c,i=''): R.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)))
async def main():
    async with aiohttp.ClientSession() as s:
        async def call(path, body=None):
            async with (s.post(API+path, data=json.dumps(body), headers=H) if body is not None else s.get(API+path)) as r: return r.status, await r.json()
        async def hits():
            async with s.get(MOCK+'/stats') as r: return await r.json()
        async def tick(minute, wait=1.2):
            await call(f'/__tick?t={minute*60000+5000}'); await asyncio.sleep(wait)
        sub=lambda d,**kw: call('/subscribe',{'subscription':d,'device':'t','tz':180,**kw})
        st=(await call('/'))[1]; assert st['devices']==0 and st['planned']==0, st
        await s.post(MOCK+'/reset')
        RUH={'lat':24.7136,'lon':46.6753}; ex=expected(24.71,46.68,'UmmAlQura'); pr=[e for e in ex if e[1]!='sunrise']; sr=[e for e in ex if e[1]=='sunrise']; mg=[e for e in ex if e[1]=='maghrib']
        a=dev('a'); r=await sub(a,topics={'ruq':False,'zah':False,'pray':True,'adhk':True},loc=RUH,method='UmmAlQura')
        st=(await call('/'))[1]; ok('1 planned = five prayers + sunrise for the next 36 h', r[0]==200 and st['planned']==len(ex) and st['prayerDevices']==1 and st['adhkarDevices']==1, [st['planned'],len(ex),ex[:3]])
        m0,name=ex[0]
        await tick(m0-1); h=await hits(); ok('2 nothing is sent a minute early', h.get('a',0)==0, h)
        await tick(m0); h=await hits(); ok(f'3 the next event ({name}) is sent at its minute', h.get('a',0)==1, h)
        await tick(m0); await tick(m0+1); h=await hits(); ok('4 it is never sent twice', h.get('a',0)==1, h)
        m1=ex[1][0]; await tick(m1+11); h=await hits(); st=(await call('/'))[1]; ok('5 an event more than 10 minutes late is dropped, not sent', h.get('a',0)==1 and st['planned']==len(ex)-2, [h, st['planned']])
        # choices changed: only adhkar → sunrise and sunset remain
        await sub(a,topics={'pray':False,'adhk':True}); st=(await call('/'))[1]; ex2=expected(24.71,46.68,'UmmAlQura')
        want=len([e for e in ex2 if e[1] in ('sunrise','maghrib')]); ok('6 prayers off: only sunrise and sunset stay planned', st['planned']==want and st['prayerDevices']==0, [st['planned'],want])
        await sub(a,topics={'pray':False,'adhk':False}); st=(await call('/'))[1]; ok('7 both off: nothing planned', st['planned']==0, st['planned'])
        await sub(a,topics={'pray':True,'adhk':False}); await call('/unsubscribe',{'subscription':a}); st=(await call('/'))[1]; ok('8 unsubscribe clears the plan', st['planned']==0 and st['devices']==0, st)
        # a device without a place gets no timed reminders; a wrong place is refused
        b=dev('b'); await sub(b,topics={'pray':True,'adhk':True}); st=(await call('/'))[1]; ok('9 no place → nothing planned', st['planned']==0 and st['prayerDevices']==0, st)
        await sub(b,topics={'pray':True},loc={'lat':'x','lon':999}); st=(await call('/'))[1]; ok('9 bad place ignored', st['planned']==0, st); await call('/unsubscribe',{'subscription':b})
        # 60 phones in the same city: all served at the same minute, in batches
        await s.post(MOCK+'/reset'); many=[dev(f'm{i}') for i in range(60)]
        await asyncio.gather(*[sub(d,topics={'ruq':False,'pray':True,'adhk':False},loc=RUH,method='UmmAlQura') for d in many])
        ex=expected(24.71,46.68,'UmmAlQura'); pm=[e for e in ex if e[1]!='sunrise'][0][0]
        await tick(pm, wait=4); h=await hits(); n=sum(1 for i in range(60) if h.get(f'm{i}',0)==1)
        ok('10 sixty phones due at the same minute all get it once', n==60 and sum(h.values())==60, [n,sum(h.values())])
        # the hourly round still runs beside the timed ones
        c=dev('c'); await sub(c,topics={'ruq':True},tz=((11-time.gmtime().tm_hour)*60+1440+720)%1440-720)
        await call('/__round'); await asyncio.sleep(2.5); h=await hits(); ok('11 hourly الرقية reminder still sent', h.get('c',0)==1, h.get('c'))
        # a subscription the push service reports gone twice is removed with its plan
        g=dev('g','410'); await sub(g,topics={'ruq':False,'pray':True},loc=RUH,method='UmmAlQura'); ex=expected(24.71,46.68,'UmmAlQura'); p=[e[0] for e in ex if e[1]!='sunrise']
        before=(await call('/'))[1]['devices']; await tick(p[0]); await tick(p[1]); st=(await call('/'))[1]; ok('12 gone twice → removed', st['devices']==before-1, [before, st['devices']])
        await asyncio.gather(*[call('/unsubscribe',{'subscription':d}) for d in many+[c,g]]); st=(await call('/'))[1]; ok('server left clean', st['devices']==0 and st['planned']==0, st)
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
