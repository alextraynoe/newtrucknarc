import json,glob,math,re,collections
from shapely.geometry import shape,Point,LineString
from shapely.ops import transform
LAT=40.73; KX=math.cos(math.radians(LAT))*111320; KY=110574
def tr(g): return transform(lambda x,y,z=None:(x*KX,y*KY),g)
def untr(g): return transform(lambda x,y,z=None:(x/KX,y/KY),g)
def nm(s):
    s=re.sub(r'\s+',' ',(s or '').upper()); s=re.sub(r'(\d+)(ST|ND|RD|TH)\b',r'\1',s)
    for a,b in(('WEST','W'),('EAST','E'),('NORTH','N'),('SOUTH','S'),('STREET','ST'),('AVENUE','AVE'),('BOULEVARD','BLVD'),('ROAD','RD'),('PLACE','PL'),('PARKWAY','PKWY'),('DRIVE','DR'),('LANE','LN'),('COURT','CT'),('TERRACE','TER')): s=re.sub(r'\b'+a+r'\b',b,s)
    return re.sub(r'[^A-Z0-9]','',s)
def hn(s):
    s=(s or '').strip().upper()
    m=re.match(r'^(\d+)-(\d+)',s)
    if m: return int(m.group(1))*100+int(m.group(2))
    m=re.match(r'^(\d+)',s); return int(m.group(1)) if m else None
def load_lion():
    segs=[]; meta=[]; byname=collections.defaultdict(list)
    for f in sorted(glob.glob('pages/p_*.json'),key=lambda x:int(re.search(r'p_(\d+)',x).group(1))):
        for r in json.load(open(f)):
            g=r.get('the_geom')
            if not g or str(r.get('rw_type'))!='1' or not r.get('full_street_name'): continue
            pts=[p for l in g['coordinates'] for p in l]
            if len(pts)<2: continue
            i=len(segs); segs.append(LineString([(x*KX,y*KY) for x,y in pts])); meta.append((r['full_street_name'],pts))
            rng=[hn(r.get(k)) for k in('l_low_hn','l_high_hn','r_low_hn','r_high_hn')]
            byname[(r['boroughcode'],nm(r['full_street_name']))].append((i,rng))
    return segs,meta,byname
