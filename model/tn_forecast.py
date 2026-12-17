"""Run the forecast as of TN_NOW and write the workbook + plots.  python3 tn_forecast.py"""
import warnings; warnings.filterwarnings('ignore')
import os, numpy as np, pandas as pd
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from tn_data import *; from tn_model import *
OUT = os.environ.get('TN_OUT', os.path.join(os.path.dirname(__file__), '..', 'out')); os.makedirs(OUT, exist_ok=True)
STAGE_LABEL = {'complaint_pending': '1 Complaint pending DEP review', 'summons_pending': '2 Summons issued, hearing pending',
               'default_unpaid': '3a Defaulted, respondent unpaid', 'liable_unpaid': '3b Found liable, respondent unpaid',
               'resp_paid_unrequested': '4 Respondent paid - REQUEST PAYMENT', 'requested': '5 Requested, waiting on DEP',
               'self_pending': 'S Self-pursue, hearing pending'}

def drivers(act, M, aux):
    """Top 3 plain-language drivers per item (largest logit contributions + stage facts)."""
    out = []
    pm = M['default']; coef = None
    try:
        ct = pm.named_steps['x']; lr = pm.named_steps['m']; Z = ct.transform(act); names = ct.get_feature_names_out()
        coef = (np.asarray(Z.todense()) if hasattr(Z, 'todense') else Z) * lr.coef_[0]
    except Exception: pass
    nice = {'n__cw_def_rate': 'citywide default rate', 'n__cw_defpaid_rate': 'citywide pays-after-default rate', 'n__own_def_rate': 'defaulted on your past summonses',
            'n__own_paid_rate': 'paid your past summonses', 'n__log_fleet': 'fleet size', 'n__rental': 'rental/lease fleet', 'n__log_cw_n': 'many citywide idling cases',
            'n__cw_dism_rate': 'citywide dismissal rate', 'n__out_of_state': 'out-of-state company', 'n__plate_oos': 'out-of-state plate', 'n__hist_missing': 'no payment history'}
    for i in range(len(act)):
        r = act.iloc[i]; d = []
        if r.state == 'resp_paid_unrequested': d.append('respondent already paid; request now')
        if r.state == 'requested': d.append(f'in DEP queue since {r.req_date.date()}')
        lvl = r.charged_level if not np.isnan(r.charged_level) else r.flag_level
        if lvl and lvl > 1: d.append(f'{int(lvl)}{"nd" if lvl == 2 else "rd"}-offense penalty' + ('' if not np.isnan(r.charged_level) else ' (flagged)'))
        elif r.flag_level == 1 and r.true_level > 1 and r.state == 'complaint_pending': d.append('repeat plate but unflagged: DEP will likely charge 1st offense')
        if r.state in ('default_unpaid', 'liable_unpaid'): d.append(f'{int(r.age_hear)} days since hearing, still unpaid')
        if coef is not None and r.state in ('complaint_pending', 'summons_pending', 'self_pending', 'default_unpaid'):
            j = np.argsort(-np.abs(coef[i]))[:3]
            for k in j:
                if abs(coef[i, k]) < 0.08: continue
                nm = nice.get(names[k], names[k].split('__')[-1].replace('_', ' '))
                d.append(f'{nm} ({"more likely to default" if coef[i, k] > 0 else "less likely to default"})')
        out.append('; '.join(d[:3]))
    return out

