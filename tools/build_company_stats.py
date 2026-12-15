#!/usr/bin/env python3
"""Per-respondent paid-in-full stats from the bulk OATH downloads, for the iPhone app's filing score.
Writes ../../TruckNarcAI/TruckNarcAI/Data/company_stats.sqlite (see FilingScore.swift).
Only tickets old enough to have resolved are counted (violation_date <= CUTOFF), otherwise the
unresolved recent ones would read as "didn't pay"."""
import pandas as pd, re, sqlite3, sys, os
CUT='2025-03-31'
CORP={"INC","INCORPORATED","LLC","CORP","CORPORATION","CO","COMPANY","LTD","LP","LLP","THE"}
def norm(s):
    s=str(s).upper().replace('&',' AND ').replace('.','').replace(',',' ').replace("'",'').replace('-',' ')
    return ' '.join(w for w in s.split() if w not in CORP)
cache='cache/'
cols=['ticket_number','violation_date','respondent_last_name','hearing_status','penalty_imposed','paid_amount','charge_1_code_description']
a=pd.concat([pd.read_csv(cache+f,usecols=cols,dtype=str) for f in ['oath_dep_idling_2022-01-01.csv','oath_ae9x_2022-01-01.csv']]).drop_duplicates('ticket_number')
a=a[a.violation_date.str[:10]<=CUT].copy()
a=a[a.respondent_last_name.notna()]
a['key']=a.respondent_last_name.map(norm)
a=a[~a.key.isin(['','UNKNOWN','NONE','N A','NA'])]
a['pif']=a.hearing_status.str.upper().eq('PAID IN FULL')
a['pen']=pd.to_numeric(a.penalty_imposed,errors='coerce').fillna(0)
d=a.charge_1_code_description.fillna('').str.upper()
a['tier']=3 if False else d.map(lambda t:3 if '3RD' in t else 2 if '2ND' in t else 1)
n_all=len(a); pif=a.pif.mean()
tier={}
for t in (1,2,3):
    s=a[(a.pif)&(a.tier==t)]; tier[t]=(s.pen.mean(), len(s))
print('tickets',n_all,'paid share',round(pif,4),'tier avg penalty on paid',{k:(round(v[0]),v[1]) for k,v in tier.items()})
g=a.groupby('key').agg(n=('pif','size'),paid=('pif','sum')).reset_index()
g=g[g.n>=2]
out='/Users/alextraynor/Desktop/TruckNarcAI/TruckNarcAI/Data/company_stats.sqlite'
if os.path.exists(out): os.remove(out)
c=sqlite3.connect(out)
c.execute('create table company_stats(name_normalized text primary key, n integer, paid integer)')
c.execute('create table meta(k text primary key, v real)')
c.executemany('insert into company_stats values(?,?,?)',[(r.key,int(r.n),int(r.paid)) for r in g.itertuples()])
c.executemany('insert into meta values(?,?)',[('paid_share',pif),('tickets',n_all),('avg_pen_1',tier[1][0]),('avg_pen_2',tier[2][0]),('avg_pen_3',tier[3][0])])
c.commit(); c.execute('vacuum'); c.close()
print(len(g),'respondents; size',os.path.getsize(out)//1024,'KB')
