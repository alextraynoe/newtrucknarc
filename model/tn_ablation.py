"""Lens ablations: train stage models as of TRAIN_T, test on outcomes that resolved after it."""
import warnings; warnings.filterwarnings('ignore')
import numpy as np, pandas as pd
from sklearn.metrics import log_loss, brier_score_loss
from tn_data import *; from tn_model import *
TRAIN_T = pd.Timestamp('2025-12-01')
def run():
    it, cw = build_items()
    st = add_features(state_asof(it, TRAIN_T), it, cw, TRAIN_T); now = add_features(state_asof(it, NOW), it, cw, TRAIN_T)
    dep = st[st.route == 'DEP']
    tasks = {}
    res = dep[(dep.state == 'closed_zero') | ((dep.summons != '') & (dep.issue_est <= TRAIN_T))]
    te = now.loc[dep[(dep.state == 'complaint_pending') & ~dep.status.isin(['Submitted', 'Assigned to Reviewer'])].index]
    tasks['issue'] = (res, res.summons != '', te, te.summons != '')
    tr = dep[(dep.result != '') & (dep.h0 <= TRAIN_T) & (dep.result != 'DISMISSED') & (dep.summons != '')]
    te = now.loc[dep[(dep.summons != '') & (dep.h0 > TRAIN_T) & (dep.result != '') & (dep.result != 'DISMISSED')].index]
    tasks['default'] = (tr, tr.result == 'DEFAULTED', te, te.result == 'DEFAULTED')
    # eventual payment among defaults: train on older hearings (age>=365 at TRAIN_T), test on newer ones now
    d_tr = now[(now.result == 'DEFAULTED') & (now.h0 <= TRAIN_T - pd.Timedelta(days=365))]
    d_te = now[(now.result == 'DEFAULTED') & (now.h0 > TRAIN_T - pd.Timedelta(days=365)) & (now.h0 <= NOW - pd.Timedelta(days=150))]
    tasks['default_pays'] = (d_tr, d_tr.paid_amount > 0, d_te, d_te.paid_amount > 0)
    rows = []
    for t, (Xtr, ytr, Xte, yte) in tasks.items():
        base = np.full(len(yte), np.mean(ytr))
        rows.append({'task': t, 'lenses': 'none (base rate)', 'n_train': len(Xtr), 'n_test': len(Xte),
                     'logloss': log_loss(yte, base, labels=[0, 1]), 'brier': brier_score_loss(yte, base)})
        for drop in [None] + list(LENSES):
            ls = [l for l in LENSES if l != drop]
            p = fit_logit(Xtr, ytr, ls).predict_proba(Xte)[:, 1]
            rows.append({'task': t, 'lenses': 'all' if drop is None else f'drop {drop}', 'n_train': len(Xtr), 'n_test': len(Xte),
                         'logloss': log_loss(yte, p, labels=[0, 1]), 'brier': brier_score_loss(yte, p)})
        for only in LENSES:
            p = fit_logit(Xtr, ytr, [only]).predict_proba(Xte)[:, 1]
            rows.append({'task': t, 'lenses': f'only {only}', 'n_train': len(Xtr), 'n_test': len(Xte),
                         'logloss': log_loss(yte, p, labels=[0, 1]), 'brier': brier_score_loss(yte, p)})
    r = pd.DataFrame(rows)
    allv = r[r.lenses == 'all'].set_index('task').logloss
    r['delta_vs_all'] = r.logloss - r.task.map(allv)   # >0 when dropping the lens hurts => lens helps
    return r, now
if __name__ == '__main__':
    r, now = run(); r.round(4).to_csv('../work/ablation.csv', index=False)
    print(r.round(4).to_string())
    # descriptive checks of beliefs
    d = now[(now.route == 'DEP') & (now.summons != '') & (now.result != '')]
    d = d.assign(paid=d.paid_amount > 0, dflt=d.result == 'DEFAULTED')
    old = d[d.h0 <= NOW - pd.Timedelta(days=300)]
    for c in ['fleet_bin', 'rental', 'out_of_state', 'entity', 'v_reefer', 'v_liftgate', 'v_bus', 'cold', 'borough', 'identity', 'flag_level', 'industrial_area']:
        print(c, old.groupby(c).agg(n=('paid', 'size'), default_rate=('dflt', 'mean'), paid_rate=('paid', 'mean')).round(3).to_dict('index'))
    print('dur bins', old.groupby(pd.cut(old.dur_min, [0, 3.2, 3.5, 4, 6, 200])).agg(n=('paid', 'size'), paid=('paid', 'mean')).round(3).to_dict('index'))
