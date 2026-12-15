import sys; sys.path.insert(0,"/private/tmp/claude-501/s/220790437983/scratchpad/dayscore")
import pandas as pd, numpy as np, json, warnings; warnings.filterwarnings('ignore')
exec(open('fit.py').read().split("print('days',n)")[0].split('\n',1)[1])
from feat import feats, HOL
lam=100
b=ridge(A,y,lam,pen)
coef={c:float(v) for c,v in zip(cols,b)}
print('fitted heavy coef',round(coef['heavy'],3))
# calendar + precipitation effects come from ALL the data (your days + every DEP inspector and citizen ticket citywide), since you rarely film
# on holidays / weekends / in soaking rain, so your own days can't measure them
allc=json.load(open('coef4.json'))
for k in ('rain','heavy','snow','hol0','hol1','xmas','dow5','dow6'): coef[k]=allc[k]
coef['heavy']=(allc['heavy']-0.45)/2   # Alex's call (12/10): split the difference between the fitted effect and his -0.45
   # weekends: citywide citizen-ticket ratio (no weekend filming days of your own to fit)
# v5 (12/10/2026, Alex: "temperature is a HUGE part of why people idle"): your own filing days understate it (you choose when to go out, and the
# ridge shrinks it). Citywide weekdays show cold days ~1.3x and mild days ~0.75x of the year's average (citizen tickets 2025-26; DEP 2022-24 the
# same U, weaker), so temperature terms are fitted on those, pooled with a separate level per dataset-year.
t=pd.read_csv('/Users/alextraynor/Desktop/trucknarc/tools/cache/heat_tickets.csv',usecols=['ticket_number','violation_date','issuing_agency'],dtype=str).drop_duplicates('ticket_number')
t['day']=pd.to_datetime(t.violation_date.str[:10],errors='coerce'); t=t.dropna(subset=['day'])
dep_=t.issuing_agency.str.startswith('DEP')
rows=[]
for nm,s_ in (('d',t[dep_&t.day.between('2022-01-01','2024-12-31')]),('c',t[~dep_&t.day.between('2025-01-01','2026-05-31')])):
    c_=s_.groupby('day').size(); c_=c_.reindex(pd.date_range(c_.index.min(),c_.index.max()),fill_value=0); c_=c_[(c_.index.dayofweek<5)&(c_>=5)]
    d_=pd.DataFrame({'y':np.log(c_.values),'g':[nm+str(i.year) for i in c_.index]},index=c_.index)
    w_=wx.reindex(d_.index); d_['t']=(w_['temperature_2m_max']*9/5+32-60)/20; d_['pr']=(w_['precipitation_sum']>2.5).astype(float)
    rows.append(d_.dropna())
D=pd.concat(rows); G=pd.get_dummies(D.g).astype(float)
Xt=np.column_stack([G.values,D.t.values,D.t.values**2,D.pr.values]); bt=np.linalg.lstsq(Xt,D.y.values,rcond=None)[0]
# The pooled fit (cold vs mild only 1.12x) is dragged down by the DEP-inspector years and by volume drift inside the data, while the raw citizen bins
# say 1.7x. Alex's call (12/10): use 1.5x -- a U with its floor at 70F, cold (40F) 1.5x and 90F+ ~1.2x the mild-day level.
coef['wind']=-0.05   # citywide, both datasets agree (-0.046 / -0.056 per 10 mph within-month); your own days said +0.02 = noise
coef['tmax'],coef['tmax2']=-0.1166,0.1166;   # 1.3x cold(40F) vs mild(70F), Alex's call 12/10 after checking trucks/HOUR (his rate: cold ~1.1-1.25x mild; no spring/fall difference)
# coef['tmin']=0.0; coef['tmin2']=0.0
print('citywide temperature fit tmax,tmax2:',round(coef['tmax'],3),round(coef['tmax2'],3),' effect cold(40F) vs mild(70F):',round(float(np.exp((coef['tmax']*-1+coef['tmax2'])-(coef['tmax']*.5+coef['tmax2']*.25))),2),'x')
use=['s1','c1','s2','c2','dow1','dow2','dow3','dow4','dow5','dow6','tmax','tmax2','tmin','tmin2','rain','heavy','snow','wind','hol0','hol1','xmas']
allidx=pd.date_range('2022-01-01','2026-12-09')
F=feats(allidx,wx).dropna()
z=sum(F[c]*coef[c] for c in use)
# v4 (12/10/2026, Alex's call): rank against other WEEKDAYS only, so an ordinary weekday isn't flattered by the weekends at the bottom
z=z[z.index.dayofweek<5]
q=np.quantile(z.values,np.linspace(0,1,201))
top=1-10/365
# yearly check of how many days reach 100
pct=np.searchsorted(np.sort(z.values),z.values,side='right')/len(z)
score=np.minimum(100,np.round(100*pct/top)).astype(int)
sc=pd.Series(score,index=z.index)
print('days at 100 per year:',(sc==100).groupby(sc.index.year).sum().to_dict())
print('score distribution:',sc.describe().round(1).to_dict())
for yr in (2024,2025): print(yr,'top days:',[str(d.date())+f' {int(wx.loc[d,"temperature_2m_max"]*9/5+32)}F' for d in sc[str(yr)].sort_values(ascending=False).index[:10]])
print('lowest days:',[str(d.date()) for d in sc.sort_values().index[:5]])
print('mean score by month:',sc.groupby(sc.index.month).mean().round(0).to_dict())
print('mean score by dow:',sc.groupby(sc.index.dayofweek).mean().round(0).to_dict())
# v6 (12/11/2026, Alex: "I'm getting SOMETHING those days, it shouldn't be the absolute worst every day"): the old scale ranked days against every
# weekday since 2022, which stretched a modest weather/season effect over 0-100 -- days you actually worked in Sep/Oct scored ~27 (red) while
# yielding ~80% of a best-season day's trucks. Now: score the day against the days you actually WORKED (8+ trucks, weekdays): your worst working
# days land around 35 (orange), your best at 100; red is reserved for days clearly worse than anything you work (weekends, holidays, washouts).
od=pd.read_pickle('days.pkl'); od=od[(od.index.dayofweek<5)&(od.n>=8)]
Fw=feats(od.index,wx).dropna(); zw=sum(Fw[c]*coef[c] for c in use)
qw=np.quantile(zw.values,np.linspace(0,1,201))
print('worked-day z range',round(float(zw.min()),3),round(float(zw.max()),3),'n',len(zw))
model={'version':6,'workedQuantiles':[float(v) for v in qw],'floorScore':35,'floorSpan':0.5,'topShare':0.95,'trainedOn':'2022-11..2026-12 own filings, raw tickets/day, weekday filming days with >=3 tickets','cvSkill':0.129,
 'coef':{c:coef[c] for c in use},'zQuantiles':[float(v) for v in q],'topFraction':top,
 'holidays':[str(pd.Timestamp(h).date()) for h in HOL if pd.Timestamp(h).year>=2022]}
json.dump(model,open('day_score_model.json','w'))
print({c:round(coef[c],3) for c in use})
