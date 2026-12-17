"""TRUCKNARC payout forecast — data layer.

Loads the sheet tabs (CSV exports) + citywide OATH extract + weather, builds one row per
item (complaint / summons) with features, and reconstructs what was known as of any cutoff.
"""
import re, os, io
import numpy as np, pandas as pd

RAW = os.environ.get('TN_RAW', os.path.join(os.path.dirname(__file__), '..', 'raw'))
NOW = pd.Timestamp(os.environ.get('TN_NOW', '2026-12-02'))

# ---- fixed payout facts -------------------------------------------------------------
SCHED = {1: (350, 1000), 2: (440, 1500), 3: (600, 2000)}   # (admit/sustained, default)
LEVEL_BY_TVA = {350: 1, 440: 2, 600: 3}
DEP_SHARE, SELF_SHARE = 0.25, 0.50
WINDOW_CHANGE = pd.Timestamp('2023-04-26')                  # 2y -> 3y repeat window
LIABLE = {'ADMIT IN-VIO', 'IN VIOLATION', 'STIPULATED', 'SETTL IN-VIO', 'POP IN-VIOL'}

# ---- assumptions (flagged in the report) -------------------------------------------
ASSUME = dict(
    issue_to_first_hearing_days=60,   # NOV issued ~60d before first hearing date
    request_delay_mean_days=21,       # you email DEP ~3 weeks after a respondent pays
    self_pursue_city_lag_days=(60, 120),  # city pays your 50% this long after respondent pays
    reschedule_wait_days=(30, 150),   # result date for hearings already past but unresolved
)

# Sentences the app's description checkboxes add (lift gate, processing device, loading dock, no plates, refrigeration, bus, drive-away / engine-off views).
CHECKBOX_RE = '|'.join([r'lift ?gate (?:was )?not', r'no lift ?gate', r'processing device (?:was )?(?:not|in use)', r'no processing device', r'loading dock', r'no plates displayed',
                        r'refrigerat', r'reefer', r'not loading or unloading passengers', r'no passengers were being loaded', r'as (?:the )?(?:vehicle|it) (?:began|started) to drive', r'as the engine was turned off'])
STOP = r'\b(INC|LLC|CORP|CORPORATION|CO|COMPANY|LTD|LP|L P|THE|OF|AND|D B A|DBA|INCORPORATED|LIMITED)\b'
def nname(s):
    s = re.sub(r'[^A-Z0-9 ]', ' ', str(s).upper()); s = re.sub(STOP, ' ', s)
    return re.sub(r'\s+', ' ', s).strip()
def nplate(s): return re.sub(r'[^A-Z0-9]', '', str(s).upper())
# Same wording rules as the dashboard's detectOffense(): "May be 3rd or subsequent offense", "Possible 3rd/subsequent offense", "2nd offense"… but not "3rd Ave".
FLAG_RE = {3: r'(?:3rd|third)(?:(?:[\s,]+or[\s,]+|\s*/\s*)subsequent)?[\s\-]*offen[cs]e',
           2: r'(?:2nd|second)(?:(?:[\s,]+or[\s,]+|\s*/\s*)subsequent)?[\s\-]*offen[cs]e'}
def flag_levels(desc):
    d = desc.fillna('').str.lower()
    return pd.Series(np.select([d.str.contains(FLAG_RE[3]), d.str.contains(FLAG_RE[2])], [3, 2], 1), index=desc.index).astype(int)
def money(s):
    s = str(s).replace('$', '').replace(',', '').strip()
    try: return float(s)
    except ValueError: return np.nan
def dt(s):
    s = str(s).strip()
    return pd.to_datetime(s.replace(',', ''), errors='coerce') if s else pd.NaT
def short_date(s, default_year=2025):
    m = re.match(r'(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?', str(s).strip())
    if not m: return pd.NaT
    y = int(m[3]) if m[3] else default_year; y = y + 2000 if y < 100 else y
    try: return pd.Timestamp(y, int(m[1]), int(m[2]))
    except ValueError: return pd.NaT

