"""Refresh raw inputs (run on your own computer; needs internet).

  pip install pandas requests gspread google-auth
  python3 tn_fetch.py --sheet-creds service_account.json      # or --csv-dir folder_of_exported_tabs

Writes ../raw/: ATNYC.csv AT.csv MBT.csv Paid.csv Requested.csv dq.txt selfpursue.txt
                 cw_names.csv cw_agg.csv cw_plates.csv weather.csv
"""
import argparse, os, re, io, sys, time
import pandas as pd, numpy as np, requests
sys.path.insert(0, os.path.dirname(__file__))
from tn_data import nname, nplate, RAW

SHEET_ID = os.environ.get('TN_SHEET_ID', '')          # only for --sheet-creds; the nightly job uses the published CSVs
TABS = {'ATNYC': 'ATNYC', 'AT': 'AT', 'MBT': 'MBT', 'Paid': 'Paid', 'Requested': 'Requested',
        'Disqualification Reason': 'dq', 'Self-Pursue': 'selfpursue'}
SOCRATA = 'https://data.cityofnewyork.us/resource/jz4z-kudi.json'
CODES = "'BA51','BA1E','BA1F','BA1I','BA1J','BA1K','AE91','AE92','AE93','AE94','AE96','AE51','AE1E','AE1F','AE1I'"

def get(url, tries=7, **kw):
    """requests.get with retries: NYC's data server randomly answers 503 or stalls mid-download."""
    for a in range(tries):
        try:
            r = requests.get(url, **kw)
            if r.status_code < 500 and r.status_code != 429: r.raise_for_status(); return r
            err = f'HTTP {r.status_code}'
        except (requests.ConnectionError, requests.Timeout) as e: err = type(e).__name__
        if a < tries - 1:
            print(f'  retry {a + 1} after {err}'); time.sleep(min(120, 10 * 2 ** a))
    raise RuntimeError(f'gave up on {url}: {err}')

def fetch_published(url_template, gids):
    """No-login mode: the same published-sheet CSV URLs the dashboard uses.
    url_template contains {gid}; gids maps tab title -> gid (JSON)."""
    frames = {}
    for title, gid in gids.items():
        r = get(url_template.format(gid=gid), timeout=120)
        frames[title] = pd.read_csv(io.StringIO(r.content.decode('utf-8')), dtype=str)
    return frames

def fetch_sheet(creds=None, csv_dir=None, frames=None):
    if frames is not None: pass
    elif csv_dir:   # tabs exported by hand (File > Download > CSV), named like the tab
        frames = {os.path.splitext(f)[0]: pd.read_csv(os.path.join(csv_dir, f), dtype=str) for f in os.listdir(csv_dir) if f.endswith('.csv')}
    else:
        import gspread; gc = gspread.service_account(filename=creds); sh = gc.open_by_key(SHEET_ID)
        frames = {}
        for ws in sh.worksheets():
            v = ws.get_all_values(); frames[ws.title] = pd.DataFrame(v[1:], columns=v[0])
    for title, df in frames.items():
        key = next((k for k in TABS if title.startswith(k)), None)   # 'ATNYC (12/2)' -> 'ATNYC'
        if key is None: continue
        name = TABS[key]
        if name == 'dq': df.iloc[:, :2].to_csv(f'{RAW}/dq.txt', sep='|', header=False, index=False)
        elif name == 'selfpursue': df.iloc[:, :6].to_csv(f'{RAW}/selfpursue.txt', sep='|', header=False, index=False)
        else: df.to_csv(f'{RAW}/{name}.csv', index=False)

PAGE = 20000
def fetch_citywide():
    sel = 'ticket_number,respondent_last_name,violation_date,hearing_date,hearing_result,hearing_status,penalty_imposed,paid_amount,charge_1_code,violation_details,respondent_address_zip_code'
    # From ~2025 citizen-complaint tickets are issued as AE9x under "MISCELLANEOUS AGENCIES", so a DEP-only filter misses them
    # (and with them every recent issuance lag).
    where = f"((issuing_agency='DEP - BUREAU OF ENV. COMPLIANC' AND charge_1_code in({CODES})) OR (issuing_agency='MISCELLANEOUS AGENCIES' AND charge_1_code like 'AE9%')) AND violation_date>='2019-01-01'"
    rows, off = [], 0
    while True:
        r = get(SOCRATA, params={'$select': sel, '$where': where, '$order': 'ticket_number', '$limit': PAGE, '$offset': off}, timeout=180)
        j = r.json(); rows += j; print('citywide rows', len(rows), flush=True)
        if len(j) < PAGE: break
        off += PAGE
    cw = pd.DataFrame(rows)
    det = cw.violation_details.fillna('')
    cw['plate'] = det.str.extract(r'LICENSE PLATE\s+([A-Z0-9\-]+)')[0].fillna('')
    cw['pstate'] = det.str.extract(r'\b([A-Z]{2})\s+LICENSE PLATE')[0].fillna('')
    cw['citizen'] = det.str.contains('CITIZEN').astype(int)
    cw['name'] = cw.respondent_last_name.fillna('')
    for c in ['violation_date', 'hearing_date']: cw[c] = pd.to_datetime(cw[c], errors='coerce')
    for c in ['penalty_imposed', 'paid_amount']: cw[c] = pd.to_numeric(cw[c], errors='coerce').fillna(0)
    return cw

