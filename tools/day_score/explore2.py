import pandas as pd, json, numpy as np, warnings; warnings.filterwarnings('ignore')
fs=['data/m161715193.csv','data/m1809279047.csv','data/m1576428771.csv']
df=pd.concat([pd.read_csv(f,dtype=str) for f in fs],ignore_index=True)
def p(s): return pd.to_datetime(s.str.replace(', ',' ',regex=False),errors='coerce')
df['from']=p(df['From']); df['to']=p(df['To'])
df=df[df['from'].notna()]
df['day']=df['from'].dt.normalize()
g=df.groupby('day').agg(n=('from','size'),first=('from','min'),last=('from','max'))
g['hours']=(g['last']-g['first']).dt.total_seconds()/3600
g['rate']=g['n']/g['hours'].clip(lower=1)
w=json.load(open('data/wx.json'))['daily']
wx=pd.DataFrame(w); wx['day']=pd.to_datetime(wx['time']); wx=wx.set_index('day')
d=g.join(wx,how='left')
d['dow']=d.index.dayofweek; d['month']=d.index.month
d['tmax']=d['temperature_2m_max']*9/5+32
d['rain']=d['precipitation_sum']; d['snow']=d['snowfall_sum']; d['wind']=d['windspeed_10m_max']*0.621
d.to_pickle('days.pkl')
print(len(d), d['n'].describe())
print(d[['hours','rate']].describe())
big=d[(d.n>=8)&(d.hours>=1.5)]
print(len(big),'days n>=8 & hours>=1.5')
print(big.groupby('dow').agg(days=('n','size'),n=('n','mean'),rate=('rate','mean')))
print(big.groupby('month').agg(days=('n','size'),n=('n','mean'),rate=('rate','mean')))
print(big[['n','rate','tmax','rain','snow','wind','hours']].corr(method='spearman').round(2))
