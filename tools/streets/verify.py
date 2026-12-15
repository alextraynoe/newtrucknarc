import json,glob,math,re,csv,collections,sys,pickle
import numpy as np
from shapely.geometry import shape,Point,LineString
from shapely.strtree import STRtree
from shapely.ops import transform
LAT=40.73; KX=math.cos(math.radians(LAT))*111320; KY=110574
tr=lambda g: transform(lambda x,y,z=None:(x*KX,y*KY),g)
def nm(s):
    s=re.sub(r'\s+',' ',(s or '').upper()); s=re.sub(r'(\d+)(ST|ND|RD|TH)\b',r'\1',s)
    for a,b in(('WEST','W'),('EAST','E'),('NORTH','N'),('SOUTH','S'),('STREET','ST'),('AVENUE','AVE'),('BOULEVARD','BLVD'),('ROAD','RD'),('PLACE','PL'),('PARKWAY','PKWY'),('DRIVE','DR'),('LANE','LN'),('COURT','CT'),('TERRACE','TER')): s=re.sub(r'\b'+a+r'\b',b,s)
    return re.sub(r'[^A-Z0-9]','',s)
def hn(s):
    s=(s or '').strip().upper()
    m=re.match(r'^(\d+)-(\d+)',s)
    if m: return int(m.group(1))*100+int(m.group(2))
    m=re.match(r'^(\d+)',s); return int(m.group(1)) if m else None
# LION
segs=[]; byname=collections.defaultdict(list)
for f in sorted(glob.glob('pages/p_*.json')):
    for r in json.load(open(f)):
        g=r.get('the_geom')
        if not g or str(r.get('rw_type'))!='1' or not r.get('full_street_name'): continue
        pts=[p for l in g['coordinates'] for p in l]
        if len(pts)<2: continue
        i=len(segs); segs.append(LineString([(x*KX,y*KY) for x,y in pts]))
        rng=[hn(r.get(k)) for k in('l_low_hn','l_high_hn','r_low_hn','r_high_hn')]
        byname[(r['boroughcode'],nm(r['full_street_name']))].append((i,rng))
print('segments',len(segs),flush=True)
# places
geoms=[];kind=[];pname=[]
for f in glob.glob('sp/parks_*.json'):
    for r in json.load(open(f)):
        if r.get('retired')=='true' or r.get('typecategory')=='Undeveloped' or not r.get('signname') or not r.get('multipolygon'): continue
        try: geoms.append(tr(shape(r['multipolygon']))); kind.append(2); pname.append(r['signname'])
        except Exception: pass
bld=[]
for f in glob.glob('bf/b_*.json'):
    for r in json.load(open(f)):
        if r.get('the_geom'):
            try: bld.append(tr(shape(r['the_geom'])))
            except Exception: pass
bt=STRtree(bld)
for r in json.load(open('sp/schools.json')):
    try: p=Point(float(r['longitude'])*KX,float(r['latitude'])*KY)
    except Exception: continue
    best=None
    for j in bt.query(p.buffer(35)):
        d=bld[j].distance(p)
        if best is None or d<best[0]: best=(d,j)
    geoms.append(bld[best[1]] if best and best[0]<=30 else p.buffer(30)); kind.append(1); pname.append(r['facname'])
print('places',len(geoms),flush=True)
st=STRtree(segs)
# per segment: max clipped length within D of any place, and old criterion
D=[10,20,35]
clip={d:np.zeros(len(segs)) for d in D}; old=np.zeros(len(segs),bool); near=np.full(len(segs),1e9)
for pi,g in enumerate(geoms):
    gb={d:g.buffer(d) for d in D}
    for i in st.query(gb[35],predicate='intersects'):
        ln=segs[i]
        for d in D:
            if gb[d].intersects(ln):
                L=ln.intersection(gb[d]).length
                if L>clip[d][i]: clip[d][i]=L
        old[i]=True
        dd=ln.distance(g)
        if dd<near[i]: near[i]=dd
print('place-segment features done',flush=True)
seglen=np.array([s.length for s in segs])
pickle.dump((clip,old,near,seglen),open('verify_feats.pkl','wb'))
# tickets
BORO={'MANHATTAN':'1','BRONX':'2','BROOKLYN':'3','QUEENS':'4','STATEN ISLAND':'5'}
ONE={'BA1I','BA1J','BA1K','AE94','AE95','AE96'}; THREE={'BA51','BA1F','BA1E','AE91','AE92','AE93'}
rows=[]; rng=np.random.default_rng(1)
for fn in ['../../../../../../Users/alextraynor/Desktop/trucknarc/tools/cache/oath_dep_idling_2022-01-01.csv','/Users/alextraynor/Desktop/trucknarc/tools/cache/oath_ae9x_2022-01-01.csv']:
    fn=fn.replace('../../../../../../','/')
    with open(fn,newline='') as f:
        for x in csv.DictReader(f):
            vd=x['violation_date'][:10]
            if vd<'2022-01-01': continue
            c=x['charge_1_code']
            if c in ONE: cl=1
            elif c in THREE:
                if rng.random()>0.12: continue
                cl=3
            else: continue
            b=BORO.get(x['violation_location_borough'].upper()); h=hn(x['violation_location_house']); s=nm(x['violation_location_street_name'])
            if not b or h is None or not s: continue
            cand=[i for i,r in byname.get((b,s),[]) if any(r[k] is not None and r[k+1] is not None and r[k]<=h<=r[k+1] and (h-r[k])%2==0 for k in(0,2))]
            if len(cand)!=1: rows.append((cl,vd,None)); continue
            rows.append((cl,vd,cand[0]))
print('tickets',len(rows),'geocoded unique',sum(1 for r in rows if r[2] is not None),flush=True)
pickle.dump(rows,open('verify_rows.pkl','wb'))
