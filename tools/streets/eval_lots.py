import csv,pickle,numpy as np
from shapely.strtree import STRtree
from common import *
segs,meta,byname=load_lion(); print('segments',len(segs),flush=True)
places=pickle.load(open('places_v2.pkl','rb'))
st=STRtree(segs); D=[10,20,35]
clipk={k:{d:np.zeros(len(segs)) for d in D} for k in (1,2)}
for p in places:
    k=p['kind']; g=p['proj']; gb={d:g.buffer(d) for d in D}
    for i in st.query(gb[35],predicate='intersects'):
        for d in D:
            if gb[d].intersects(segs[i]):
                L=segs[i].intersection(gb[d]).length
                if L>clipk[k][d][i]: clipk[k][d][i]=L
pickle.dump(clipk,open('feats.pkl','wb')); print('features done',flush=True)
BORO={'MANHATTAN':'1','BRONX':'2','BROOKLYN':'3','QUEENS':'4','STATEN ISLAND':'5'}
ONE={'BA1I','BA1J','BA1K','AE94','AE95','AE96'}; THREE={'BA51','BA1F','BA1E','AE91','AE92','AE93'}
rows=[]; rng=np.random.default_rng(1); C='/Users/alextraynor/Desktop/trucknarc/tools/cache/'
for fn in (C+'oath_dep_idling_2022-01-01.csv',C+'oath_ae9x_2022-01-01.csv'):
    with open(fn,newline='') as f:
        for x in csv.DictReader(f):
            vd=x['violation_date'][:10]; c=x['charge_1_code']
            if c in ONE: cl=1
            elif c in THREE:
                if rng.random()>0.12: continue
                cl=3
            else: continue
            b=BORO.get(x['violation_location_borough'].upper()); h=hn(x['violation_location_house']); s=nm(x['violation_location_street_name'])
            if not b or h is None or not s: continue
            cand=[i for i,r in byname.get((b,s),[]) if any(r[k] is not None and r[k+1] is not None and r[k]<=h<=r[k+1] and (h-r[k])%2==0 for k in(0,2))]
            rows.append((cl,vd,cand[0] if len(cand)==1 else None))
pickle.dump(rows,open('rows.pkl','wb')); print('tickets',len(rows),'matched to one block',sum(1 for r in rows if r[2] is not None),flush=True)
sub=[r for r in rows if r[2] is not None and r[1]>='2024-10-01']
one=np.array([r[2] for r in sub if r[0]==1]); three=np.array([r[2] for r in sub if r[0]==3]); N=len(segs)
print('post-rule one-minute tickets',len(one))
def ev(name,f):
    m=f(np.arange(N)); a=m[one].mean(); b=m[three].mean(); n1=m[one].sum(); n3=m[three].sum()/0.12
    print(f'{name:56s} recall {a*100:5.1f}% | 3-min on flagged {b*100:4.1f}% | 1-min share {n1/max(n1+n3,1)*100:4.1f}% | streets flagged {m.mean()*100:4.1f}%')
P,S=clipk[2],clipk[1]
ev('parks only >=25m@20m',lambda i:P[20][i]>=25)
for ds,Ls in((10,15),(10,25),(20,25),(20,40),(35,30)):
    ev(f'park>=25m@20m OR school-lot >={Ls}m@{ds}m',lambda i,ds=ds,Ls=Ls:(P[20][i]>=25)|(S[ds][i]>=Ls))
