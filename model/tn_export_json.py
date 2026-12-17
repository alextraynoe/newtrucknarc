"""Export ../work/forecast.pkl -> forecast.json for the dashboard.  python3 tn_export_json.py [out_path]"""
import sys, json, numpy as np, pandas as pd
from tn_data import NOW
def clean(v):
    if isinstance(v, (np.integer,)): return int(v)
    if isinstance(v, (np.floating,)): return None if np.isnan(v) else round(float(v), 2)
    if isinstance(v, (pd.Timestamp,)): return None if pd.isna(v) else v.strftime('%Y-%m-%d')
    if isinstance(v, float) and np.isnan(v): return None
    return v
def recs(df): return [{k: clean(v) for k, v in r.items()} for r in df.to_dict('records')]
def main(out='forecast.json'):
    R = pd.read_pickle('../work/forecast.pkl'); S = R['summary']; M = R['M']
    it = R['item'].copy()
    for c in ['observed', 'submitted', 'hearing_date']: it[c] = it[c].astype(str).replace({'NaT': None, 'None': None, 'nan': None})
    mon = R['monthly'].pivot(index='month', columns='route', values='expected').fillna(0)
    lo = R['monthly'].groupby('month').P10.sum(); hi = R['monthly'].groupby('month').P90.sum()
    by_month = [{'month': m, 'dep': round(r.get('DEP', 0), 2), 'self': round(r.get('SELF', 0), 2), 'total': round(r.sum(), 2),
                 'p10_approx': round(lo.get(m, 0), 2), 'p90_approx': round(hi.get(m, 0), 2)} for m, r in mon.iterrows() if r.sum() > 0.5]
    by_year = [{'year': y, 'route': r, 'expected': round(v[0], 2), 'p10': round(v[1], 2), 'p90': round(v[2], 2)} for (r, y), v in R['yearly'].items()]
    st = R['st']
    # the audit judges against what could have been known on the filming day (known_level); the forecast itself keeps true_level
    st = st.assign(audit_level=st.known_level, audit_priors=st.priors_known)
    tiers = st[(st.route == 'DEP') & ((st.flag_level != st.audit_level) | (st.charged_level.notna() & (st.charged_level < st.audit_level)))]
    tiers = tiers[['item_id', 'complaint', 'summons', 'company', 'plate', 'state', 'flag_level', 'audit_level', 'charged_level', 'audit_priors']]
    tiers = tiers.rename(columns={'audit_level': 'true_level', 'audit_priors': 'priors_eligible'})
    tiers = tiers.assign(issue=np.select([tiers.flag_level > tiers.true_level, (tiers.flag_level < tiers.true_level) & (tiers.state == 'complaint_pending'),
                                          tiers.charged_level.notna() & (tiers.charged_level < tiers.true_level)],
                                         ['flag higher than priors found', 'unflagged/under-flagged repeat (pending)', 'charged below true offense level'], 'other'))
    try: ci = pd.read_pickle('../work/cw_insights.pkl'); ci = {k: recs(v.astype({c: str for c in v.columns if v[c].dtype == 'O'})) for k, v in ci.items()}
    except FileNotFoundError: ci = {}
    out_obj = {
        'schema_version': 1, 'generated_at': pd.Timestamp.now().strftime('%Y-%m-%dT%H:%M'), 'as_of': NOW.strftime('%Y-%m-%d'),
        'summary': {'expected_total': round(S['expected_total'], 2), 'p10': round(S['P10'], 2), 'p50': round(S['P50'], 2), 'p90': round(S['P90'], 2),
                    'dep': round(S['DEP'], 2), 'self_pursue': round(S['SELF'], 2), 'received_to_date': round(S['received_to_date'], 2), 'active_items': int(S['items'])},
        'queue': {'frontier_request_date': S['frontier'].strftime('%Y-%m-%d'), 'recent_lag_days_median': float(S['dep_lag_recent']),
                  'recent_lags_days': [int(x) for x in M['dep_lags']], 'drift_rho_range': [0.6, 1.0]},
        'by_stage': recs(R['by_stage'].reset_index().rename(columns={'index': 'stage'})),
        'by_month': by_month, 'by_year': by_year,
        'items': recs(it), 'actions_request_now': recs(R['action']), 'followup_skipped_by_dep': recs(R['stragglers']),
        'tiers_audit': recs(tiers), 'data_quality': recs(R['dq']), 'citywide_insights': ci}
    json.dump(out_obj, open(out, 'w'), separators=(',', ':'), default=str)
    print('wrote', out, len(it), 'items')
if __name__ == '__main__': main(*(sys.argv[1:]))
