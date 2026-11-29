import asyncio, aiohttp, base64, os, random, time, json, sys
API='http://localhost:8787'; MOCK='http://localhost:8790'; H={'Origin':'http://localhost:8123','Content-Type':'application/json'}
b64=lambda n: base64.urlsafe_b64encode(os.urandom(n)).decode().rstrip('=')
def p256():   # a valid uncompressed P-256 point is needed for encryption: generate real keys
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives import serialization as s
    k=ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(s.Encoding.X962, s.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(k).decode().rstrip('=')
def dev(name, d=0, s='201'): return {'endpoint':f'{MOCK}/p/{name}?d={d}&s={s}','keys':{'p256dh':p256(),'auth':b64(16)}}
now=time.gmtime(); TZ=((11-now.tm_hour)*60); TZ = TZ-1440 if TZ>14*60 else TZ+1440 if TZ<-12*60 else TZ   # local hour 11 → الرقية reminder is due now
R=[]; bad5=[]
def ok(n,c,i=''): R.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)))
async def call(s, path, body=None):
    async with (s.post(API+path, data=json.dumps(body), headers=H) if body is not None else s.get(API+path)) as r:
        if r.status>=500 and r.status not in (502,503): bad5.append((path,r.status))
        try: return r.status, await r.json()
        except Exception: bad5.append((path,r.status,'not json')); return r.status, {}
async def sub(s, d, **kw): return await call(s,'/subscribe',{'subscription':d,'device':'t','tz':TZ,**kw})
async def unsub(s, d): return await call(s,'/unsubscribe',{'subscription':d})
async def round_(s, wait=True):
    async with s.get(API+'/__scheduled?cron=0+*+*+*+*') as r: await r.text()
    if wait:
        for _ in range(200):
            await asyncio.sleep(0.25); st=(await call(s,'/'))[1]
            if st.get('lastRound') and st['lastRound'].get('finished'): return st
    return (await call(s,'/'))[1]
async def clean(s, devs):
    await asyncio.gather(*[unsub(s,d) for d in devs]); await s.post(MOCK+'/reset')
async def main():
    async with aiohttp.ClientSession() as s:
        st=(await call(s,'/'))[1]; assert st['devices']==0, st
        # 1. unsubscribe while a reminder to that device is on its way
        x=dev('x',1500,'410'); await sub(s,x)
        t=asyncio.create_task(round_(s)); await asyncio.sleep(0.6); await unsub(s,x); await t
        st=(await call(s,'/'))[1]; ok('1 device that unsubscribed during a round stays removed', st['devices']==0, st); await clean(s,[x])
        # 2. change of choices while a reminder is on its way must not be overwritten by the round
        x=dev('y',1500,'410'); await sub(s,x,topics={'ruq':True,'zah':False})
        t=asyncio.create_task(round_(s)); await asyncio.sleep(0.6); await sub(s,x,topics={'ruq':True,'zah':True}); await t
        st=(await call(s,'/'))[1]; ok('2 choice changed during a round is kept', st['zahDevices']==1 and st['devices']==1, st); await clean(s,[x])
        # 3. two-strike removal, and recovery after a false alarm
        g=dev('gone',0,'410'); f=dev('flaky',0,'410,201,201'); h=dev('fine',0,'201'); await asyncio.gather(sub(s,g),sub(s,f),sub(s,h))
        a=await round_(s); b=await round_(s); c=await round_(s)
        ok('3 gone twice → removed; one false alarm → kept', c['devices']==2 and b['lastRound']['removed']==1 and a['lastRound']['suspect']==2 and c['lastRound']['sent']==2 and c['lastRound']['removed']==0, [a['lastRound'],b['lastRound'],c['lastRound'],c['devices']]); await clean(s,[g,f,h])
        # 4. 20 devices hammering the server while rounds run
        rnd=random.Random(7); N=20; devs=[dev(f'u{i}',rnd.choice([0,0,30,120,400]),rnd.choice(['201','201','410,201','410,410,201','500,201'])) for i in range(N)]; final={}
        async def user(i):
            d=devs[i]; r=random.Random(100+i)
            for k in range(30):
                op=r.random()
                if op<0.55: await sub(s,d,topics={'ruq':r.random()<.8,'zah':r.random()<.5},zah={'day':time.strftime('%Y-%m-%d'),'count':r.randint(0,7)})
                elif op<0.75: await unsub(s,d)
                elif op<0.9: await call(s,'/test',{'subscription':d})
                else: await call(s,'/')
                if r.random()<0.3: await asyncio.sleep(r.random()*0.05)
            if i%2: await unsub(s,d); final[i]=None
            else: z=(i%4==0); await sub(s,d,topics={'ruq':True,'zah':z}); final[i]=z
        async def rounds():
            for _ in range(6): await round_(s, wait=False); await asyncio.sleep(0.35)
        t0=time.time(); await asyncio.gather(rounds(), *[user(i) for i in range(N)]); dt=time.time()-t0
        await round_(s); await round_(s); await round_(s); st=await round_(s)
        want=sum(1 for v in final.values() if v is not None); wz=sum(1 for v in final.values() if v)
        ok(f'4 {N} devices × 30 fast requests ({dt:.1f}s): final list is exactly the devices still subscribed', st['devices']==want and st['zahDevices']==wz, [st, want, wz])
        ok('4 last round reached every remaining device, none failed or dropped', st['lastRound']['sent']==want and st['lastRound']['failed']==0 and st['lastRound']['removed']==0 and st['lastRound'].get('suspect',0)==0, st['lastRound'])
        # 5. junk and oversized requests are refused cleanly
        j=[await call(s,'/subscribe',{'subscription':{'endpoint':'https://evil.example/x','keys':{'p256dh':p256(),'auth':b64(16)}}}), await call(s,'/subscribe',{'x':'y'*5000}), await call(s,'/subscribe',{'subscription':None}), await call(s,'/test',{'subscription':dev('nobody')})]
        ok('5 bad requests get 4xx, not a crash', [x[0] for x in j]==[400,413,400,404], [x[0] for x in j])
        async with s.post(API+'/subscribe', data='{"subscription":', headers=H) as r: ok('5 broken JSON → 400', r.status==400, r.status)
        async with s.post(API+'/subscribe', data=json.dumps({'subscription':devs[0]}), headers={'Origin':'https://other.example','Content-Type':'application/json'}) as r: ok('5 other site → 403', r.status==403, r.status)
        await clean(s,devs); st=(await call(s,'/'))[1]
        ok('no unexpected server errors', not bad5, bad5[:5]); ok('server left clean', st['devices']==0, st)
    print(f'\n{sum(R)}/{len(R)} passed')
asyncio.run(main())