# ---- loading ------------------------------------------------------------------------
def load_sheets(raw=RAW):
    out = {}
    for tab, ident in [('ATNYC', 'ATNYC'), ('AT', 'AT'), ('MBT', 'MBT')]:
        d = pd.read_csv(f'{raw}/{tab}.csv', dtype=str).fillna(''); d['identity'] = ident; out[tab] = d
    c = pd.concat(out.values(), ignore_index=True)
    p = pd.read_csv(f'{raw}/Paid.csv', dtype=str).fillna('')
    p = p.iloc[:, :4]  # the tab can grow extra columns on the right
    p.columns = ['summons', 'paid_to_me', 'paid_raw', 'dataset']
    p['summons'] = p.summons.str.strip().str.upper(); p['paid_to_me'] = p.paid_to_me.map(money)
    p['paid_date'] = p.paid_raw.map(lambda s: short_date(s))
    r = pd.read_csv(f'{raw}/Requested.csv', dtype=str).fillna('')
    r = r.iloc[:, :3]  # the tab can grow extra columns on the right (payment portal data)
    r.columns = ['summons', 'req_raw', 'dataset']
    r['summons'] = r.summons.str.strip().str.upper()
    # yearless request dates ('9/17', '10/5 - #2') sit above the 12/2025 rows -> 2025
    r['req_date'] = r.req_raw.map(lambda s: short_date(s.split(' - ')[0], 2025))
    dq = pd.read_csv(f'{raw}/dq.txt', sep='|', header=None, names=['complaint', 'reason'], dtype=str)
    sp = pd.read_csv(f'{raw}/selfpursue.txt', sep='|', header=None, dtype=str,
                     names=['summons', 'company', 'hearing', 'complaint', 'prior1', 'prior2']).fillna('')
    return c, p, r, dq, sp

def load_citywide(raw=RAW):
    names = pd.read_csv(f'{raw}/cw_names.csv', dtype={'zip': str})
    agg = pd.read_csv(f'{raw}/cw_agg.csv')
    pl = pd.read_csv(f'{raw}/cw_plates.csv', dtype={'ticket': str, 'plate': str}, parse_dates=['vdate', 'hdate'])
    w = pd.read_csv(f'{raw}/weather.csv', parse_dates=['date'])
    names['nn'] = names.nn if 'nn' in names else names.name.map(nname)
    agg['nn'] = agg.nn if 'nn' in agg else agg.name.map(nname); pl['nn'] = pl.name.map(nname)
    pl['np'] = pl.plate.map(nplate)
    pl['pstate'] = pl.pstate.fillna('') if 'pstate' in pl else ''
    agg['qend'] = pd.PeriodIndex(agg.q, freq='Q').to_timestamp(how='end').normalize()
    return names, agg, pl, w

# ---- item table ---------------------------------------------------------------------
VEH = {'reefer': r'reefer|refrig|freezer', 'liftgate': r'lift ?gate', 'bus': r'\bbus\b|coach',
       'van': r'\bvan\b', 'truck': r'\btruck\b', 'tractor': r'tractor|semi\b|trailer',
       'exhaust': r'exhaust|smoke', 'exempt_claim': r'not in process|not in use|not loading|not .*operat|variance|has no|not powering',
       'school_park': r'school|park|\bps\b|p\.s\.'}
RENTAL = r'RENT|LEAS|PENSKE|RYDER|U-HAUL|UHAUL|HERTZ|ENTERPRISE|EAN HOLD|BUDGET|AVIS|HUB TRUCK|FLEET TRUST|GELCO|DONLEN|MERCHANTS|WHEELS|ELEMENT FLEET|ARI FLEET|LEASEPLAN|LEASE PLAN'
CITY = r'^(?:CITY OF NEW YORK|NEW YORK CITY|NYC (?:DEPT|DEPARTMENT)|DEPARTMENT OF SANITATION|NYC TRANSIT|NEW YORK CITY TRANSIT|NYC HOUSING AUTHORITY|NEW YORK CITY HOUSING|BOARD OF EDUCATION|NYPD|FDNY)'
INDUSTRIAL_ZIPS = {'10474', '11237', '11385', '11378', '11222', '11231', '11232', '11101', '11104', '11434', '11413', '10454', '10455', '10451', '11220', '11206', '11211'}

