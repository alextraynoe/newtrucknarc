import pickle,struct,json,os,collections
from shapely.strtree import STRtree
from common import *
R_PARK,L_PARK,R_SCH,L_SCH=20,25,20,40
segs,meta,byname=load_lion(); st=STRtree(segs)
places=pickle.load(open('places_v2.pkl','rb'))
seg_pl=collections.defaultdict(dict)
for pid,p in enumerate(places):
    g=p['proj']; R,L=(R_PARK,L_PARK) if p['kind']==2 else (R_SCH,L_SCH); gb=g.buffer(R)
    for i in st.query(gb,predicate='intersects'):
        if segs[i].intersection(gb).length>=L: seg_pl[i][pid]=segs[i].distance(g)
out=bytearray(b'ONM2'); out+=struct.pack('<I',len(seg_pl))
for i,pm in seg_pl.items():
    order=sorted(pm,key=lambda k:pm[k])[:3]; kind=0
    for k in pm: kind|=places[k]['kind']
    pts=meta[i][1]
    if len(pts)>60: pts=pts[::max(1,len(pts)//60)]+[pts[-1]]
    out+=struct.pack('<BBB',kind,len(pts),len(order))
    for k in order: out+=struct.pack('<H',k)
    for lon,lat in pts: out+=struct.pack('<ff',lat,lon)
open('onemin.bin','wb').write(out)
def rings(g,tol):
    g=untr(g.simplify(tol)); polys=list(g.geoms) if g.geom_type in('MultiPolygon','GeometryCollection') else [g]
    return [[[round(y,5),round(x,5)] for x,y in q.exterior.coords] for q in polys if q.geom_type=='Polygon' and not q.is_empty]
pl=[]
for p in places:
    d={'n':p['name'].title() if p['name'].isupper() else p['name'],'k':p['kind']}
    if p['kind']==1 and 'pt' in p: d['c']=p['pt']
    if p.get('addr'): d['a']=p['addr']
    if p['kind']==2 and p.get('pid'): d['u']=p['pid']
    if p.get('info'): d['i']=p['info']
    r=rings(p['proj'],2.5 if p['kind']==2 else 1.0)
    if r and not (p['kind']==1 and p['proj'].geom_type=='Polygon' and p['proj'].area<1 ): d['r']=r
    pl.append(d)
json.dump(pl,open('places.json','w'),separators=(',',':'))
print('flagged blocks',len(seg_pl),'bin',len(out),'places.json',os.path.getsize('places.json'))
