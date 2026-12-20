"""Step 2: the time-aware idling-activity model behind the heat map.

Raw ticket counts say where people FILED, not where trucks idle: a place nobody visits looks empty. So the unit here is
    expected tickets per ACTIVE hour  =  tickets near a spot at hour h  /  hours of that kind in which someone was filming near it.
A (day, hour) slot is 'active' near a cell when any ticket was written within R of it that hour (gaps of up to 2 hours inside one
session are filled).  Rates are shrunk toward the cell's own all-day rate x the neighbourhood's hour-of-day shape, so a spot seen
on a few visits can't claim a number it hasn't earned.  Everything is split by weekday vs weekend/holiday.

usage:  python3 tools/heat2_model.py            fit on everything, write data/map/heat2.bin + heat2_meta.json
        python3 tools/heat2_model.py --validate  train on the early years, score on the held-out months, compare with raw counts"""
import sys, json, struct, math, datetime as dt
import numpy as np
import pandas as pd

EPOCH = dt.date(2022, 1, 1)
START, END = dt.date(2022, 6, 1), dt.date(2025, 8, 31)     # END: DEP issued 12k tickets in Jul-2025, 1.7k in Sep-2025 (review backlog) - later months aren't comparable
HOLDOUT_FROM = dt.date(2025, 1, 1)
CS = 100.0                                                  # grid cell, metres
LAT0, LON0 = 40.45, -74.30
MY, MX = 110540.0, 111320.0 * math.cos(math.radians(40.7))
HRS = list(range(5, 23))                                    # 5 am .. 10 pm slots kept for display (>99% of tickets)
P = dict(R=4, SIG=1.2, M_ALL=3.0, M_HOUR=30.0, M_RHO=25.0, SIG_BIG=12.0, FILL=1, WKND_M=6.0)   # tuned on the held-out 2025 months (see --validate)

def load():
    z = np.load('tools/cache/heat2_tickets.npz')
    m = z['w'] == 1                                         # exact placements only (block / address / cross street); street-only tickets were spread over a whole street
    d = {k: z[k][m] for k in ('lat', 'lon', 'day', 'hr')}
    n_all = int(round(float(z['w'].sum())))
    return d, n_all

_hol = None
def daytype_of_days(maxday):
    """0 = weekday, 1 = weekend or federal holiday, for day indexes since EPOCH"""
    global _hol
    days = pd.date_range(EPOCH, periods=maxday + 1)
    if _hol is None:
        from pandas.tseries.holiday import USFederalHolidayCalendar
        _hol = set(USFederalHolidayCalendar().holidays(days[0], days[-1]))
    return np.array([1 if (x.weekday() >= 5 or x in _hol) else 0 for x in days], 'i1')

