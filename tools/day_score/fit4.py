import sys; sys.path.insert(0,"/private/tmp/claude-501/s/220790437983/scratchpad/dayscore")
import pandas as pd, numpy as np, json, warnings; warnings.filterwarnings('ignore')
from feat import feats, HOL
wx=pd.DataFrame(json.load(open('data/wx.json'))['daily']); wx['day']=pd.to_datetime(wx['time']); wx=wx.set_index('day')
SH=['tmax','tmax2','tmin','tmin2','rain','heavy','snow','wind','hol0','hol1','xmas','dow1','dow2','dow3','dow4','dow5','dow6']
SEAS=['s1','c1','s2','c2']
def frame(counts,ds,minn,weekends):
    c=counts[counts>=minn]
    if not weekends: c=c[c.index.dayofweek<5]
    F=feats(c.index,wx); ok=F.notna().all(axis=1).values
    F=F[ok]; F['y']=np.log(c.values[ok]); F['ds']=ds; return F
t=pd.read_csv('/Users/alextraynor/Desktop/trucknarc/tools/cache/heat_tickets.csv',usecols=['ticket_number','violation_date','issuing_agency'],dtype=str).drop_duplicates('ticket_number')
t['day']=pd.to_datetime(t.violation_date.str[:10],errors='coerce'); t=t.dropna(subset=['day']); dep=t.issuing_agency.str.startswith('DEP')
def daily(s):
    c=s.groupby('day').size(); return c.reindex(pd.date_range(c.index.min(),c.index.max()),fill_value=0)
insp=daily(t[dep&t.day.between('2022-01-01','2024-12-31')]); cit=daily(t[~dep&t.day.between('2025-01-01','2026-05-31')])
d0=pd.read_pickle('days.pkl'); mine=d0[d0.index.dayofweek<5].n; mine=mine[(mine>=3)]
D=pd.concat([frame(insp,'insp',20,True),frame(cit,'cit',5,True),frame(mine,'mine',3,False)])
D=D[D.index>='2022-01-01']
print({k:len(v) for k,v in D.groupby('ds')})
def design(D):
    cols={}
    for c in SH: cols[c]=D[c].values
    for c in SEAS:
        isi=(D.ds=='insp').values.astype(float)
        cols[c]=D[c].values*(1-isi)            # season shared by your days + citizen tickets
        cols['i_'+c]=D[c].values*isi           # DEP inspectors get their own season curve (staffing, not trucks)
    for ds in ('insp','cit','mine'):
        for yr in sorted(set(D.index.year)):
            m=((D.ds==ds)&(D.index.year==yr)).values.astype(float)
            if m.sum()>0: cols[f'{ds}{yr}']=m
    X=pd.DataFrame(cols,index=D.index); return X
X=design(D); y=D.y.values; cols=list(X.columns); A=X.values
pen=np.array([0. if c[:4] in('insp','cit2','mine') or c.startswith(('insp2','cit2','mine2')) else 1. for c in cols])
pen=np.array([0. if c.startswith(('insp2','cit2','mine2')) else 1. for c in cols])
# equal weight per dataset so the 781 inspector days don't drown out your own
w=np.where(D.ds=='insp',1.0,np.where(D.ds=='cit',2.0,2.5)); sw=np.sqrt(w)
def ridge(A,y,lam,pen,sw): Aw=A*sw[:,None]; return np.linalg.solve(Aw.T@Aw+np.diag(pen*lam),Aw.T@(y*sw))
lam=3.0
b=ridge(A,y,lam,pen,sw); co=dict(zip(cols,b))
# held-out check on YOUR days: blocked by month, train on everything else
mm=((D.ds=='mine')).values; grp=(D.index.year*100+D.index.month).values
pred=np.zeros(mm.sum()); base=np.zeros(mm.sum()); yi=y[mm]; gi=grp[mm]; idxm=np.where(mm)[0]
shared=[i for i,c in enumerate(cols) if c in SH+SEAS or pen[i]==0]; nul=[i for i,c in enumerate(cols) if pen[i]==0]
for g in np.unique(gi):
    te=idxm[gi==g]; tr=np.ones(len(y),bool); tr[te]=False
    bb=ridge(A[tr],y[tr],lam,pen,sw[tr]); pred[gi==g]=A[te]@bb
    b0=ridge(A[tr][:,nul],y[tr],0.1,pen[nul],sw[tr]); base[gi==g]=A[te][:,nul]@b0
print('held-out skill on YOUR days, all-data model:',round(1-((yi-pred)**2).sum()/((yi-base)**2).sum(),3),'(old your-days-only model: 0.129)')
print({k:round(co[k],3) for k in SH+SEAS})
json.dump({k:co[k] for k in SH+SEAS},open('coef4.json','w'))
