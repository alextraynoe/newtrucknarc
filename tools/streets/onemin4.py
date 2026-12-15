import json,glob,math,re,collections,struct,sys
from shapely.geometry import shape,Point,LineString,Polygon
from shapely.strtree import STRtree
from shapely import prepare
from shapely.ops import transform
LAT=40.73; KX=math.cos(math.radians(LAT))*111320; KY=110574
def proj(c): return (c[0]*KX,c[1]*KY)
def tr(g): return transform(lambda x,y,z=None:(x*KX,y*KY),g)
def untr(g): return transform(lambda x,y,z=None:(x/KX,y/KY),g)
segs=[]
for f in sorted(glob.glob('pages/p_*.json')):
    for r in json.load(open(f)):
        g=r.get('the_geom')
        if not g or not r.get('full_street_name') or str(r.get('rw_type'))!='1': continue
        pts=[p for line in g['coordinates'] for p in line]
        if len(pts)>=2: segs.append((r['full_street_name'],pts))
lines=[LineString([proj(p) for p in s[1]]) for s in segs]; tree=STRtree(lines)
places=[]; seg_pl=collections.defaultdict(dict)   # seg -> {place: dist}
def rings(g,tol):
    g=untr(tr(g).simplify(tol)) if tol else g
    polys=list(g.geoms) if g.geom_type in('MultiPolygon','GeometryCollection') else [g]
    out=[]
    for p in polys:
        if p.geom_type!='Polygon' or p.is_empty: continue
        out.append([[round(y,5),round(x,5)] for x,y in p.exterior.coords])
    return out
# parks
for f in glob.glob('sp/parks_*.json'):
    for r in json.load(open(f)):
        if r.get('retired')=='true' or r.get('typecategory')=='Undeveloped' or not r.get('signname') or not r.get('multipolygon'): continue
        try: g=shape(r['multipolygon'])
        except Exception: continue
        rg=rings(g,2.5)
        if not rg: continue
        pid=len(places); places.append({'n':r['signname'].title() if r['signname'].isupper() else r['signname'],'k':2,'r':rg})
        pg=tr(g); gb=pg.buffer(20); prepare(gb)
        for i in tree.query(gb,predicate='intersects'):
            if lines[i].intersection(gb).length>=25: seg_pl[i][pid]=lines[i].distance(pg)   # the block runs ALONG the park, not just touching its end
print('parks',len(places))
# schools (+ building footprints when downloaded)
import os
bld=[]
for f in glob.glob('bf/b_*.json'):
    for r in json.load(open(f)):
        if r.get('the_geom'):
            try: bld.append(tr(shape(r['the_geom'])))
            except Exception: pass
btree=STRtree(bld) if bld else None
print('building footprints',len(bld))
def nm(s):
    s=re.sub(r'\s+',' ',s.upper()); s=re.sub(r'(\d+)(ST|ND|RD|TH)\b',r'\1',s)
    for a,b in(('WEST','W'),('EAST','E'),('NORTH','N'),('SOUTH','S'),('STREET','ST'),('AVENUE','AVE'),('BOULEVARD','BLVD'),('ROAD','RD'),('PLACE','PL'),('PARKWAY','PKWY')): s=re.sub(r'\b'+a+r'\b',b,s)
    return re.sub(r'[^A-Z0-9]','',s)
segname=[nm(s[0]) for s in segs]; nfoot=0
for r in json.load(open('sp/schools.json')):
    try: p=Point(proj((float(r['longitude']),float(r['latitude']))))
    except Exception: continue
    pl={'n':r['facname'].title(),'k':1,'c':[round(float(r['latitude']),5),round(float(r['longitude']),5)]}
    if btree is not None:
        best=None
        for j in btree.query(p.buffer(35)):
            d=bld[j].distance(p)
            if best is None or d<best[0]: best=(d,j)
        if best and best[0]<=30:
            rg=rings(untr(bld[best[1]]),1.0)
            if rg: pl['r']=rg; nfoot+=1
    pid=len(places); places.append(pl)
    base=bld[best[1]] if (btree is not None and best and best[0]<=30) else p.buffer(30)
    gs=base.buffer(35); prepare(gs)
    for i in tree.query(gs,predicate='intersects'):
        if lines[i].intersection(gs).length>=30: seg_pl[i][pid]=lines[i].distance(base)
print('places',len(places),'school footprints',nfoot)
items=[]
for i,pm in seg_pl.items():
    order=sorted(pm,key=lambda k:pm[k])[:3]
    kind=0
    for k in pm: kind|=places[k]['k']
    items.append((kind,order,segs[i][1]))
out=bytearray(b'ONM2'); out+=struct.pack('<I',len(items))
for kind,order,pts in items:
    if len(pts)>60: pts=pts[::max(1,len(pts)//60)]+[pts[-1]]
    out+=struct.pack('<BBB',kind,len(pts),len(order))
    for k in order: out+=struct.pack('<H',k)
    for lon,lat in pts: out+=struct.pack('<ff',lat,lon)
open('onemin2.bin','wb').write(out)
json.dump(places,open('places.json','w'),separators=(',',':'))
print('segments',len(items),'bin',len(out),'places.json',os.path.getsize('places.json'))