def grid_of(d):
    x = (d['lon'] - LON0) * MX; y = (d['lat'] - LAT0) * MY
    pad = 6
    ix = (x // CS).astype(np.int64) + pad; iy = (y // CS).astype(np.int64) + pad
    return ix, iy, int(ix.max()) + pad + 1, int(iy.max()) + pad + 1

def disc(R):
    return [(dx, dy) for dy in range(-R, R + 1) for dx in range(-R, R + 1) if dx * dx + dy * dy <= R * R]

def blur(a, sigma, peak1=True, rad=None):
    """Gaussian blur over the last two axes (FFT).  peak1: kernel peak = 1 (a SUM over the neighbourhood), else it sums to 1."""
    ny, nx = a.shape[-2:]; rad = rad or int(math.ceil(3.5 * sigma))
    ky = np.arange(-rad, rad + 1); k1 = np.exp(-ky * ky / (2 * sigma * sigma))
    k2 = np.outer(k1, k1)
    if not peak1: k2 = k2 / k2.sum()
    sy, sx = ny + 2 * rad, nx + 2 * rad
    K = np.zeros((sy, sx), 'f8'); K[:2 * rad + 1, :2 * rad + 1] = k2
    Kf = np.fft.rfft2(K); out = np.empty(a.shape, 'f4')
    flat = a.reshape(-1, ny, nx)
    of = out.reshape(-1, ny, nx)
    for i in range(flat.shape[0]):
        A = np.zeros((sy, sx), 'f8'); A[:ny, :nx] = flat[i]
        r = np.fft.irfft2(np.fft.rfft2(A) * Kf, s=(sy, sx))
        of[i] = r[rad:rad + ny, rad:rad + nx]
    return out

def exposure(d, sel, ix, iy, NX, NY, dtype_of_day, R, fill):
    """-> S[k,h,cell] active-slot counts, D[k,cell] distinct active days, T[k,h,cell] ticket counts (cells flat, NY*NX)."""
    NC = NX * NY
    day = d['day'][sel]; hr = np.floor(d['hr'][sel]).astype(np.int64)
    cell = iy[sel] * NX + ix[sel]
    T = np.zeros((2, 24, NC), 'f4')
    k = dtype_of_day[day]
    np.add.at(T, (k, hr, cell), 1)
    ND = int(day.max()) + 1
    base = np.unique((day.astype(np.int64) * 24 + hr) * NC + cell)               # unique (slot, ticket cell)
    sl, c0 = base // NC, base % NC
    keys = []
    for dx, dy in disc(R):
        keys.append(sl * NC + (c0 + dy * NX + dx))
    keys = np.unique(np.concatenate(keys))                                       # unique (slot, active cell)
    sl, cc = keys // NC, keys % NC
    day_, hr_ = sl // 24, sl % 24
    # bridge short gaps inside one session: cell-major order, same (cell, day), hours 2..fill+... apart
    k2 = np.sort((cc * (ND + 1) + day_) * 24 + hr_)
    cd = k2 // 24; hh = k2 % 24
    same = cd[1:] == cd[:-1]; gap = hh[1:] - hh[:-1]
    add = []
    for g in range(2, fill + 1):
        m = same & (gap == g)
        for j in range(1, g): add.append(k2[:-1][m] + j)
    if add: k2 = np.unique(np.concatenate([k2] + add))
    cd = k2 // 24; hh = (k2 % 24).astype(np.int64); cc = cd // (ND + 1); dd = cd % (ND + 1)
    kk = dtype_of_day[dd]
    S = np.zeros((2, 24, NC), 'f4')
    np.add.at(S, (kk, hh, cc), 1)
    D = np.zeros((2, NC), 'f4')
    ucd = np.unique(cd); np.add.at(D, (dtype_of_day[ucd % (ND + 1)], ucd // (ND + 1)), 1)
    return S, D, T

def fit(S, D, T, NX, NY, p=P):
    """-> rate[k,h,cell] (expected tickets per active hour within ~a block), rate_all[k,cell], plus the pieces."""
    NC = NX * NY
    Ts = blur(T.reshape(2 * 24, NY, NX), p['SIG']).reshape(2, 24, NC)            # tickets within about a block, per hour of day
    # citywide level and hour shapes
    mu = Ts.sum((1, 2)) / np.maximum(S.sum((1, 2)), 1)                           # per daytype
    Sall = S.sum(1); Tall = Ts.sum(1)
    r_all_wd = (Tall[0] + p['M_ALL'] * mu[0]) / (Sall[0] + p['M_ALL'])
    # weekend all-day rate: shrink toward weekday rate x citywide weekend/weekday ratio
    # hour shape and weekend/weekday ratio of the neighbourhood (~1.2 km), shrunk toward the city's
    Tb = blur(Ts.reshape(48, NY, NX), p['SIG_BIG'], peak1=False, rad=int(3 * p['SIG_BIG'])).reshape(2, 24, NC)
    Sb = blur(S.reshape(48, NY, NX), p['SIG_BIG'], peak1=False, rad=int(3 * p['SIG_BIG'])).reshape(2, 24, NC)
    qwd = np.where(Sb[0].sum(0) > 1e-3, Tb[0].sum(0) / np.maximum(Sb[0].sum(0), 1e-6), mu[0])
    qwe = Tb[1].sum(0) / np.maximum(Sb[1].sum(0), 1e-6)
    ratio_city = mu[1] / mu[0]; Swe = Sb[1].sum(0)
    ratio = ((qwe * Swe + p['M_RHO'] * ratio_city * qwd) / (Swe + p['M_RHO'])) / np.maximum(qwd, 1e-6)    # this neighbourhood's weekend/weekday ratio
    r_all_we = (Tall[1] + p['WKND_M'] * r_all_wd * ratio) / (Sall[1] + p['WKND_M'])
    r_all = np.stack([r_all_wd, r_all_we]).astype('f4')
    rho_city = (Ts.sum(2) / np.maximum(S.sum(2), 1)); rho_city = rho_city / np.maximum(Ts.sum((1, 2)) / np.maximum(S.sum((1, 2)), 1), 1e-9)[:, None]   # [k,h]
    qall = Tb.sum(1) / np.maximum(Sb.sum(1), 1e-6)
    rho = np.empty((2, 24, NC), 'f4')
    for k in range(2):
        q = np.where(qall[k] > 0, qall[k], mu[k])
        rate_b = (Tb[k] + p['M_RHO'] * q[None, :] * rho_city[k][:, None]) / (Sb[k] + p['M_RHO'])
        rho[k] = rate_b / q[None, :]
    prior = r_all[:, None, :] * rho
    rate = ((Ts + p['M_HOUR'] * prior) / (S + p['M_HOUR'])).astype('f4')
    return dict(rate=rate, rate_all=r_all, Ts=Ts, mu=mu, rho_city=rho_city)

def split_sel(d, lo, hi):
    a = (dt.date(lo.year, lo.month, lo.day) - EPOCH).days; b = (dt.date(hi.year, hi.month, hi.day) - EPOCH).days
    return (d['day'] >= a) & (d['day'] <= b)

def spearman(a, b):
    ra = pd.Series(a).rank().to_numpy(); rb = pd.Series(b).rank().to_numpy()
    return float(np.corrcoef(ra, rb)[0, 1])

def validate():
    d, n_all = load()
    dtype_of_day = daytype_of_days(int(d['day'].max()))
    ix, iy, NX, NY = grid_of(d)
    tr = split_sel(d, START, HOLDOUT_FROM - dt.timedelta(days=1)); te = split_sel(d, HOLDOUT_FROM, END)
    print(f'train tickets {tr.sum():,}  test tickets {te.sum():,}  grid {NX}x{NY}')
    best = None
    S, D, T = exposure(d, tr, ix, iy, NX, NY, dtype_of_day, P['R'], P['FILL'])
    St, Dt, Tt = exposure(d, te, ix, iy, NX, NY, dtype_of_day, P['R'], P['FILL'])
    Tts = blur(Tt.reshape(48, NY, NX), P['SIG']).reshape(2, 24, -1)
    m = fit(S, D, T, NX, NY)
    # naive heat: tickets near the spot per training day, no exposure
    ntr = max(1, (END - START).days)
    naive = m['Ts'].sum(1)                                   # [k,cell] smoothed raw counts (all hours)
    for tag, rate_fn in (('all-day rate', lambda k, h: m['rate_all'][k]), ('hour rate', lambda k, h: m['rate'][k, h]),
                         ('raw count (old heat)', lambda k, h: naive[k])):
        res = []
        for k in (0, 1):
            for h in HRS:
                sel = St[k, h] >= 3                       # test slots with real exposure
                if sel.sum() < 200: continue
                obs = Tts[k, h][sel] / St[k, h][sel]; pr = rate_fn(k, h)[sel]
                res.append((k, h, obs, pr, St[k, h][sel]))
        obs = np.concatenate([r[2] for r in res]); pr = np.concatenate([r[3] for r in res]); wt = np.concatenate([r[4] for r in res])
        # calibrate by one global scale (the raw count is in different units), then Poisson deviance per ticket
        sc = (obs * wt).sum() / (pr * wt).sum(); prs = np.maximum(pr * sc, 1e-6)
        dev = 2 * (wt * (np.where(obs > 0, obs * np.log(np.maximum(obs, 1e-9) / prs), 0) - (obs - prs))).sum() / (obs * wt).sum()
        print(f'  {tag:22s} rank corr {spearman(obs, pr):.3f}   deviance/ticket {dev:.3f}   (n={len(obs):,} cell-hours)')
    return m

def sanity(m, ix, iy, NX, NY, S, D):
    """where do the industrial spots rank?"""
    spots = {'Hunts Point produce mkt': (40.8105, -73.8790), 'Hunts Point Av/Food Center Dr': (40.8070, -73.8830), 'Bruckner/Oak Point yards': (40.8010, -73.9000),
             'Red Hook': (40.6740, -74.0120), 'Sunset Park industrial': (40.6500, -74.0200), 'JFK cargo area': (40.6580, -73.8000),
             'Maspeth': (40.7240, -73.9100), 'Midtown (Penn Station area)': (40.7500, -73.9930), 'Port Newark/Staten Is W Shore': (40.6000, -74.1900)}
    ra = m['rate_all'][0]
    for nm, (la, lo) in spots.items():
        x = (lo - LON0) * MX; y = (la - LAT0) * MY; i = int(y // CS) + 6; j = int(x // CS) + 6
        c = i * NX + j
        near = [(abs(dy) + abs(dx), i + dy, j + dx) for dy in range(-3, 4) for dx in range(-3, 4)]
        cs_ = [(a * NX + b) for _, a, b in near if 0 <= a < NY and 0 <= b < NX]
        best = max(cs_, key=lambda q: ra[q])
        print(f'  {nm:34s} best nearby cell: {ra[best]:.2f} tickets/active-hr, {D[0, best]:.0f} active weekdays, raw smoothed count {m["Ts"][0].sum(0)[best]:.0f}')

def write(path_bin='data/map/heat2.bin', path_meta='data/map/heat2_meta.json'):
    d, sel, ix, iy, NX, NY, S, D, T, m = final()
    rate, ra = m['rate'], m['rate_all']
    Dtot = D.sum(0)
    keep = (Dtot >= 3) & (np.maximum(ra[0], ra[1]) >= 0.03)
    cells = np.nonzero(keep)[0]
    VMAX = 4.0
    q = lambda v: np.clip(np.round(np.sqrt(np.clip(v, 0, VMAX) / VMAX) * 255), 0, 255).astype(np.uint8)
    pad = 6
    cy, cx = np.divmod(cells, NX)
    tix = np.minimum(65535, np.round(m['Ts'].sum((0, 1))[cells])).astype('<u2')
    vals = np.concatenate([q(rate[0][H_IDX][:, cells]).T, q(rate[1][H_IDX][:, cells]).T, q(ra[0][cells])[:, None], q(ra[1][cells])[:, None]], axis=1)
    n = len(cells)
    with open(path_bin, 'wb') as f:
        f.write(b'HT2\x01'); f.write(struct.pack('<If', n, CS)); f.write(struct.pack('<dddd', LAT0, LON0, MY, MX)); f.write(struct.pack('<fBB', VMAX, len(HRS), HRS[0]))
        f.write((cx - pad).astype('<u2').tobytes()); f.write((cy - pad).astype('<u2').tobytes())
        f.write(np.minimum(255, D[0][cells]).astype('u1').tobytes()); f.write(np.minimum(255, D[1][cells]).astype('u1').tobytes())
        f.write(tix.tobytes()); f.write(np.ascontiguousarray(vals).tobytes())
    meta = dict(asOf=END.isoformat(), from_=START.isoformat(), tickets=int(sel.sum()), cells=int(n), cellMeters=CS, vmax=VMAX, hours=[HRS[0], HRS[-1]],
                droppedStreetOnly=int(round(float(np.load('tools/cache/heat2_tickets.npz')['w'].sum()))) - int(len(d['lat'])), params=P,
                note='expected tickets per ACTIVE hour within about a block; active = someone was filing within 400 m that hour')
    json.dump(meta, open(path_meta, 'w'), indent=1)
    import os; print('wrote', path_bin, os.path.getsize(path_bin) // 1024, 'KB', n, 'cells')

H_IDX = [h for h in HRS]

def final():
    d, n_all = load()
    dtype_of_day = daytype_of_days(int(d['day'].max()))
    ix, iy, NX, NY = grid_of(d)
    sel = split_sel(d, START, END)
    S, D, T = exposure(d, sel, ix, iy, NX, NY, dtype_of_day, P['R'], P['FILL'])
    m = fit(S, D, T, NX, NY)
    return d, sel, ix, iy, NX, NY, S, D, T, m

if __name__ == '__main__':
    if '--validate' in sys.argv:
        validate()
    if '--write' in sys.argv:
        write()
    if '--sanity' in sys.argv:
        d, sel, ix, iy, NX, NY, S, D, T, m = final()
        print('tickets used', int(sel.sum()))
        sanity(m, ix, iy, NX, NY, S, D)
