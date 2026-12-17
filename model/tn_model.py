"""TRUCKNARC payout forecast — stage models, timing models, Monte Carlo."""
import os, numpy as np, pandas as pd
from scipy.optimize import minimize
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.pipeline import Pipeline
from sklearn.linear_model import LogisticRegression
from tn_data import (NOW, SCHED, DEP_SHARE, SELF_SHARE, ASSUME, respondent_history, known_resp_paid)

# ---- feature lenses (each is a hypothesis; ablations drop one at a time) --------------
LENSES = {
    'respondent': dict(num=['log_cw_n', 'cw_def_rate', 'cw_defpaid_rate', 'cw_dism_rate', 'log_own_n',
                            'own_def_rate', 'own_paid_rate', 'rental', 'out_of_state', 'plate_oos', 'hist_missing'],
                       cat=['entity']),
    'offense': dict(num=['flagged', 'repeat_eligible'], cat=[]),
    'vehicle_temp': dict(num=['v_reefer', 'v_liftgate', 'v_bus', 'v_van', 'v_tractor', 'v_exhaust',
                              'v_exempt_claim', 'cold', 'hot'], cat=[]),
    'evidence': dict(num=['dur_min'], cat=[]),
    'process': dict(num=['sub_delay_d', 'log_month_volume', 'school_idling'], cat=['identity']),
    'location': dict(num=['industrial_area'], cat=['borough']),
    'economics': dict(num=['log_fleet'], cat=['fleet_bin']),
}

def add_features(df, it, cw, T):
    h, self_c = respondent_history(it, cw, T)
    df = df.join(h, on='nn').merge(self_c, on='item_id', how='left').set_axis(df.index)
    for c_ in ['self_n', 'self_def', 'self_paid']: df[c_] = df[c_].fillna(0)
    n_ = df.own_n - df.self_n
    df['own_def_rate'] = (df.own_def_sum - df.self_def) / n_.replace(0, np.nan)
    df['own_paid_rate'] = (df.own_paid_sum - df.self_paid) / n_.replace(0, np.nan)
    df['own_n'] = n_
    df['hist_missing'] = (df.cw_n.fillna(0) + df.own_n.fillna(0) == 0).astype(int)
    for c, fill in [('cw_def_rate', .30), ('cw_defpaid_rate', .6), ('cw_dism_rate', .03), ('own_def_rate', .35), ('own_paid_rate', .65)]:
        df[c] = df[c].fillna(fill)
    df['log_cw_n'] = np.log1p(df.cw_n.fillna(0)); df['log_own_n'] = np.log1p(df.own_n.fillna(0))
    df['flagged'] = (df.flag_level > 1).astype(int); df['repeat_eligible'] = (df.true_level > 1).astype(int)
    df['log_month_volume'] = np.log1p(df.month_volume.fillna(0))
    df['dur_min'] = df.dur_min.fillna(3.4); df['sub_delay_d'] = df.sub_delay_d.fillna(1)
    for c in ['cold', 'hot', 'industrial_area']: df[c] = df[c].fillna(0)
    return df

def cols(lenses):
    num = sum([LENSES[l]['num'] for l in lenses], []); cat = sum([LENSES[l]['cat'] for l in lenses], [])
    return num, cat

def make_pipe(lenses, C=0.3):
    num, cat = cols(lenses)
    tr = [('n', StandardScaler(), num)] + ([('c', OneHotEncoder(handle_unknown='ignore', min_frequency=15), cat)] if cat else [])
    return Pipeline([('x', ColumnTransformer(tr)), ('m', LogisticRegression(C=C, max_iter=2000))])

class ConstModel:
    def __init__(self, p): self.p = p
    def fit(self, X, y): return self
    def predict_proba(self, X): return np.c_[1 - np.full(len(X), self.p), np.full(len(X), self.p)]

def fit_logit(X, y, lenses, C=0.3):
    y = np.asarray(y).astype(int)
    if len(y) < 30 or y.min() == y.max() or not lenses: return ConstModel((y.sum() + 1) / (len(y) + 2))
    return make_pipe(lenses, C).fit(X, y)

