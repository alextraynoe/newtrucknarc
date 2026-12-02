import warnings, time; warnings.filterwarnings('ignore')
import numpy as np, pandas as pd
from tn_data import *; from tn_model import *
def prep(T, it=None, cw=None):
    if it is None: it, cw = build_items()
    st = state_asof(it, T)
    st['sp_level'] = np.minimum(1 + (st.sp_priors.fillna('').str.count('·') // 2), 3) if 'sp_priors' in st else 1
    st = add_features(st, it, cw, T)
    return it, cw, st
if __name__ == '__main__':
    t=time.time(); it, cw, st = prep(NOW); M = fit_all(st, it, cw, NOW); print('fit', round(time.time()-t,1))
    print('issue rate', round(M['issue_rate'],3), 'admit share', round(M['admit_share'],3), 'q_flag', M['q_flag'], 'q_self', M['q_self'], 'rho', round(M['rho'],3), 'frontier', M['frontier'].date())
    for c in ['default','liable']:
        pm=M['pay_'+c]; print(c, 'k,lam', np.exp(pm.th[-2]).round(2), np.exp(pm.th[-1]).round(0), 'b0', pm.th[0].round(2))
    print('issue lags pct', np.percentile(M['issue_lags'],[5,25,50,75,95]))
    act, amt, when, aux = simulate(st, M, NOW, n=500)
    tot = amt.sum(0); print('items', len(act), 'total EV', tot.mean().round(0), 'P10/P90', np.percentile(tot,[10,90]).round(0))
    print(pd.Series(amt.mean(1), index=act.state.values).groupby(level=0).agg(['size','sum','mean']).round(1))
