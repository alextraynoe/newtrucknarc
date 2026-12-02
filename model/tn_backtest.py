"""Leak-free backtest: rebuild what was known at past cutoffs, refit, forecast, score."""
import warnings; warnings.filterwarnings('ignore')
import numpy as np, pandas as pd, json
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import brier_score_loss, log_loss
from tn_data import *; from tn_model import *

CUTOFFS = ['2024-07-01', '2025-01-01', '2025-07-01', '2025-12-01', '2026-06-01']
GROUPS = ['complaint_pending', 'summons_pending', 'default_unpaid', 'liable_unpaid', 'resp_paid_unrequested', 'requested']

def prep(T, it, cw):
    st = state_asof(it, T)
    st['sp_level'] = np.minimum(1 + (st.sp_priors.fillna('').str.count('·') // 2), 3)
    return add_features(st, it, cw, T)

def cash_in(st, a, b):
    m = (st.paid_date > a) & (st.paid_date <= b)
    return st.paid_to_me.where(m, 0).fillna(0)

def direct_rows(st, T, H):
    X = pd.get_dummies(st.state).reindex(columns=GROUPS, fill_value=0).astype(float)
    for c in ['age_sub', 'age_hear', 'flag_level', 'true_level', 'charged_level', 'log_cw_n', 'cw_def_rate', 'cw_defpaid_rate',
              'own_def_rate', 'own_paid_rate', 'log_fleet', 'rental', 'out_of_state', 'dur_min', 'v_reefer', 'v_liftgate', 'cold']:
        X[c] = st[c].astype(float)
    X['paid_amt'] = np.where(st.state.isin(['resp_paid_unrequested', 'requested']), np.minimum(st.paid_amount, st.penalty), 0)
    X['pen'] = st.penalty.fillna(0)
    X['def'] = (st.result == 'DEFAULTED').astype(float) * st.state.isin(['default_unpaid']).astype(float)
    return X

def baseline(it, T, H, stT):
    """Naive: historical average cash per item by status, from items in that status H earlier."""
    T0 = pd.Timestamp(T) - pd.Timedelta(days=H)
    s0 = state_asof(it, T0); c = cash_in(s0, T0, pd.Timestamp(T))
    avg = c.groupby(s0.state).mean()
    return stT.state.map(avg).fillna(0)

def run(n=200):
    it, cw = build_items()
    out, cal, direct_train = [], {k: [] for k in ['issue', 'dismissed', 'default', 'pay_default', 'pay_liable', 'cash_6m']}, {}
    # pre-compute direct-model training rows on a 2-month grid
    grid = pd.date_range('2024-01-01', NOW - pd.Timedelta(days=183), freq='2MS')
    cache = {}
    for T0 in grid:
        s0 = prep(T0, it, cw); s0 = s0[s0.state.isin(GROUPS)]
        cache[T0] = (direct_rows(s0, T0, 183), cash_in(s0, T0, T0 + pd.Timedelta(days=183)).values)
    for T in map(pd.Timestamp, CUTOFFS):
        st = prep(T, it, cw); M = fit_all(st, it, cw, T)
        act, amt, when, aux = simulate(st, M, T, n=n)
        rec = {'cutoff': str(T.date()), 'regime': 'B (request queue)' if M['regimeB'] else 'A (pre-request log)', 'active_items': len(act)}
        for H, lab in [(183, '6m'), (365, '12m'), ((NOW - T).days, 'to_date')]:
            if T + pd.Timedelta(days=H) > NOW + pd.Timedelta(days=1): continue
            pred = np.where(when <= H, amt, 0).sum(0)
            actual = cash_in(st.loc[act.index], T, T + pd.Timedelta(days=H)).sum()
            rec[f'actual_{lab}'] = round(actual, 0); rec[f'stage_{lab}'] = round(pred.mean(), 0)
            rec[f'stage_{lab}_p10'] = round(np.percentile(pred, 10), 0); rec[f'stage_{lab}_p90'] = round(np.percentile(pred, 90), 0)
            if lab != 'to_date':
                rec[f'naive_{lab}'] = round(baseline(it, T, H, act).sum(), 0)
            if lab == '6m':
                tr = [cache[g] for g in grid if g + pd.Timedelta(days=183) <= T]
                if len(tr) >= 2:
                    Xtr = pd.concat([a for a, _ in tr]); ytr = np.concatenate([b for _, b in tr])
                    mdl = HistGradientBoostingRegressor(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=40).fit(Xtr, ytr)
                    rec['direct_6m'] = round(float(np.clip(mdl.predict(direct_rows(act, T, 183)), 0, None).sum()), 0)
                # per-item calibration of 'cash within 6 months'
                pc = (np.where(when <= 183, amt, 0) > 0).mean(1)
                yc = (cash_in(st.loc[act.index], T, T + pd.Timedelta(days=183)) > 0).values
                cal['cash_6m'].append(pd.DataFrame({'p': pc, 'y': yc, 'cutoff': T}))
        # stage-level outcomes that resolved after T (known now)
        nowst = it.set_index('item_id')
        a_ = act.copy(); a_['p_issue'] = aux['p_issue']; a_['p_dism'] = aux['p_dism']; a_['p_def'] = aux['p_def']
        cp = a_[(a_.state == 'complaint_pending') & a_.status.ne('Submitted') & a_.status.ne('Assigned to Reviewer')]
        cal['issue'].append(pd.DataFrame({'p': cp.p_issue, 'y': (cp.summons != '').astype(int), 'cutoff': T}))
        sp = a_[(a_.state.isin(['summons_pending', 'complaint_pending'])) & (a_.result != '') & (a_.summons != '') & (a_.route == 'DEP')]
        cal['dismissed'].append(pd.DataFrame({'p': sp.p_dism, 'y': (sp.result == 'DISMISSED').astype(int), 'cutoff': T}))
        sp2 = sp[sp.result != 'DISMISSED']
        cal['default'].append(pd.DataFrame({'p': sp2.p_def, 'y': (sp2.result == 'DEFAULTED').astype(int), 'cutoff': T}))
        for cls, stname in [('default', 'default_unpaid'), ('liable', 'liable_unpaid')]:
            u = act[act.state == stname]
            if len(u) == 0: continue
            pm = M['pay_' + cls]; pi = pm.pi(u); aT = u.age_hear.values; aN = (NOW - u.h0).dt.days.values
            sT, sN = 1 - pm.G(aT), 1 - pm.G(aN)
            if M['regimeB']: y = (u.paid_amount > 0).values
            else: y = (u.paid_date <= NOW).fillna(False).values          # cash event in regime A
            p = pi * (sT - sN) / (1 - pi + pi * sT)
            cal['pay_' + cls].append(pd.DataFrame({'p': p, 'y': y.astype(int), 'cutoff': T}))
        # error decomposition by stage at T (12m or to-date window)
        Hd = min(365, (NOW - T).days)
        pr = pd.Series(np.where(when <= Hd, amt, 0).mean(1), index=act.index)
        acx = cash_in(st.loc[act.index], T, T + pd.Timedelta(days=Hd))
        rec['by_state'] = pd.DataFrame({'pred': pr.groupby(act.state).sum(), 'actual': acx.groupby(act.state).sum()}).round(0).to_dict('index')
        out.append(rec); print(rec, flush=True)
    res = pd.DataFrame(out)
    calib = {k: pd.concat(v) for k, v in cal.items() if v}
    return res, calib

if __name__ == '__main__':
    res, calib = run()
    res.to_csv('../work/backtest_dollars.csv', index=False)
    rows = []
    for k, d in calib.items():
        d = d.dropna()
        for T, g in d.groupby('cutoff'):
            if g.y.nunique() < 2: continue
            base = np.full(len(g), d[d.cutoff < T].y.mean() if (d.cutoff < T).any() else g.y.mean())
            rows.append({'stage': k, 'cutoff': str(T.date()), 'n': len(g), 'brier_model': brier_score_loss(g.y, g.p.clip(0, 1)),
                         'brier_prior_rate': brier_score_loss(g.y, base), 'mean_p': g.p.mean(), 'obs_rate': g.y.mean()})
    pd.DataFrame(rows).round(4).to_csv('../work/backtest_brier.csv', index=False)
    pd.concat([d.assign(stage=k) for k, d in calib.items()]).to_pickle('../work/calib.pkl')
    print(pd.DataFrame(rows).round(3).to_string())