# ---- mixture-cure model for current-status payment data -----------------------------------
class CurePay:
    """P(paid by age a | x) = sigmoid(b·x) * (1 - exp(-(a/lam)^k)).  Fit on current-status
    data (paid yes/no at a known age), so unpaid-so-far is censored, never 'zero'."""
    def __init__(self, lenses, l2=1.0): self.lenses, self.l2 = lenses, l2
    def _X(self, df, fit=False):
        num, cat = cols(self.lenses)
        if not fit: cat = getattr(self, 'cat_', cat)
        if fit:
            cat = [c for c in cat if c != 'identity']      # identity == era == age: confounded
            self.cat_ = cat
            tr = [('n', StandardScaler(), num)] + ([('c', OneHotEncoder(handle_unknown='ignore', min_frequency=15, sparse_output=False), cat)] if cat else [])
            self.ct = ColumnTransformer(tr) if (num or cat) else None
            if self.ct is not None: self.ct.fit(df)
        X = self.ct.transform(df) if self.ct is not None else np.zeros((len(df), 0))
        return np.c_[np.ones(len(df)), np.asarray(X, float)]
    def fit(self, df, age, y):
        X = self._X(df, fit=True); age = np.clip(np.asarray(age, float), 1, None); y = np.asarray(y, float)
        def nll(th):
            b, lk, ll = th[:-2], th[-2], th[-1]
            pi = 1 / (1 + np.exp(-(X @ b))); F = 1 - np.exp(-(age / np.exp(ll)) ** np.exp(lk))
            p = np.clip(pi * F, 1e-6, 1 - 1e-6)
            return -(y * np.log(p) + (1 - y) * np.log(1 - p)).sum() + self.l2 * (b[1:] ** 2).sum()
        th0 = np.r_[0.5, np.zeros(X.shape[1] - 1), 0.0, np.log(150)]
        bnds = [(None, None)] * X.shape[1] + [(np.log(0.3), np.log(4)), (np.log(20), np.log(3000))]
        self.th = minimize(nll, th0, method='L-BFGS-B', bounds=bnds).x
        return self
    def params(self, df):
        X = self._X(df); b = self.th[:-2]
        return 1 / (1 + np.exp(-(X @ b))), np.exp(self.th[-2]), np.exp(self.th[-1])

class PooledCurePay(CurePay):
    """Two-step cure model on current-status data.  Step 1: pooled pi0 and Weibull timing G
    (no covariates, so era/age confounding can't distort timing).  Step 2: respondent features
    shift the eventual-payment probability with G held fixed."""
    def fit(self, df, age, y):
        a = np.clip(np.asarray(age, float), 1, None); y = np.asarray(y, float)
        def nll0(th):
            pi = 1 / (1 + np.exp(-th[0])); F = 1 - np.exp(-(a / np.exp(th[2])) ** np.exp(th[1]))
            p = np.clip(pi * F, 1e-6, 1 - 1e-6); return -(y * np.log(p) + (1 - y) * np.log(1 - p)).sum()
        t0 = minimize(nll0, [0.0, 0.0, np.log(200)], method='L-BFGS-B',
                      bounds=[(-6, 6), (np.log(0.3), np.log(3)), (np.log(20), np.log(3000))]).x
        self.k, self.lam = np.exp(t0[1]), np.exp(t0[2])
        X = self._X(df, fit=True); g = np.clip(self.G(a), 1e-3, 1)
        def nll(b):
            p = np.clip(g / (1 + np.exp(-(X @ b))), 1e-6, 1 - 1e-6)
            return -(y * np.log(p) + (1 - y) * np.log(1 - p)).sum() + self.l2 * (b[1:] ** 2).sum()
        self.b = minimize(nll, np.r_[t0[0], np.zeros(X.shape[1] - 1)], method='L-BFGS-B').x
        return self
    def G(self, a): return 1 - np.exp(-(np.clip(np.asarray(a, float), 0, None) / self.lam) ** self.k)
    def pi(self, df): return 1 / (1 + np.exp(-(self._X(df) @ self.b)))
    def sample_after(self, a0, rng):
        u = rng.random(len(a0)); s0 = np.exp(-(np.asarray(a0) / self.lam) ** self.k)
        return self.lam * (-np.log(u * s0)) ** (1 / self.k)