def dq_report(it, st, M):
    c, p, r, dq, sp = load_sheets()
    rows = []
    add = lambda kind, item, detail: rows.append({'check': kind, 'item': item, 'detail': detail})
    s = st[st.route == 'DEP']
    for _, x in s[(s.status == 'NOV Sent to OATH') & (s.summons == '')].iterrows(): add('Missing summons number', x.complaint, 'Status says NOV sent but no summons number')
    for _, x in s[(s.summons != '') & (s.status != 'NOV Sent to OATH')].iterrows(): add('Status mismatch', x.summons, f'Has summons but status "{x.status}"')
    for _, x in s[s.late_fees < 0].iterrows(): add('Odd amount', x.summons, f'Negative late fee {x.late_fees:.0f}')
    for _, x in s[(s.penalty == 0) & (s.result != 'DISMISSED') & (s.result != '')].iterrows(): add('Odd amount', x.summons, f'Penalty $0 but result {x.result}')
    for _, x in s[(s.paid_amount > s.tva.fillna(0) + s.late_fees.fillna(0) + s.penalty.fillna(0)) & (s.paid_amount > 0)].iterrows():
        add('Odd amount', x.summons, f'Paid ${x.paid_amount:.0f} exceeds penalty+fees')
    for _, x in s[s.req_date.notna() & ~(s.paid_amount > 0)].iterrows(): add('Requested but OATH shows unpaid', x.summons, f'Requested {x.req_date.date()}; OATH paid_amount {x.paid_amount}')
    for _, x in s[s.paid_date.notna() & ~(s.paid_amount > 0)].iterrows(): add('DEP paid but OATH shows unpaid', x.summons, '')
    # payout reconciliation residuals
    pm = s[s.paid_to_me.notna()]
    exp = 0.25 * np.minimum(pm.paid_amount, pm.penalty)
    for (_, x), e in zip(pm.iterrows(), exp):
        if abs(x.paid_to_me - e) >= 0.01: add('Payout does not reconcile', x.summons, f'DEP paid ${x.paid_to_me:.2f}; 25% x min(paid ${x.paid_amount:.0f}, penalty ${x.penalty:.0f}) = ${e:.2f}')
    for _, x in p[p.dataset.str.strip() == ''].iterrows(): add('Paid tab: blank Dataset', x.summons, '')
    for _, x in r[r.dataset.str.strip() == ''].iterrows(): add('Requested tab: blank Dataset', x.summons, '')
    for _, x in r[~r.req_raw.str.contains(r'/\d{2,4}')].iterrows(): add('Requested tab: date without year (assumed 2025)', x.summons, x.req_raw)
    known = set(it.complaint)
    for _, x in dq[~dq.complaint.isin(known)].iterrows(): add('DQ tab complaint not in any filing tab', x.complaint, x.reason)
    dset = set(dq.complaint)
    for _, x in s[(s.status == 'Disqualified') & ~s.complaint.isin(dset)].iterrows(): add('Disqualified but no reason in DQ tab', x.complaint, '')
    ctp = s[s.status == 'Citizen to Pursue']; spc = set(sp.complaint)
    for _, x in ctp[~ctp.complaint.isin(spc) & ~ctp.complaint.isin(dset)].iterrows(): add('Citizen to Pursue, no self-pursue summons or reason', x.complaint, x.company)
    for _, x in s[(s.summons != '') & (s.hearing < NOW) & (s.result == '')].iterrows(): add('Hearing date passed, no result (likely rescheduled)', x.summons, f'hearing {x.hearing.date()}, status {x.hearing_status}')
    for _, x in s[(s.flag_level > 1) & (s.true_level == 1)].iterrows():
        add('Flagged repeat, no same-plate prior found in citywide extract', x.complaint, f'flag {x.flag_level}, plate {x.plate} (OATH name may differ: verify)')
    d = s[s.summons != ''].summons;
    for v in d[d.duplicated()].unique(): add('Duplicate summons number', v, '')
    return pd.DataFrame(rows)