def build_items(raw=RAW):
    c, p, r, dq, sp = load_sheets(raw)
    names, agg, pl, w = load_citywide(raw)
    it = pd.DataFrame({
        'identity': c.identity, 'complaint': c['Complaint Number'].str.strip(), 'company': c['Company Name'],
        'status': c.Status, 'summons': c['Summons Number'].str.strip().str.upper(),
        'submitted': c['Date Submitted'].map(dt), 'hearing': c['Hearing Date'].map(dt),
        'obs_from': c['From'].map(dt), 'obs_to': c['To'].map(dt),
        'plate': c['License Plate'], 'plate_state': c['License State'].str.upper(),
        'comp_state': c['Company State'].str.upper().str.strip(), 'comp_zip': c['Company Zip'].str[:5],
        'desc': c.Description, 'section': c['Section Code'].str.lower(), 'borough': c['Borough of Occurrence'],
        'idling_loc': c['Idling Location'], 'lat': pd.to_numeric(c.Latitude, errors='coerce'),
        'lon': pd.to_numeric(c.Longitude, errors='coerce'),
        'hearing_status': c.hearing_status, 'result': c.hearing_result, 'compliance': c.compliance_status,
        'paid_amount': c.paid_amount.map(money), 'tva': c.total_violation_amount.map(money),
        'penalty': c.penalty_imposed.map(money), 'late_fees': c.additional_penalties_or_late_fees.map(money),
        'updated': c[':updated_at'].map(dt)})
    it['route'] = 'DEP'
    it['nn_sheet'] = it.company.map(nname); it['np'] = it.plate.map(nplate)
    # respondent = the plate's registered owner as OATH names it (fixes 'Spectrum' vs 'Charter');
    # fall back to the company name in your sheet when the plate has no citywide history
    po = pd.read_csv(f'{raw}/cw_plate_owner.csv', dtype=str).set_index('np').nn if os.path.exists(f'{raw}/cw_plate_owner.csv') else pd.Series(dtype=str)
    it['nn'] = it.np.map(po).fillna(it.nn_sheet); it['resp_from_plate'] = it.np.isin(po.index).astype(int)
    it = it.merge(p[['summons', 'paid_to_me', 'paid_date']], on='summons', how='left')
    it = it.merge(r[['summons', 'req_date']], on='summons', how='left')
    it.loc[it.summons == '', ['paid_to_me', 'paid_date', 'req_date']] = np.nan
    it = it.merge(dq.rename(columns={'reason': 'dq_reason'}), on='complaint', how='left')
    # self-pursue summonses become their own items, inheriting complaint features
    spm = sp.merge(it.drop(columns=['summons', 'hearing', 'route']), on='complaint', how='left', suffixes=('', '_c'))
    spm['summons'] = spm.summons.str.strip(); spm['hearing'] = pd.to_datetime(spm.hearing)
    spm['route'] = 'SELF'; spm['status'] = 'Self-pursue summons'
    for col in ['result', 'hearing_status']: spm[col] = ''
    for col in ['paid_amount', 'tva', 'penalty', 'paid_to_me', 'paid_date', 'req_date']: spm[col] = np.nan
    spm['summons'] = spm.summons.map(lambda s: s.zfill(10) if s.isdigit() else s)   # the sheet drops the leading 0
    spm = spm.drop(columns=['paid_to_me', 'paid_date', 'req_date']).merge(p[['summons', 'paid_to_me', 'paid_date']], on='summons', how='left').merge(r[['summons', 'req_date']], on='summons', how='left')
    if os.path.exists(f'{raw}/cw_self.csv'):
        o = pd.read_csv(f'{raw}/cw_self.csv', dtype={'ticket': str}).drop_duplicates('ticket').set_index('ticket')
        spm['result'] = spm.summons.map(o.res).fillna('')
        spm['penalty'] = spm.summons.map(o.pen); spm['paid_amount'] = spm.summons.map(o.paid)
    spm['sp_priors'] = (spm.prior1 + ' ; ' + spm.prior2).str.strip(' ;')
    spm = spm.dropna(axis=1, how='all')
    it = pd.concat([it, spm[[c_ for c_ in it.columns if c_ in spm.columns] + ['sp_priors']]], ignore_index=True)
    it['item_id'] = np.where(it.summons != '', it.summons, it.complaint)
    # ---- features ----
    d = it.desc.str.lower().fillna('')
    it['has_checkbox'] = d.str.replace(r'\s+', ' ', regex=True).str.contains(CHECKBOX_RE).astype(int)
    for k, v in VEH.items(): it[f'v_{k}'] = d.str.contains(v).astype(int)
    it['flag_level'] = flag_levels(it.desc)
    it['dur_min'] = ((it.obs_to - it.obs_from).dt.total_seconds() / 60).clip(0, 120)
    it['sub_delay_d'] = ((it.submitted - it.obs_from).dt.total_seconds() / 86400).clip(0, 60)
    it['obs_date'] = it.obs_from.dt.normalize()
    it = it.merge(w.rename(columns={'date': 'obs_date'})[['obs_date', 'tmean', 'precip']], on='obs_date', how='left')
    it['cold'] = (it.tmean < 40).astype(int); it['hot'] = (it.tmean > 80).astype(int)
    it['rental'] = it.company.str.upper().str.contains(RENTAL).astype(int)
    it['city_agency'] = it.company.str.upper().str.strip().str.contains(CITY).astype(int)
    it['out_of_state'] = (~it.comp_state.isin(['NY', ''])).astype(int)
    it['plate_oos'] = (~it.plate_state.isin(['NY', ''])).astype(int)
    up = it.company.str.upper()
    it['entity'] = np.select([up.str.contains(r'\bLLC\b'), up.str.contains(r'\bINC\b|INCORPORATED'),
                              up.str.contains(r'\bCORP'), up.str.contains(r'\bL\.?P\b|TRUST|PARTNERS')],
                             ['LLC', 'INC', 'CORP', 'LP/TRUST'], 'OTHER/PERSON')
    it['industrial_area'] = it.comp_zip.isin(INDUSTRIAL_ZIPS).astype(int)
    it['school_idling'] = it.section.str.contains(r'\(f\)').astype(int)
    it['sub_month'] = it.submitted.dt.to_period('M')
    vol = it.groupby('sub_month').size(); it['month_volume'] = it.sub_month.map(vol).astype(float)
    # fleet size (citywide distinct plates for this respondent) & citywide history handles
    fl = names.groupby('nn').nplates.max(); it['fleet_plates'] = it.nn.map(fl).fillna(1)
    it['log_fleet'] = np.log1p(it.fleet_plates)
    it['fleet_bin'] = pd.cut(it.fleet_plates, [0, 1, 5, 25, 150, 1e6], labels=['1', '2-5', '6-25', '26-150', '150+']).astype(str)
    # offense level eligibility from same respondent + same plate priors (citywide + own)
    it['priors_eligible'] = prior_counts(it, pl)
    it['true_level'] = np.minimum(it.priors_eligible + 1, 3)
    # what could have been flagged: same plate AND state, and the earlier ticket already decided on the day it was filmed
    it['priors_known'] = prior_counts(it, pl, decided=True)
    it['known_level'] = np.minimum(it.priors_known + 1, 3)
    it['charged_level'] = it.tva.map(LEVEL_BY_TVA)
    return it, dict(names=names, agg=agg, pl=pl, weather=w, paid=p, req=r)