class EmpCurePay(CurePay):
    """P(paid by age a | x) = sigmoid(b·x) * G(a), where G is the empirical distribution of
    hearing->payment delays seen in dated evidence (request / DEP-paid dates). Unpaid items are
    current-status censored at their age, so recent summonses are not counted as zeros."""
    def __init__(self, lenses, delays, l2=1.0):
        super().__init__(lenses, l2); self.delays = np.sort(np.clip(np.asarray(delays, float), 1, None))
    def G(self, a):
        return np.searchsorted(self.delays, np.asarray(a, float), side='right') / max(len(self.delays), 1)
    def fit(self, df, age, y):
        X = self._X(df, fit=True); g = np.clip(self.G(np.clip(age, 1, None)), 1e-3, 1); y = np.asarray(y, float)
        def nll(b):
            p = np.clip(g / (1 + np.exp(-(X @ b))), 1e-6, 1 - 1e-6)
            return -(y * np.log(p) + (1 - y) * np.log(1 - p)).sum() + self.l2 * (b[1:] ** 2).sum()
        self.b = minimize(nll, np.r_[1.0, np.zeros(X.shape[1] - 1)], method='L-BFGS-B').x
        return self
    def pi(self, df): return 1 / (1 + np.exp(-(self._X(df) @ self.b)))
    def sample_after(self, a0, rng):
        """Delay > a0 drawn from G (tail beyond the data: a0 + Exp(365))."""
        out = np.empty(len(a0)); idx = np.searchsorted(self.delays, a0, side='right')
        for i, (a, j) in enumerate(zip(a0, idx)):
            out[i] = self.delays[rng.integers(j, len(self.delays))] if j < len(self.delays) else a + rng.exponential(365)
        return out

# ---- fitting everything as of T ---------------------------------------------------------
# Chosen on holdout (see tn_ablation.py): only respondent history (+ fleet size) beats base rates.
STAGE_LENSES = dict(issue=[], dism=[], default=['respondent', 'economics'], pay=['respondent', 'economics'])

