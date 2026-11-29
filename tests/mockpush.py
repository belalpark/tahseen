# local stand-in for a browser push service: POST /p/<name>?d=<delay ms>&s=<status>[,<status on later calls>]
import asyncio, json
from aiohttp import web
hits={}
async def push(req):
    name=req.match_info['name']; d=int(req.query.get('d','0')); st=[int(x) for x in req.query.get('s','201').split(',')]
    n=hits.get(name,0); hits[name]=n+1
    await asyncio.sleep(d/1000)
    return web.Response(status=st[min(n,len(st)-1)])
async def stats(req): return web.json_response(hits)
async def reset(req): hits.clear(); return web.json_response({})
app=web.Application(); app.add_routes([web.post('/p/{name}',push), web.get('/stats',stats), web.post('/reset',reset)])
web.run_app(app, port=8790, print=None)
