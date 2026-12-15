import sys; sys.path.insert(0,"/private/tmp/claude-501/s/220790437983/scratchpad/dayscore")
import pandas as pd, numpy as np, json, warnings; warnings.filterwarnings('ignore')
from feat import feats
d=pd.read_pickle('days.pkl')
wx=pd.DataFrame(json.load(open('data/wx.json'))['daily']); wx['day']=pd.to_datetime(wx['time']); wx=wx.set_index('day')
d=d[(d.n>=3)&d.index.dayofweek.isin(range(5))].copy()   # raw ticket counts: fewer tickets = worse day, no hours adjustment
d=d[d['temperature_2m_max'].notna()]
y=np.log(d.n.values)
X=feats(d.index,wx).drop(columns=['dow5','dow6'])
# era effect: per-year dummies absorb how much he films
for yr in sorted(set(d.index.year))[1:]: X[f'y{yr}']=(d.index.year==yr).astype(float)
X.insert(0,'one',1.0)
cols=list(X.columns); A=X.values; n=len(A)
def ridge(A,y,lam,pen_mask):
    P=np.diag(pen_mask*lam); return np.linalg.solve(A.T@A+P,A.T@y)
pen=np.array([0.0 if c=='one' or c.startswith('y') else 1.0 for c in cols])
# blocked CV by month
grp=(d.index.year*12+d.index.month).values; ug=np.unique(grp)
def cv(lam,cols_use=None):
    idx=[i for i,c in enumerate(cols) if cols_use is None or c in cols_use or c=='one' or c.startswith('y')]
    pred=np.zeros(n)
    for g in ug:
        te=grp==g; tr=~te
        b=ridge(A[tr][:,idx],y[tr],lam,pen[idx]); pred[te]=A[te][:,idx]@b
    base=np.zeros(n)
    for g in ug:
        te=grp==g; tr=~te
        idx0=[i for i,c in enumerate(cols) if c=='one' or c.startswith('y')]
        b=ridge(A[tr][:,idx0],y[tr],0.1,pen[idx0]); base[te]=A[te][:,idx0]@b
    return 1-((y-pred)**2).sum()/((y-base)**2).sum()
print('days',n)
for lam in [1,3,10,30,100]: print('lam',lam,'CV skill vs (hours+year) baseline',round(cv(lam),3))
groups={'dow':['dow1','dow2','dow3','dow4'],'low':['tmin','tmin2'],'season':['s1','c1','s2','c2'],'temp':['tmax','tmax2'],'precip':['rain','snow'],'wind':['wind'],'holiday':['hol0','hol1','xmas']}
for g,cs in groups.items():
    only=cv(10,cs); 
    drop=cv(10,[c for c in cols if c not in cs])
    print(f'{g:8s} alone {only:+.3f}   dropping it {drop:+.3f}')
b=ridge(A,y,10,pen)
for c,v in zip(cols,b): print(f'{c:9s}{v:+.3f}')