def fit_all(st, it, cw, T, lenses=tuple(LENSES), stage_lenses=STAGE_LENSES):
    T = pd.Timestamp(T); lenses = list(lenses)
    SL = {k: [l for l in v if l in lenses] for k, v in stage_lenses.items()}
    M = {'T': T, 'lenses': lenses}
    dep = st[st.route == 'DEP']
    # 1) DEP issues a summons (vs DQ / declined) — complaints resolved by T
    res = dep[(dep.state != 'complaint_pending') & (dep.state != 'na')]
    res = res[res.resolve_est <= T]
    M['issue'] = fit_logit(res, res.summons != '', SL['issue'])
    M['issue_rate'] = (res.summons != '').mean()
    # 2) hearing outcome — summonses with a known result by T
    rk = dep[dep.state.isin(['default_unpaid', 'liable_unpaid', 'resp_paid_unrequested', 'requested', 'dep_paid', 'closed_zero'])
             & (dep.summons != '') & (dep.result != '')]
    M['dism'] = fit_logit(rk, rk.result == 'DISMISSED', SL['dism'])
    # a checked box in the description (lift gate, refrigeration, bus...) goes with a somewhat higher dismissal rate
    bx = rk.has_checkbox == 1; dz = rk.result == 'DISMISSED'
    p0 = dz[~bx].mean() if (~bx).sum() else 0.02
    M['checkbox_dism'] = max(0.0, (dz[bx].sum() + 100 * p0) / (bx.sum() + 100) - p0)
    nd = rk[rk.result != 'DISMISSED']
    M['default'] = fit_logit(nd, nd.result == 'DEFAULTED', SL['default'])
    recent = nd[(nd.h0 > T - pd.Timedelta(days=365)) & (nd.result != 'DEFAULTED')]
    recent = recent if len(recent) >= 30 else nd[nd.result != 'DEFAULTED']
    M['admit_share'] = (recent.result == 'ADMIT IN-VIO').mean()
    # 3) respondent pays — cure models on current-status data
    regimeB = T >= pd.Timestamp('2025-10-15')
    M['regimeB'] = regimeB
    for cls, mask in [('default', nd.result == 'DEFAULTED'), ('liable', nd.result.isin(['IN VIOLATION', 'STIPULATED', 'SETTL IN-VIO']))]:
        d = nd[mask & (nd.age_hear > 0)]
        if regimeB:
            y = known_resp_paid(d, T)
            ev = d[(d.req_date <= T) | (d.paid_date <= T)]
            dl = (pd.concat([ev.req_date, ev.paid_date], axis=1).min(axis=1) - ev.h0).dt.days - 14
        else:
            y = (d.paid_date <= T).fillna(False).values        # old regime: cash itself is the event
            ev = d[d.paid_date <= T]; dl = (ev.paid_date - ev.h0).dt.days
        M['pay_' + cls] = PooledCurePay(SL['pay'], l2=3.0).fit(d, d.age_hear.values, y)
    if not regimeB:   # admits: cash arrives with a lag after hearing (no request log back then)
        a = nd[(nd.result == 'ADMIT IN-VIO') & (nd.paid_date <= T)]
        M['admit_cash_lag'] = np.clip((a.paid_date - a.h0).dt.days.values, 0, None) if len(a) > 20 else np.array([250.])
        a2 = nd[(nd.result == 'ADMIT IN-VIO') & (nd.h0 <= T - pd.Timedelta(days=400))]
        M['admit_cash_rate'] = (a2.paid_date <= T).mean() if len(a2) > 20 else 0.95
    # default collected fraction (min(paid, penalty)/penalty) among paid defaults
    dfp = nd[(nd.result == 'DEFAULTED') & (nd.paid_amount > 0) & ((nd.paid_date <= T) | (T >= NOW))]
    fr = (np.minimum(dfp.paid_amount, dfp.penalty) / dfp.penalty).dropna().values
    M['def_frac'] = fr if len(fr) > 10 else np.array([1.0] * 8 + [0.82, 0.35])
    # 4) issuance lag from DEP's citywide behaviour (all citizen filers): violation -> first
    #    hearing for summonses DEP issued in the 365 days before T (issue ~ hearing - 60d)
    try:
        cc = pd.read_pickle(os.path.join(os.path.dirname(__file__), '..', 'work', 'cw_cit.pkl'))
        ie = cc.hdate - pd.Timedelta(days=60)
        rec = cc[(ie <= T) & (ie > T - pd.Timedelta(days=365))]
        M['issue_lags_cw'] = np.sort(((rec.hdate - pd.Timedelta(days=60)) - rec.vdate).dt.days.clip(lower=0).dropna().values)
    except Exception: M['issue_lags_cw'] = None
    # (own lags kept for comparison)
    iss = dep[(dep.summons != '') & (dep.issue_est <= T) & (dep.issue_est > T - pd.Timedelta(days=365))]
    M['issue_lags'] = np.sort((iss.issue_est - iss.submitted).dt.days.dropna().values) if len(iss) > 20 else \
        np.sort((dep[(dep.summons != '') & (dep.issue_est <= T)].issue_est - dep[(dep.summons != '') & (dep.issue_est <= T)].submitted).dt.days.dropna().values)
    # repeat-offense charging behaviour
    ch = dep[(dep.summons != '') & dep.charged_level.notna() & (dep.issue_est <= T)]
    fl = ch[ch.flag_level > 1]; M['q_flag'] = ((fl.charged_level >= fl.flag_level).sum() + 1, (fl.charged_level < fl.flag_level).sum() + 0.5)
    un = ch[(ch.flag_level == 1) & (ch.true_level > 1)]; M['q_self'] = ((un.charged_level > 1).sum() + 1, (un.charged_level == 1).sum() + 1)
    # 5) DEP payment queue (frontier on request date)
    if regimeB:
        pq = st[(st.paid_date <= T) & st.req_date.notna()]
        fr_ = pq.groupby('paid_date').req_date.max().sort_index().cummax()
        f_now = fr_.iloc[-1]; win = fr_[fr_.index >= T - pd.Timedelta(days=300)]
        if len(win) >= 3:
            x = (win.index - win.index[0]).days.values; yv = (win.values - win.values[0]).astype('timedelta64[D]').astype(float)
            rho = np.polyfit(x, yv, 1)[0]
        else: rho = 0.65
        M['frontier'], M['rho'] = f_now, float(np.clip(rho, 0.3, 1.3))
        rp_ = pq[pq.paid_date > T - pd.Timedelta(days=180)]
        rp_ = rp_ if len(rp_) >= 20 else pq.sort_values('paid_date').tail(40)
        M['dep_lags'] = np.sort((rp_.paid_date - rp_.req_date).dt.days.clip(lower=20).values)
    return M