def prior_counts(it, pl, decided=False):
    """decided=True counts only priors on the same plate state whose hearing was before the filming day.
    # prior §24-163 violations (not dismissed) for same respondent AND same plate, within
    the lookback window (3y; 2y for offenses before 4/26/2023)."""
    # The OATH respondent is the plate's registered owner, so the same plate within the
    # window implies the same respondent even when your sheet spells the company differently.
    own = it[(it.summons != '') & it.result.isin(LIABLE | {'DEFAULTED'})][['np', 'obs_from', 'summons', 'hearing', 'plate_state']]
    own = own.rename(columns={'obs_from': 'vdate', 'summons': 'ticket', 'hearing': 'hdate', 'plate_state': 'pstate'})
    cw = pl[pl.res.isin(list(LIABLE | {'DEFAULTED'}))][['np', 'vdate', 'ticket', 'hdate', 'pstate']]
    pri = pd.concat([cw, own]).dropna(subset=['vdate']).drop_duplicates('ticket')
    pri = pri[pri.np.str.len() >= 4]
    g = {k: v.sort_values('vdate') for k, v in pri.groupby('np')}
    out = np.zeros(len(it), int)
    for i, (pnum, ps, t, tk) in enumerate(zip(it.np, it.plate_state.fillna(''), it.obs_from, it.summons)):
        v = g.get(pnum)
        if v is None or pd.isna(t): continue
        win = pd.Timedelta(days=3 * 365 if t >= WINDOW_CHANGE else 2 * 365)
        ok = (v.vdate < t.normalize()) & (v.vdate >= t - win) & (v.ticket != tk)
        if decided:
            ok &= pd.to_datetime(v.hdate, errors='coerce') < t.normalize()
            if ps: ok &= (v.pstate == ps) | (v.pstate == '')
        out[i] = ok.sum()
    return out

