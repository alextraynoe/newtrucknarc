import pandas as pd,glob,re,numpy as np
from reader import Streets
S=Streets('streets.bin')
d=pd.concat([pd.read_csv(f,dtype=str) for f in glob.glob('../dayscore/data/m*.csv')])
d['lat']=pd.to_numeric(d.Latitude,errors='coerce'); d['lon']=pd.to_numeric(d.Longitude,errors='coerce')
x=d['Place of Occurrence'].fillna('').str.upper().str.strip().str.extract(r'^(\d+(?:-\d+)?)\s+(.+)$'); d['hn']=x[0]; d['st']=x[1]
d=d.dropna(subset=['lat','lon','hn']); print('filings with coords+number',len(d))
def key(s):
    s=re.sub(r'\s+',' ',s.upper()).replace('AVENUE OF THE AMERICAS','6 AVE').replace('SIXTH AVE','6 AVE')
    s=re.sub(r'(\d+)(ST|ND|RD|TH)\b',r'\1',s)
    for a,b in(('WEST','W'),('EAST','E'),('NORTH','N'),('SOUTH','S'),('STREET','ST'),('AVENUE','AVE'),('BOULEVARD','BLVD'),('ROAD','RD'),('PLACE','PL')): s=re.sub(r'\b'+a+r'\b',b,s)
    return re.sub(r'[^A-Z0-9]','',s)
res=[]
for r in d.itertuples():
    e=S.estimate(r.lat,r.lon); res.append((r,e))
got=[(r,e) for r,e in res if e]; print('got an estimate',len(got),'of',len(res),f"({len(got)/len(res)*100:.1f}%)")
same=[(r,e) for r,e in got if key(e[0])==key(r.st)]; print('street agrees with recorded',len(same),f"({len(same)/len(got)*100:.0f}% of estimates)")
num=[(r,e) for r,e in same if '-' not in str(e[1]) and '-' not in r.hn]
err=np.array([abs(e[1]-int(r.hn)) for r,e in num]); print('on agreeing streets (n=%d): median err %.1f, within 5: %.0f%%, within 10: %.0f%%, within 25: %.0f%%'%(len(num),np.median(err),np.mean(err<=5)*100,np.mean(err<=10)*100,np.mean(err<=25)*100))
par=np.mean([(e[1]%2)==(int(r.hn)%2) for r,e in num]); print('right side of street (parity): %.0f%%'%(par*100))
diff=[(r.st,r.hn,e[0],e[1],round(e[2])) for r,e in got if key(e[0])!=key(r.st)]
print('streets that DISAGREE with recorded:',len(diff)); 
for t in diff[:14]: print(t)
miss=[(r.st,r.hn,r.lat,r.lon) for r,e in res if not e][:8]; print('no estimate sample',miss)