def run(n=1000):
    it, cw = build_items()
    st = state_asof(it, NOW); st['sp_level'] = np.minimum(1 + (st.sp_priors.fillna('').str.count('·') // 2), 3)
    st = add_features(st, it, cw, NOW)
    M = fit_all(st, it, cw, NOW)
    act, amt, when, aux = simulate(st, M, NOW, n=n)
    paid_any = amt > 0
    ev = amt.mean(1)
    cash_dt = np.where(paid_any, when, np.nan)
    med_day = np.nanmedian(np.where(paid_any, cash_dt, np.nan), axis=1)
    th = np.where(aux['issued'], aux['t_hear'], np.nan)
    hear_day = np.nanmedian(th, axis=1)
    hear_lo = np.nanpercentile(th, 10, axis=1); hear_hi = np.nanpercentile(th, 90, axis=1)
    fm = lambda d: (NOW + pd.Timedelta(days=float(d))).strftime('%Y-%m') if not np.isnan(d) else ''
    item = pd.DataFrame({
        'item_id': act.item_id, 'route': act.route.map({'DEP': 'DEP (25%)', 'SELF': 'Self-pursue (50%)'}), 'identity': act.identity,
        'complaint': act.complaint, 'summons': act.summons, 'company': act.company, 'plate': act.plate,
        'observed': act.obs_from.dt.date, 'submitted': act.submitted.dt.date, 'hearing_date': act.hearing.dt.date,
        'current_stage': act.state.map(STAGE_LABEL), 'flagged_offense': act.flag_level, 'same_plate_priors_found': act.priors_eligible,
        'charged_offense': act.charged_level, 'P_summons': np.where(act.state == 'complaint_pending', aux['p_issue'], 1.0),
        'P_default': aux['p_def'], 'P_resp_pays_if_default': aux['pi_def'], 'P_any_payout': paid_any.mean(1),
        'expected_payout': ev, 'low_P10': np.percentile(amt, 10, axis=1), 'high_P90': np.percentile(amt, 90, axis=1),
        'max_possible': amt.max(1),
        'expected_hearing_month': [fm(d) if s in ('complaint_pending', 'summons_pending', 'self_pending') else '' for d, s in zip(hear_day, act.state)],
        'hearing_month_range': [f'{fm(a)} to {fm(b)}' if s == 'complaint_pending' and not np.isnan(a) else '' for a, b, s in zip(hear_lo, hear_hi, act.state)],
        'expected_payment_month': [(NOW + pd.Timedelta(days=d)).strftime('%Y-%m') if not np.isnan(d) else '' for d in med_day],
        'top_drivers': drivers(act, M, aux)}).round({'P_summons': 3, 'P_default': 3, 'P_resp_pays_if_default': 3, 'P_any_payout': 3,
                                                       'expected_payout': 2, 'low_P10': 2, 'high_P90': 2, 'max_possible': 2})
    item = item.sort_values('expected_payout', ascending=False)
    # monthly totals by route (simulation mean, P10, P90)
    mon = pd.period_range(NOW.to_period('M'), (NOW + pd.Timedelta(days=4000)).to_period('M'), freq='M')
    md = np.floor(np.where(paid_any, when, np.nan) / 30.4375)
    rows = []
    for route in ['DEP', 'SELF']:
        rmask = (act.route == route).values
        for k in range(int(np.nanmax(md[rmask])) + 1 if rmask.any() else 0):
            v = np.where((md == k) & rmask[:, None], amt, 0).sum(0)
            rows.append({'month': str(mon[k]), 'route': route, 'expected': v.mean(), 'P10': np.percentile(v, 10), 'P90': np.percentile(v, 90)})
    monthly = pd.DataFrame(rows)
    tot = amt.sum(0)
    yr = {}
    for route in ['DEP', 'SELF']:
        rmask = (act.route == route).values
        for y in range(NOW.year, NOW.year + 6):
            a0 = (pd.Timestamp(y, 1, 1) - NOW).days; a1 = (pd.Timestamp(y + 1, 1, 1) - NOW).days
            v = np.where(rmask[:, None] & (when >= a0) & (when < a1), amt, 0).sum(0)
            yr[(route, y)] = (v.mean(), np.percentile(v, 10), np.percentile(v, 90))
    by_stage = pd.DataFrame({'items': act.state.value_counts(), 'expected': pd.Series(ev, index=act.state.values).groupby(level=0).sum()})
    by_stage.index = by_stage.index.map(STAGE_LABEL)
    received = it.paid_to_me[~(it.paid_date > NOW)].sum()   # a payment scheduled for a future date is still to come
    summary = dict(expected_total=tot.mean(), P10=np.percentile(tot, 10), P50=np.percentile(tot, 50), P90=np.percentile(tot, 90),
                   DEP=amt[(act.route == 'DEP').values].sum(0).mean(), SELF=amt[(act.route == 'SELF').values].sum(0).mean(),
                   received_to_date=received, items=len(act), frontier=M['frontier'], dep_lag_recent=np.median(M['dep_lags']),
                   issue_rate=M['issue_rate'], admit_share=M['admit_share'])
    # action list: respondent paid, never requested, not paid by DEP
    acts = st[(st.route == 'DEP') & (st.paid_amount > 0) & st.req_date.isna() & st.paid_date.isna()].copy()
    acts['your_25pct'] = 0.25 * np.minimum(acts.paid_amount, acts.penalty)
    action = acts[['summons', 'identity', 'company', 'hearing', 'result', 'hearing_status', 'paid_amount', 'penalty', 'your_25pct']].sort_values('hearing')
    strag = st[(st.route == 'DEP') & (st.state == 'requested') & (st.req_date <= M['frontier'] - pd.Timedelta(days=30))][['summons', 'identity', 'company', 'req_date', 'paid_amount', 'penalty']]
    strag['your_25pct'] = 0.25 * np.minimum(strag.paid_amount, strag.penalty)
    dq = dq_report(it, st, M)
    return dict(item=item, monthly=monthly, yearly=yr, by_stage=by_stage, summary=summary, action=action, stragglers=strag, dq=dq,
                act=act, amt=amt, when=when, M=M, st=st, it=it)

def calib_plot(path):
    c = pd.read_pickle('../work/calib.pkl').dropna()
    stages = [s for s in ['issue', 'default', 'pay_default', 'pay_liable', 'cash_6m'] if s in set(c.stage)]
    fig, ax = plt.subplots(1, len(stages), figsize=(4 * len(stages), 4))
    for a, s in zip(ax, stages):
        d = c[c.stage == s]; b = pd.qcut(d.p.rank(method='first'), min(10, max(2, len(d) // 60)), labels=False)
        g = d.groupby(b).agg(p=('p', 'mean'), y=('y', 'mean'), n=('y', 'size'))
        a.plot([0, 1], [0, 1], color='#999', lw=1, ls='--'); a.plot(g.p, g.y, 'o-', color='#1f6fb2')
        for _, r in g.iterrows(): a.annotate(int(r.n), (r.p, r.y), fontsize=7, color='#555', xytext=(3, -8), textcoords='offset points')
        a.set_title({'issue': 'Summons issued', 'default': 'Defaults at hearing', 'pay_default': 'Defaulter pays (by now)',
                     'pay_liable': 'Liable respondent pays (by now)', 'cash_6m': 'Cash within 6 months'}[s], fontsize=10)
        a.set_xlabel('predicted'); a.set_ylabel('observed'); a.set_xlim(0, 1); a.set_ylim(0, 1)
    fig.suptitle('Backtest calibration (all cutoffs pooled; point labels = items per bin)', fontsize=11)
    fig.tight_layout(); fig.savefig(path, dpi=130); plt.close(fig)

if __name__ == '__main__':
    R = run()
    print({k: (round(v, 1) if isinstance(v, float) else v) for k, v in R['summary'].items()})
    print(R['by_stage'].round(0)); print(R['action']); print(len(R['dq']), R['dq'].check.value_counts())
    pd.to_pickle(R, '../work/forecast.pkl')