def build_citywide(cw):
    """Full-data tables: plate owner, respondent names/fleet, respondent x quarter history,
    all plate rows, and the citizen-case extract used for DEP issuance lags."""
    cw['nn'] = cw.name.map(nname); cw['np'] = cw.plate.map(nplate)
    cw['vdate'] = cw.violation_date; cw['hdate'] = cw.hearing_date
    cw['res'] = cw.hearing_result.fillna(''); cw['st'] = cw.hearing_status.fillna('')
    cw['paid'] = cw.paid_amount; cw['pen'] = cw.penalty_imposed; cw['code'] = cw.charge_1_code; cw['ticket'] = cw.ticket_number
    pk = cw[cw.np.str.len() >= 4].groupby(['np', 'nn']).size().reset_index(name='k').sort_values('k').drop_duplicates('np', keep='last')
    pk[['np', 'nn']].to_csv(f'{RAW}/cw_plate_owner.csv', index=False)
    cw.groupby('nn').agg(name=('name', 'first'), nplates=('np', lambda s: s[s.str.len() >= 4].nunique()),
                         zip=('respondent_address_zip_code', 'first')).reset_index().to_csv(f'{RAW}/cw_names.csv', index=False)
    hd = cw.hdate.fillna(cw.vdate)
    cw['q'] = hd.dt.year.astype('Int64').astype(str) + 'Q' + hd.dt.quarter.astype('Int64').astype(str)
    lib = cw.res.str.contains('IN VIO|STIP|ADMIT|SETTL|POP')
    a = cw.assign(n=1, n_def=(cw.res == 'DEFAULTED').astype(int), n_paidfull=(cw.st == 'PAID IN FULL').astype(int),
                  n_dism=(cw.res == 'DISMISSED').astype(int), n_cit=cw.citizen, n_def_paid=((cw.res == 'DEFAULTED') & (cw.paid > 0)).astype(int),
                  n_liable=lib.astype(int), sum_paid=cw.paid, sum_pen=cw.pen)
    agg = a.groupby(['nn', 'q'])[['n', 'n_def', 'n_paidfull', 'n_dism', 'n_cit', 'sum_paid', 'sum_pen', 'n_def_paid', 'n_liable']].sum().reset_index()
    agg['name'] = agg.nn; agg.to_csv(f'{RAW}/cw_agg.csv', index=False)
    pl = cw[cw.np.str.len() >= 4][['ticket', 'vdate', 'hdate', 'res', 'st', 'pen', 'paid', 'code', 'plate', 'pstate', 'citizen', 'name']].copy()
    pl['citizen'] = pl.citizen.astype(bool); pl['idx'] = -1; pl.to_csv(f'{RAW}/cw_plates.csv', index=False)
    os.makedirs(os.path.join(RAW, '..', 'work'), exist_ok=True)
    cw[cw.citizen == 1][['ticket', 'vdate', 'hdate', 'res', 'paid', 'nn']].to_pickle(os.path.join(RAW, '..', 'work', 'cw_cit.pkl'))

def fetch_self():
    """Outcome, penalty and amount paid for each summons on the Self-Pursue tab."""
    nums = [l.split('|')[0].strip().zfill(10) for l in open(f'{RAW}/selfpursue.txt') if l.split('|')[0].strip().isdigit()]
    rows = []
    for k in range(0, len(nums), 150):
        where = 'ticket_number in(' + ','.join(repr(s) for s in nums[k:k + 150]) + ')'
        rows += get(SOCRATA, params={'$where': where, '$limit': 1000}, timeout=120).json()
    d = pd.DataFrame(rows).reindex(columns=['ticket_number', 'hearing_result', 'penalty_imposed', 'paid_amount'])
    d.columns = ['ticket', 'res', 'pen', 'paid']
    d.to_csv(f'{RAW}/cw_self.csv', index=False)

def fetch_weather(start='2022-10-01'):
    end = (pd.Timestamp.today() - pd.Timedelta(days=3)).strftime('%Y-%m-%d')
    r = get('https://archive-api.open-meteo.com/v1/archive', params=dict(latitude=40.75, longitude=-73.98, start_date=start, end_date=end,
                     daily='temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum', timezone='America/New_York', temperature_unit='fahrenheit'), timeout=120)
    d = r.json()['daily']
    pd.DataFrame({'date': d['time'], 'tmax': d['temperature_2m_max'], 'tmin': d['temperature_2m_min'], 'tmean': d['temperature_2m_mean'],
                  'precip': d['precipitation_sum']}).to_csv(f'{RAW}/weather.csv', index=False)

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--sheet-creds'); ap.add_argument('--csv-dir'); ap.add_argument('--skip-citywide', action='store_true')
    ap.add_argument('--published-url', default=os.environ.get('SHEET_CSV_URL'), help='CSV URL with {gid}, e.g. https://docs.google.com/spreadsheets/d/e/<PUBID>/pub?single=true&output=csv&gid={gid}')
    ap.add_argument('--gids', default=os.environ.get('SHEET_GIDS'), help='JSON {"ATNYC (12/2)": "0", "AT (11/26)": "123", ...}')
    a = ap.parse_args(); os.makedirs(RAW, exist_ok=True)
    import json as _json
    fetch_sheet(a.sheet_creds, a.csv_dir, fetch_published(a.published_url, _json.loads(a.gids)) if a.published_url else None)
    if not a.skip_citywide: build_citywide(fetch_citywide())
    fetch_self()
    try: fetch_weather()
    except Exception as e:   # no dollar figure depends on weather, so it must not cost a night's forecast
        print('weather unavailable, continuing without it:', e)
        pd.DataFrame(columns=['date', 'tmax', 'tmin', 'tmean', 'precip']).to_csv(f'{RAW}/weather.csv', index=False)
    print('done ->', RAW)
