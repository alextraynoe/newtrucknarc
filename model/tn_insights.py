"""Citywide tables the dashboard draws. Writes ../work/cw_insights.pkl (read by tn_export_json.py).
back: citizen idling summonses by violation quarter, how many are yours, median days violation -> hearing."""
import os, pandas as pd
from tn_data import RAW, build_items
if __name__ == '__main__':
    work = os.path.join(RAW, '..', 'work')
    cc = pd.read_pickle(os.path.join(work, 'cw_cit.pkl')).dropna(subset=['vdate'])
    cc = cc[cc.vdate >= '2022-10-01']
    it, _ = build_items()
    mine = it[(it.route == 'DEP') & (it.summons != '') & it.obs_from.notna()]
    yours = mine.obs_from.dt.to_period('Q').value_counts()
    cc = cc.assign(q=cc.vdate.dt.to_period('Q'), d=(cc.hdate - cc.vdate).dt.days)
    g = cc.groupby('q').agg(citizen_summonses=('ticket', 'size'), median_days_violation_to_hearing=('d', 'median')).reset_index()
    g['yours'] = g.q.map(yours).fillna(0).astype(int)
    g['vq'] = g.q.astype(str)
    pd.to_pickle({'back': g[['vq', 'citizen_summonses', 'yours', 'median_days_violation_to_hearing']]}, os.path.join(work, 'cw_insights.pkl'))
    print(g.tail(8).to_string(index=False))