# ---- respondent history as of a cutoff ----------------------------------------------
def respondent_history(it, cw, T):
    """Per-respondent features using only outcomes knowable at T."""
    agg = cw['agg']; a = agg[agg.qend < T].groupby('nn')[['n', 'n_def', 'n_def_paid', 'n_dism', 'n_liable', 'n_cit']].sum()
    h = pd.DataFrame(index=it.nn.unique())
    h['cw_n'] = a.n; h['cw_def_rate'] = (a.n_def / a.n); h['cw_defpaid_rate'] = a.n_def_paid / a.n_def.replace(0, np.nan)
    h['cw_dism_rate'] = a.n_dism / a.n
    own = it[(it.summons != '') & (it.hearing < T) & (it.result != '') & (it.route == 'DEP')]
    known_paid = known_resp_paid(own, T)
    o = own.assign(dflt=(own.result == 'DEFAULTED').astype(float), kp=known_paid.astype(float))
    g = o.groupby('nn')
    h['own_n'] = g.size(); h['own_def_sum'] = g.dflt.sum(); h['own_paid_sum'] = g.kp.sum()
    h = h.fillna({'cw_n': 0, 'own_n': 0, 'own_def_sum': 0, 'own_paid_sum': 0})
    # per-item leave-one-out contributions (an item must not 'predict' itself)
    self_c = pd.DataFrame({'item_id': o.item_id, 'self_n': 1.0, 'self_def': o.dflt, 'self_paid': o.kp})
    return h, self_c

def known_resp_paid(df, T):
    """What you could know at T about whether the respondent paid."""
    if T >= NOW: return (df.paid_amount > 0).values
    k = (df.paid_date <= T) | (df.req_date <= T) | ((df.result == 'ADMIT IN-VIO') & (df.hearing <= T))
    return k.fillna(False).values