# ---- Monte Carlo ------------------------------------------------------------------------
def _p(model, X):
    return model.predict_proba(X)[:, 1]

def simulate(st, M, T, n=1000, seed=7, horizon_days=4000):
    """Simulate every active item from its current stage to cash. Returns (amount, date) arrays."""
    rng = np.random.default_rng(seed); T = pd.Timestamp(T)
    act = st[st.state.isin(['complaint_pending', 'summons_pending', 'default_unpaid', 'liable_unpaid',
                            'resp_paid_unrequested', 'requested', 'self_pending'])].copy()
    N = len(act); day = lambda s: (pd.to_datetime(s) - T).dt.days.values.astype(float)
    S = act.state.values
    # parameter uncertainty, one draw per simulation
    lg = lambda p: np.log(np.clip(p, 1e-4, 1 - 1e-4) / (1 - np.clip(p, 1e-4, 1 - 1e-4)))
    sg = lambda z: 1 / (1 + np.exp(-z))
    sh_issue, sh_def, sh_pay = (rng.normal(0, s, n) for s in (0.25, 0.25, 0.35))
    q_flag = rng.beta(*M['q_flag'], n); q_self = rng.beta(*M['q_self'], n)
    rho = np.clip(rng.normal(M.get('rho', 0.65), 0.12, n), 0.3, 1.3)
    lag_scale = rng.normal(1.0, 0.08, n)
    amt = np.zeros((N, n)); when = np.full((N, n), np.nan)
    # stage probabilities per item
    p_issue = _p(M['issue'], act); p_dism = _p(M['dism'], act); p_def = _p(M['default'], act)
    p_dism = p_dism + M.get('checkbox_dism', 0) * act.has_checkbox.values
    pi_d = M['pay_default'].pi(act); pi_l = M['pay_liable'].pi(act)
    # ---------- start dates of the 'hearing' event ----------
    t_hear = np.full((N, n), np.nan)
    # (a) complaints: issued?  when?
    a = (S == 'complaint_pending'); ia = np.where(a)[0]
    age = act.age_sub.values.astype(float)
    lags = M['issue_lags_cw'] if M.get('issue_lags_cw') is not None and len(M['issue_lags_cw']) > 500 else M['issue_lags']
    issued = np.zeros((N, n), bool)
    if len(ia):
        z = lg(p_issue[ia])[:, None] + sh_issue[None, :]
        issued[ia] = rng.random((len(ia), n)) < sg(z)
        for j, i in enumerate(ia):
            cand = lags[lags > age[i]]
            if len(cand) >= 5: L = rng.choice(cand, n)
            else: L = age[i] + rng.exponential(120, n)
            L = age[i] + (L - age[i]) * lag_scale
            t_hear[i] = (L - age[i]) + ASSUME['issue_to_first_hearing_days']
    # (b) summons with hearing pending
    b = (S == 'summons_pending') | (S == 'self_pending'); ib = np.where(b)[0]
    issued[ib] = True
    hd = day(act.hearing)
    for i in ib:
        t_hear[i] = hd[i] if hd[i] > 0 else rng.uniform(*ASSUME['reschedule_wait_days'], n)
    # charged offense level
    lvl = np.ones((N, n), int)
    known_lvl = act.charged_level.values
    flag = act.flag_level.values; true = act.true_level.values
    sp_lvl = act.get('sp_level', pd.Series(1, index=act.index)).values
    for i in range(N):
        if S[i] == 'self_pending': lvl[i] = sp_lvl[i]
        elif not np.isnan(known_lvl[i]): lvl[i] = int(known_lvl[i])
        elif flag[i] > 1: lvl[i] = np.where(rng.random(n) < q_flag, flag[i], 1)
        elif true[i] > 1: lvl[i] = np.where(rng.random(n) < q_self, true[i], 1)
    pen_adm = np.vectorize(lambda l: SCHED[l][0])(lvl); pen_def = np.vectorize(lambda l: SCHED[l][1])(lvl)
    # ---------- hearing outcome for those not yet decided ----------
    undecided = a[:, None] & issued | b[:, None]
    dism = rng.random((N, n)) < p_dism[:, None]
    dflt = rng.random((N, n)) < sg(lg(p_def)[:, None] + sh_def[None, :])
    admit = rng.random((N, n)) < M['admit_share']
    outcome = np.full((N, n), '', dtype=object)
    outcome[undecided & dism] = 'D'
    outcome[undecided & ~dism & dflt] = 'F'
    outcome[undecided & ~dism & ~dflt & admit] = 'A'
    outcome[undecided & ~dism & ~dflt & ~admit] = 'L'
    du = S == 'default_unpaid'; lu = S == 'liable_unpaid'
    outcome[du] = 'F'; outcome[lu] = 'L'
    t_hear[du | lu] = 0.0
    hear_age = np.where(du | lu, act.age_hear.values.astype(float), 0.0)[:, None] * np.ones((1, n))
    # ---------- respondent payment ----------
    t_pay = np.full((N, n), np.nan); collected_pen = np.zeros((N, n))
    def weib_after(k, lam, a0, size):     # sample T > a0 from Weibull(k, lam)
        u = rng.random(size); s0 = np.exp(-(a0 / lam) ** k)
        return lam * (-np.log(u * s0)) ** (1 / k)
    for code, pi, pm, penarr in [('F', pi_d, M['pay_default'], pen_def), ('L', pi_l, M['pay_liable'], pen_adm)]:
        m = outcome == code
        if not m.any(): continue
        rows, colsj = np.where(m)
        a0 = np.maximum(hear_age[rows, colsj], 0)
        z = lg(pi[rows]) + sh_pay[colsj]
        piv = sg(z); s0 = 1 - pm.G(a0)
        p_eventual = piv * s0 / (1 - piv + piv * s0)          # condition on unpaid so far
        pays = rng.random(len(rows)) < p_eventual
        tp = pm.sample_after(a0, rng) - a0
        t_pay[rows[pays], colsj[pays]] = t_hear[rows[pays], colsj[pays]] + tp[pays]
        if code == 'F':
            fr = rng.choice(M['def_frac'], len(rows))
            known_paid = act.penalty.values[rows]
            base = np.where(np.isnan(known_paid) | (S[rows] == 'self_pending'), penarr[rows, colsj], known_paid)
            collected_pen[rows, colsj] = np.where(S[rows] == 'self_pending', base, fr * base)
        else:
            known_pen = act.penalty.values[rows]
            collected_pen[rows, colsj] = np.where(np.isnan(known_pen) | (known_pen == 0), penarr[rows, colsj], known_pen)
    mA = outcome == 'A'
    rows, colsj = np.where(mA)
    t_pay[rows, colsj] = t_hear[rows, colsj] - rng.uniform(0, 20, len(rows))
    collected_pen[rows, colsj] = pen_adm[rows, colsj]
    # already-paid respondents
    rp = (S == 'resp_paid_unrequested') | (S == 'requested')
    t_pay[rp] = 0.0
    pa, pn = act.paid_amount.values.astype(float), act.penalty.values.astype(float)
    pn = np.where(np.isnan(pn) | (pn == 0), SCHED[1][0], pn)   # requested before OATH's export shows the payment
    collected_pen[rp] = np.where(pa > 0, np.minimum(pa, pn), pn)[rp][:, None]
    # ---------- request + DEP queue (or old-regime cash lag) ----------
    selfm = (S == 'self_pending')
    t_cash = np.full((N, n), np.nan)
    if M['regimeB']:
        req = t_pay + rng.exponential(ASSUME['request_delay_mean_days'], (N, n)) + 2
        req = np.maximum(req, 1.0)
        rq = S == 'requested'
        req[rq] = day(act.req_date)[rq][:, None]
        # DEP pays requests roughly first-in-first-out.  Wait = a recently observed
        # request->payment lag, plus drift: the lag grows by (1 - rho) per day of calendar time
        # if DEP processes fewer than one request-day per day (rho ~ U(0.6, 1.0)).
        f0 = (M['frontier'] - T).days; L = M['dep_lags']
        rho_u = rng.uniform(0.6, 1.0, n)
        L0 = rng.choice(L, (N, n))
        tc = req + L0 + (1 - rho_u)[None, :] * np.maximum(req + L0, 0)
        rq_rows = np.where(rq)[0]; behind = np.zeros((N, n), bool)
        # Already in the queue: distance behind the frontier / how fast the frontier has actually been
        # moving. (A flat recent lag put these 20-90 days too early in every backtest, 12/16/2026.)
        rho_q = np.clip(M['rho'] * rng.uniform(0.85, 1.15, n), 0.3, 1.3)
        for i in rq_rows:
            if req[i, 0] <= f0 - 30:                        # passed by the frontier: straggler
                behind[i] = True
                tc[i] = np.where(rng.random(n) < 0.8, rng.uniform(30, 270, n), np.nan)
            else:
                tc[i] = max(req[i, 0] - f0, 0) / rho_q + rng.uniform(0, 30, n)
        tc = np.where(behind, tc, np.maximum(tc, 5))
        t_cash = np.where(np.isnan(t_pay), np.nan, tc)
        share = DEP_SHARE
    else:
        t_cash = t_pay.copy()           # pay curve was fitted on cash dates in this regime
        mA_ = mA | (rp & (act.result.values == 'ADMIT IN-VIO'))[:, None]
        lagA = rng.choice(M['admit_cash_lag'], (N, n))
        t_cash = np.where(mA, t_hear + lagA, t_cash)
        okA = rng.random((N, n)) < M['admit_cash_rate']
        t_cash = np.where(mA & ~okA, np.nan, t_cash)
        t_cash[rp] = rng.uniform(30, 240, (rp.sum(), n))
    # self-pursue: 50% of penalty, paid by the city a few months after the respondent pays
    if selfm.any():
        t_cash[selfm] = t_pay[selfm] + rng.uniform(*ASSUME['self_pursue_city_lag_days'], (selfm.sum(), n))
    payout = np.where((act.route == 'SELF').values[:, None], SELF_SHARE, DEP_SHARE) * collected_pen
    ok = ~np.isnan(t_cash) & (t_cash <= horizon_days) & (payout > 0)
    amt[ok] = payout[ok]; when[ok] = t_cash[ok]
    when = np.where(ok, np.maximum(when, 1), np.nan)
    return act, amt, when, dict(t_hear=t_hear, issued=issued, p_issue=p_issue, p_dism=p_dism, p_def=p_def, pi_def=pi_d, pi_liab=pi_l, outcome=outcome, lvl=lvl)
