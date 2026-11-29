import json
import sys
H=json.load(open(sys.argv[1]))
names={1:'الفاتحة',2:'البقرة',99:'الزلزلة',69:'الحاقة',44:'الدخان',37:'الصافات',8:'الأنفال'}
basmala=H['fatiha']['ayahs'][0]['t']
def part(k, bas):
    v=H[k]; return {"s":v['surah'],"sname":names[v['surah']],"from":v["from"],"to":v["to"],"total":v["count"],"basmala":bas,"ayahs":[[a['n'],a['t']] for a in v['ayahs']]}
pages=[
 {"id":"tahrij","kind":"dhikr","title":"التحريج","short":"التحريج",
  "text":"دخلت على جسدي بلا إله إلا الله، أناشد كل من سكن جسدي من الشياطين ومن السحر والحسد والعين ترك جسدي طاعةً لله ولرسوله ﷺ، لا تؤذوني ولا أؤذيكم"},
 {"id":"tahseen","kind":"dhikr","title":"التحصين","short":"التحصين",
  "text":"تحصنت بلا إله إلا الله، تحصنت برب الفلق من شر ما خلق"},
 {"id":"fatiha","kind":"quran","title":"سورة الفاتحة","short":"الفاتحة","parts":[part('fatiha',False)]},
 {"id":"baqarah","kind":"quran","title":"سورة البقرة","short":"سورة البقرة","sub":"أولها (1 – 5) · آية الكرسي · خواتيمها (285 – 286)",
  "parts":[dict(part('baqarah1',True),label="أوائل السورة · الآيات 1 – 5"),dict(part('kursi',False),label="آية الكرسي · الآية 255"),dict(part('baqarah2',False),label="خواتيم السورة · الآيتان 285 – 286")]},
 {"id":"zalzalah","kind":"quran","title":"سورة الزلزلة","short":"سورة الزلزلة","parts":[part('zalzalah',True)]},
 {"id":"haqqah","kind":"quran","title":"سورة الحاقة","short":"سورة الحاقة","parts":[part('haqqah',True)]},
 {"id":"dukhan","kind":"quran","title":"سورة الدخان","short":"سورة الدخان","parts":[part('dukhan',True)]},
 {"id":"saffat","kind":"quran","title":"سورة الصافات","short":"سورة الصافات","parts":[part('saffat',True)]},
 {"id":"anfal","kind":"quran","title":"سورة الأنفال","short":"سورة الأنفال","parts":[part('anfal',True)]},
]
doc={"basmala":basmala,"pages":pages,
 "source":"نص القرآن: مصحف المدينة برواية حفص (مجمع الملك فهد لطباعة المصحف الشريف، الإصدار 3.0) عبر مجموعة بيانات quran-text (CC BY 4.0)، ومطابَق آيةً آية مع نص موسوعة القرآن الكريم (QuranEnc) ونص Tanzil."}
open(sys.argv[2],'w').write(json.dumps(doc,ensure_ascii=False,separators=(',',':')))
print(sum(len(a['ayahs']) for p in pages if p['kind']=='quran' for a in p['parts']), 'ayahs;', len(pages),'pages')

# ---- الزهراوان (البقرة وآل عمران): 7 daily parts, each starting at a quarter-hizb mark (۞) or at the start of a surah ----
PARTS = 7
names.update({3: 'آل عمران'})
seq = [(H[k]['surah'], a['n'], a['t']) for k in ('z_baqarah', 'z_imran') for a in H[k]['ayahs']]
cuts = [i for i, (s_, n_, t_) in enumerate(seq) if i == 0 or n_ == 1 or t_.startswith('۞')]   # allowed starts
size = [len(t_) for _, _, t_ in seq]
pre = [0]
for x in size: pre.append(pre[-1] + x)
target = pre[-1] / PARTS
ends = cuts[1:] + [len(seq)]
# dynamic programming: choose PARTS-1 cuts minimising the squared deviation from equal length
INF = float('inf'); best = {(0, 0): (0, None)}
for k in range(1, PARTS + 1):
    for j, e in enumerate(ends):
        cand = (INF, None)
        for i, c in enumerate([0] + ends[:j]):
            prev = best.get((k - 1, c))
            if prev is None: continue
            cost = prev[0] + (pre[e] - pre[c] - target) ** 2
            if cost < cand[0]: cand = (cost, c)
        if cand[1] is not None: best[(k, e)] = cand
bounds = [len(seq)]
for k in range(PARTS, 0, -1): bounds.append(best[(k, bounds[-1])][1])
bounds.reverse()
ordn = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن']
zparts = []
for k in range(PARTS):
    chunk = seq[bounds[k]:bounds[k + 1]]; secs = []
    for s_, n_, t_ in chunk:
        if not secs or secs[-1]['s'] != s_:
            key = 'z_baqarah' if s_ == 2 else 'z_imran'
            secs.append({"s": s_, "sname": names[s_], "from": n_, "to": n_, "total": H[key]['count'], "basmala": n_ == 1, "ayahs": []})
        secs[-1]['to'] = n_; secs[-1]['ayahs'].append([n_, t_])
    rng = ' · '.join(f"{x['sname']} {x['from']} – {x['to']}" for x in secs)
    zparts.append({"id": f"z{k + 1}", "kind": "quran", "title": f"القسم {ordn[k]}", "short": f"القسم {ordn[k]}", "sub": rng, "parts": secs})
    print(f"part {k + 1}: {rng}  ({len(chunk)} ayahs, {sum(len(t_) for _, _, t_ in chunk)} chars)")
assert sum(len(x['ayahs']) for p in zparts for x in p['parts']) == 486
zdoc = {"basmala": basmala, "pages": zparts, "source": doc["source"]}
open(sys.argv[3], 'w').write(json.dumps(zdoc, ensure_ascii=False, separators=(',', ':')))
