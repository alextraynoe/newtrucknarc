import json,glob,struct,re,math,sys
LAT0,LON0,CELL=40_400_000,-74_300_000,2000   # micro-degrees; cell = 0.002 deg (~220 m)
rows=[]
for f in sorted(glob.glob('pages/p_*.json')): rows+=json.load(open(f))
names={}; segs=[]
def parse(v):
    if not v: return None
    v=v.strip()
    m=re.fullmatch(r'(\d+)-(\d+)',v)
    if m: return ('h',int(m.group(1))*100+int(m.group(2)))
    if v.isdigit(): return ('p',int(v))
    return None
for r in rows:
    g=r.get('the_geom'); nm=(r.get('full_street_name') or '').strip()
    if not g or not nm: continue
    L=(parse(r.get('l_low_hn')),parse(r.get('l_high_hn'))); R=(parse(r.get('r_low_hn')),parse(r.get('r_high_hn')))
    if not (all(L) or all(R)): continue
    pts=[p for line in g['coordinates'] for p in line]
    if len(pts)<2: continue
    hyphen=any(x and x[0]=='h' for x in L+R)
    nm=re.sub(r'\s+',' ',nm)
    ni=names.setdefault(nm,len(names))
    val=lambda x:-1 if not x else x[1]
    segs.append((ni,val(L[0]) if all(L) else -1,val(L[1]) if all(L) else -1,val(R[0]) if all(R) else -1,val(R[1]) if all(R) else -1,hyphen,[(round(p[1]*1e6),round(p[0]*1e6)) for p in pts]))
print('segments',len(segs),'names',len(names))
blob=bytearray(); offs=[]
for ni,l0,l1,r0,r1,hy,pts in segs:
    offs.append(len(blob))
    wide=any(abs(pts[i+1][k]-pts[i][k])>32000 for i in range(len(pts)-1) for k in (0,1)) or len(pts)>127
    if len(pts)>127: pts=pts[:1]+pts[-1:]; wide=any(abs(pts[1][k]-pts[0][k])>32000 for k in (0,1))
    blob+=struct.pack('<HiiiiBB',ni,l0,l1,r0,r1,(1 if hy else 0)|(2 if wide else 0),len(pts))
    blob+=struct.pack('<ii',*pts[0])
    for i in range(1,len(pts)): blob+=struct.pack('<ii' if wide else '<hh',pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1])
offs.append(len(blob))
cells={}
for si,(ni,l0,l1,r0,r1,hy,pts) in enumerate(segs):
    la=[p[0] for p in pts]; lo=[p[1] for p in pts]
    for cr in range((min(la)-LAT0)//CELL,(max(la)-LAT0)//CELL+1):
        for cc in range((min(lo)-LON0)//CELL,(max(lo)-LON0)//CELL+1): cells.setdefault((cr,cc),[]).append(si)
NLON=((-73_600_000)-LON0)//CELL+1
keys=sorted(cr*NLON+cc for cr,cc in cells)
nameblob=b''.join(n.encode()+b'\0' for n,_ in sorted(names.items(),key=lambda x:x[1]))
cellsegs=[];starts=[]
for k in keys:
    starts.append(len(cellsegs)); cellsegs+=cells[(k//NLON,k%NLON)]
starts.append(len(cellsegs))
out=bytearray(b'STRT')
out+=struct.pack('<iiIIIIIII',LAT0,LON0,CELL,NLON,len(keys),len(segs),len(names),len(nameblob),len(cellsegs))
out+=struct.pack(f'<{len(keys)}I',*keys); out+=struct.pack(f'<{len(starts)}I',*starts); out+=struct.pack(f'<{len(cellsegs)}I',*cellsegs)
out+=struct.pack(f'<{len(offs)}I',*offs); out+=nameblob; out+=bytes(blob)
open('streets.bin','wb').write(out); print('bytes',len(out),'cells',len(keys),'cellrefs',len(cellsegs))
import gzip; print('gzip',len(gzip.compress(bytes(out))))