# ---- stage state as of a cutoff -------------------------------------------------------
def orig_hearing(it):
    """Current 'Hearing Date' is the latest (possibly rescheduled) one. Estimate the first
    hearing from neighbours in summons-number order (NOVs issued together share dates)."""
    h = it.hearing.copy(); s = it[(it.summons != '') & (it.route == 'DEP')].sort_values(['identity', 'summons'])
    # force nanoseconds: pandas 3 keeps parsed dates in microseconds, and the int round-trip below read them as 1970
    ns = s.hearing.astype('datetime64[ns]').astype('int64').where(s.hearing.notna())
    med = ns.groupby(s.identity).transform(lambda x: x.rolling(15, center=True, min_periods=3).median())
    h = h.astype('datetime64[ns]'); h.loc[s.index] = pd.to_datetime(np.fmin(ns.values, med.values))
    return pd.to_datetime(h)

def state_asof(it, T):
    """Assign each item its stage as of T using only dated events up to T."""
    it = it.copy(); T = pd.Timestamp(T)
    it['h0'] = orig_hearing(it)
    it['issue_est'] = it.h0 - pd.Timedelta(days=ASSUME['issue_to_first_hearing_days'])
    has_s = (it.summons != '') & (it.route == 'DEP')
    # resolution date for complaints that never became DEP summonses (DQ etc.): assume the
    # same review lag as summonses filed in the same quarter (dates aren't recorded)
    q = it.submitted.dt.to_period('Q')
    lag_q = (it.issue_est - it.submitted)[has_s].groupby(q[has_s]).median()
    lag = q.map(lag_q).fillna((it.issue_est - it.submitted)[has_s].median())
    it['resolve_est'] = np.where(has_s, it.issue_est, it.submitted + lag)
    it['resolve_est'] = pd.to_datetime(it.resolve_est)
    st = np.full(len(it), 'na', dtype=object)
    exists = it.submitted <= T
    final0 = it.status.isin(['Disqualified', 'Voided', 'Not Pursued', 'Draft', 'Citizen to Pursue'])
    is_dep = it.route == 'DEP'
    # today, a final status is final; the estimated review date only matters when rebuilding a past cutoff
    resolved = (it.resolve_est <= T) | (T >= NOW)
    pending_c = is_dep & exists & (~has_s) & (~final0 | ~resolved)
    pending_c |= is_dep & exists & has_s & (it.issue_est > T)
    st[pending_c] = 'complaint_pending'
    st[is_dep & exists & final0 & ~has_s & resolved] = 'closed_zero'
    issued = is_dep & has_s & (it.issue_est <= T) & exists
    res_known = issued & (it.h0 <= T) & (it.result != '') & ~((T >= NOW) & (it.result == ''))
    res_known &= ~it.result.isin(['ADJOURNED'])
    st[issued & ~res_known] = 'summons_pending'
    kp = np.zeros(len(it), bool); kp[res_known.values] = known_resp_paid(it[res_known], T)
    dep_paid = (it.paid_date <= T).fillna(False).values
    reqd = (it.req_date <= T).fillna(False).values
    dism = it.result.eq('DISMISSED').values
    rk = res_known.values
    st[rk & dism] = 'closed_zero'
    st[rk & ~dism & ~kp] = np.where(it.result[rk & ~dism & ~kp] == 'DEFAULTED', 'default_unpaid', 'liable_unpaid')
    st[rk & kp & ~reqd & ~dep_paid] = 'resp_paid_unrequested'
    st[rk & kp & reqd & ~dep_paid] = 'requested'
    st[rk & dep_paid] = 'dep_paid'
    st[(it.city_agency == 1).values & (st != 'na') & (st != 'dep_paid')] = 'closed_zero'
    # self-pursue: exists from filing (Oct 2026) on
    sp = (it.route == 'SELF').values
    st[sp] = np.where(T >= pd.Timestamp('2026-10-26'), 'self_pending', 'na')
    st[sp & (it.result == 'DISMISSED').values & (T >= NOW)] = 'closed_zero'
    st[sp & (it.paid_amount > 0).values & (T >= NOW)] = 'resp_paid_unrequested'
    st[sp & reqd] = 'requested'
    st[sp & dep_paid] = 'dep_paid'
    it['state'] = st
    it['age_sub'] = (T - it.submitted).dt.days
    it['age_hear'] = (T - it.h0).dt.days
    return it
