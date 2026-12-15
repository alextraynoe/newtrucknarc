import json,glob,math,re,collections
import numpy as np
from shapely.geometry import shape,Point,LineString,Polygon,MultiPolygon
from shapely.strtree import STRtree
from shapely import prepare
LAT=40.73; KX=math.cos(math.radians(LAT))*111320; KY=110574
def proj(c): return (c[0]*KX,c[1]*KY)
# LION segments (all, with geometry)
segs=[]
for f in sorted(glob.glob('pages/p_*.json')):
    for r in json.load(open(f)):
        g=r.get('the_geom'); 
        if not g or not r.get('full_street_name'): continue
        if str(r.get('rw_type')) != '1': continue          # real streets only (no paths, ramps, highways)
        pts=[p for line in g['coordinates'] for p in line]
        if len(pts)<2: continue
        segs.append((r['full_street_name'],r.get('rw_type'),pts))
print('segments',len(segs)); print('rw_types',collections.Counter(s[1] for s in segs).most_common(8))
lines=[LineString([proj(p) for p in s[2]]) for s in segs]
tree=STRtree(lines)
kind=np.zeros(len(segs),dtype=np.uint8)   # bit0 school, bit1 park
# parks
tc=collections.Counter(); parks=[]
for f in glob.glob('sp/parks_*.json'):
    for r in json.load(open(f)):
        tc[r.get('typecategory')]+=1
        if r.get('retired')=='true' or r.get('typecategory')=='Undeveloped' or not r.get('signname') or not r.get('multipolygon'): continue
        try:
            g=shape(r['multipolygon']); 
        except Exception: continue
        parks.append((r['signname'],r.get('typecategory'),None,g))
print('park rows',len(parks),tc.most_common(12))
from shapely.ops import transform
def tr(g): return transform(lambda x,y,z=None:(x*KX,y*KY),g)
PARK_BUF=28
for name,cat,_,g in parks:
    pg=tr(g).buffer(PARK_BUF)
    prepare(pg)
    for i in tree.query(pg,predicate='intersects'): kind[i]|=2
print('park-qualifying segments',int((kind&2>0).sum()))
# schools
sch=json.load(open('sp/schools.json'))
def nm(s):
    s=re.sub(r'\s+',' ',s.upper()); s=re.sub(r'(\d+)(ST|ND|RD|TH)\b',r'\1',s)
    for a,b in(('WEST','W'),('EAST','E'),('NORTH','N'),('SOUTH','S'),('STREET','ST'),('AVENUE','AVE'),('BOULEVARD','BLVD'),('ROAD','RD'),('PLACE','PL'),('PARKWAY','PKWY')): s=re.sub(r'\b'+a+r'\b',b,s)
    return re.sub(r'[^A-Z0-9]','',s)
segname=[nm(s[0]) for s in segs]; n_sch=0
for r in sch:
    try: p=Point(proj((float(r['longitude']),float(r['latitude']))))
    except Exception: continue
    n_sch+=1
    near=tree.query(p.buffer(60))
    st=nm(re.sub(r'^[\d\-A-Z]*\s+','',r.get('address','') ,count=1)) if r.get('address') else ''
    best=None
    for i in near:
        d=lines[i].distance(p)
        if d<=25: kind[i]|=1                       # any block face touching the building (corner schools)
        if st and st in segname[i] or (st and segname[i] in st):
            if best is None or d<best[0]: best=(d,i)
    if best and best[0]<=60: kind[best[1]]|=1
print('schools',n_sch,'school-qualifying segments',int((kind&1>0).sum()),'any',int((kind>0).sum()))
import pickle; pickle.dump((segs,kind),open('onemin.pkl','wb'))
# ---- validate against Alex's filings
import pandas as pd
d=pd.concat([pd.read_csv(f,dtype=str) for f in glob.glob('../dayscore/data/m*.csv')])
d['lat']=pd.to_numeric(d.Latitude,errors='coerce'); d['lon']=pd.to_numeric(d.Longitude,errors='coerce'); d=d.dropna(subset=['lat','lon'])
lab=d['School or Park Name'].fillna('').str.strip()!=''
sec=d['Section Code'].fillna('')
print('filings',len(d),'labelled school/park',int(lab.sum()),'section codes',sec.value_counts().head(5).to_dict())
def hit(lat,lon,rad=18):
    p=Point(proj((lon,lat))); idx=tree.query(p.buffer(rad)); 
    return any(kind[i]>0 and lines[i].distance(p)<=rad for i in idx)
H=np.array([hit(a,b) for a,b in zip(d.lat,d.lon)])
print('labelled (1-min) filings that land on a highlighted block: %.0f%% (n=%d)'%(H[lab.values].mean()*100,lab.sum()))
print('unlabelled filings on a highlighted block: %.0f%% (n=%d)'%(H[~lab.values].mean()*100,(~lab).sum()))
miss=d[lab.values&~H][['School or Park Name','Place of Occurrence','lat','lon']].head(12); print(miss.to_string())
