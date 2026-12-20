"""Route-based idling model behind the heat map (replaces heat2_model's per-cell 'active hour' rate).

The idea (Alex, 12/19/2026): if someone films in an area and writes a bunch of tickets on DIFFERENT trucks close together, that whole area
is good - even if nobody goes there every day.  So instead of scoring 100 m cells on their own:

 1. Rebuild each filing RUN from the tickets themselves: on one day, tickets chained together when the next is within 60 min and 2 km of
    the previous (a filer working an area / walking a route).  Different filers in different places stay separate runs.
 2. Cut every run into 15-minute slots from 10 min before its first ticket to 10 min after its last.  Each slot sits at the route's
    position by then (straight-line between the tickets either side), so quiet stretches INSIDE a route count as time spent there.
 3. A slot's yield = distinct trucks ticketed in it (a repeat on a company already ticketed in that run counts 0.3 - two Verizons on one
    block are one finding, not two).  Pace = yield x 4 = trucks per hour of working that route.
 4. An area's value = the average pace of the route-time that passed through it, spread over ~500 m and +-1 hour, shrunk toward the
    surrounding ~1.5 km and then the city.  A place seen on a handful of runs borrows from its neighbourhood, so all of Hunts Point
    glows when a few runs show it is good, instead of two red dots.
Weekday vs weekend/holiday are separate (the weekend borrows from the weekday value x the city's weekend ratio).

usage:  python3 tools/heat3_model.py --validate     train on 6/2022-12/2024, score on 2025 against the old heat (raw counts and heat2)
        python3 tools/heat3_model.py --write        fit everything, write data/map/heat2.bin + heat2_meta.json (same HT2 format the app reads)"""
import sys, json, struct, math, datetime as dt
import numpy as np
import pandas as pd
sys.path.insert(0, 'tools')
import heat2_model as H2
from heat2_model import EPOCH, START, END, HOLDOUT_FROM, CS, LAT0, LON0, MY, MX, HRS, blur, spearman

LINK_MIN, LINK_M = 1.5, 2000.0      # a ticket continues the run if within 90 min and 2 km of an earlier one (Springfield Gardens visits write a ticket about hourly)
PAD_H = 10 / 60                      # slot span extends 10 min past the first / last ticket
GOOD_COUNT = 3.0                     # a 'good' stretch = at least this many different trucks inside one 3-hour window of a run
REPEAT_W = 0.3                       # a second ticket on a company already ticketed in this run
Q = dict(SIG_S=5.0, SIG_B=15.0, SIG_H=1.2, M_S=25.0, M_B=40.0, M_H=60.0, WKND_M=40.0)

def load3():
    z = np.load('tools/cache/heat3_tickets.npz')
    m = z['w'] == 1
    return {k: z[k][m] for k in ('lat', 'lon', 'day', 'hr', 'co')}

def _components(n, i, j):
    lab = np.arange(n)
    while True:
        m = np.minimum(lab[i], lab[j])
        new = lab.copy(); np.minimum.at(new, i, m); np.minimum.at(new, j, m)
        # follow pointers so long chains settle quickly
        new = new[new]
        if (new == lab).all(): return lab
        lab = new

def build_records(d, lo_day, hi_day):
    """-> dict of slot records: day, hour, ix, iy, y (weighted distinct trucks in the 15-minute slot), plus run count"""
    sel = np.nonzero((d['day'] >= lo_day) & (d['day'] <= hi_day))[0]
    order = sel[np.lexsort((d['hr'][sel], d['day'][sel]))]
    day = d['day'][order]; hr = d['hr'][order].astype('f8'); co = d['co'][order]
    x = (d['lon'][order] - LON0) * MX; y = (d['lat'][order] - LAT0) * MY
    bounds = np.concatenate([[0], np.nonzero(np.diff(day))[0] + 1, [len(day)]])
    out = {k: [] for k in ('day', 'hour', 'x', 'y', 'v', 'g')}; nruns = 0
    for a, b in zip(bounds[:-1], bounds[1:]):
        n = b - a
        t, xx, yy, cc = hr[a:b], x[a:b], y[a:b], co[a:b]
        dtm = t[None, :] - t[:, None]
        dist = np.hypot(xx[None, :] - xx[:, None], yy[None, :] - yy[:, None])
        i, j = np.nonzero((dtm > 0) & (dtm <= LINK_MIN) & (dist <= LINK_M))
        lab = _components(n, i, j) if len(i) else np.arange(n)
        for L in np.unique(lab):
            g = np.nonzero(lab == L)[0]
            nruns += 1
            tg, xg, yg, cg = t[g], xx[g], yy[g], cc[g]
            w = np.ones(len(g))
            seen = set()
            for k in range(len(g)):                         # repeats on one company inside a run count for less
                if cg[k] and cg[k] in seen: w[k] = REPEAT_W
                seen.add(cg[k])
            s0 = int(math.floor((tg[0] - PAD_H) * 4)); s1 = int(math.floor((tg[-1] + PAD_H) * 4))
            ns = s1 - s0 + 1
            yv = np.bincount(np.floor(tg * 4).astype(int) - s0, weights=w, minlength=ns)
            cs = (np.arange(s0, s1 + 1) + 0.5) / 4
            # a slot is 'good' when the run ticketed GOOD_COUNT or more different trucks within 3 hours of it (+-6 slots, shorter at the ends): visitors don't just get one
            one = np.ones(13); num = np.convolve(yv, one)[6:6 + ns]
            out['g'].append((num >= GOOD_COUNT).astype('f4'))
            out['day'].append(np.full(ns, day[a])); out['hour'].append(np.floor(cs).astype('i2'))
            out['x'].append(np.interp(cs, tg, xg)); out['y'].append(np.interp(cs, tg, yg)); out['v'].append(yv)
    rec = {k: np.concatenate(v) for k, v in out.items()}
    rec['runs'] = nruns
    return rec

def grid_layers(rec, dtype_of_day, NX, NY, pad=6):
    """sum of yields and number of slots per (daytype, hour, cell)"""
    ix = (rec['x'] // CS).astype(np.int64) + pad; iy = (rec['y'] // CS).astype(np.int64) + pad
    ok = (ix >= 0) & (ix < NX) & (iy >= 0) & (iy < NY) & (rec['hour'] >= 0) & (rec['hour'] < 24)
    k = dtype_of_day[rec['day']][ok]; h = rec['hour'][ok].astype(np.int64)
    flat = ((k * 24 + h) * NY + iy[ok]) * NX + ix[ok]
    size = 2 * 24 * NY * NX
    S = np.bincount(flat, weights=rec['v'][ok], minlength=size).reshape(2, 24, NY, NX).astype('f4')
    N = np.bincount(flat, minlength=size).reshape(2, 24, NY, NX).astype('f4')
    return S, N, ix[ok], iy[ok], k, h, rec['day'][ok]

def hour_kernel(sig):
    K = np.zeros((24, 24))
    for a in range(24):
        for b in range(24):
            K[a, b] = math.exp(-((a - b) ** 2) / (2 * sig * sig))
    return K

def fit3(S, N, NX, NY, q=Q):
    """-> V[k,h,cell] (trucks per hour of route-time), Vall[k,cell], Neff[k,cell] (route-slots behind the all-day value)"""
    NC = NX * NY
    Kh = hour_kernel(q['SIG_H'])
    S2 = S.reshape(2, 24, NC); N2 = N.reshape(2, 24, NC)
    mu_h = np.stack([(S2[k].sum(1)) / np.maximum(N2[k].sum(1), 1) for k in range(2)])            # citywide yield per slot, [k,h]
    mu = np.array([S2[k].sum() / max(N2[k].sum(), 1) for k in range(2)])
    # hour-smoothed layers
    Sh = np.einsum('ab,kbc->kac', Kh, S2); Nh = np.einsum('ab,kbc->kac', Kh, N2)
    muh = np.einsum('ab,kb->ka', Kh, mu_h * N2.sum(2)) / np.maximum(np.einsum('ab,kb->ka', Kh, N2.sum(2)), 1)
    Ss = blur(Sh.reshape(48, NY, NX), q['SIG_S']).reshape(2, 24, NC); Ns = blur(Nh.reshape(48, NY, NX), q['SIG_S']).reshape(2, 24, NC)
    Sb = blur(Sh.reshape(48, NY, NX), q['SIG_B']).reshape(2, 24, NC); Nb = blur(Nh.reshape(48, NY, NX), q['SIG_B']).reshape(2, 24, NC)
    V = np.empty((2, 24, NC), 'f4')
    for k in range(2):
        for h in range(24):
            if k == 0: root = muh[0, h]
            else:
                root = None
            if k == 0:
                P_b = (Sb[0, h] + q['M_B'] * root) / (Nb[0, h] + q['M_B'])
            else:
                root = muh[1, h]
                P_b = (Sb[1, h] + q['M_B'] * root) / (Nb[1, h] + q['M_B'])
            V[k, h] = (Ss[k, h] + q['M_S'] * P_b) / (Ns[k, h] + q['M_S'])
    # weekend borrows from the weekday value of the same place, scaled by the city's weekend/weekday ratio
    ratio = mu[1] / mu[0]
    for h in range(24):
        P = V[0, h] * ratio
        P_b = (Sb[1, h] + q['WKND_M'] * P) / (Nb[1, h] + q['WKND_M'])
        V[1, h] = (Ss[1, h] + q['M_S'] * P_b) / (Ns[1, h] + q['M_S'])
    # all-day (no hour smoothing)
    Sa = S2.sum(1); Na = N2.sum(1)
    Sas = blur(Sa.reshape(2, NY, NX), q['SIG_S']).reshape(2, NC); Nas = blur(Na.reshape(2, NY, NX), q['SIG_S']).reshape(2, NC)
    Sab = blur(Sa.reshape(2, NY, NX), q['SIG_B']).reshape(2, NC); Nab = blur(Na.reshape(2, NY, NX), q['SIG_B']).reshape(2, NC)
    Vall = np.empty((2, NC), 'f4')
    P_b0 = (Sab[0] + q['M_B'] * mu[0]) / (Nab[0] + q['M_B']); Vall[0] = (Sas[0] + q['M_S'] * P_b0) / (Nas[0] + q['M_S'])
    P_b1 = (Sab[1] + q['WKND_M'] * Vall[0] * ratio) / (Nab[1] + q['WKND_M']); Vall[1] = (Sas[1] + q['M_S'] * P_b1) / (Nas[1] + q['M_S'])
    return dict(V=V * 4, Vall=Vall * 4, Neff=Nas, mu=mu * 4, Ss=Ss, Ns=Ns)

def grid_dims(d):
    ix, iy, NX, NY = H2.grid_of(d)
    return NX, NY

def validate():
    d = load3()
    NX, NY = grid_dims(d)
    dod = H2.daytype_of_days(int(d['day'].max()))
    a0 = (START - EPOCH).days; a1 = (HOLDOUT_FROM - EPOCH).days; b1 = (END - EPOCH).days
    print('building runs...')
    tr = build_records(d, a0, a1 - 1); te = build_records(d, a1, b1)
    print(f'train: {tr["runs"]:,} runs, {len(tr["v"]):,} slots, mean yield/slot {tr["v"].mean():.3f}   test: {te["runs"]:,} runs, {len(te["v"]):,} slots')
    S, N, *_ = grid_layers(tr, dod, NX, NY)
    m = fit3(S, N, NX, NY)
    # old model + raw-count baselines on the SAME training tickets
    d2 = H2.load()[0]
    ix2, iy2, NX2, NY2 = H2.grid_of(d2)
    trs = H2.split_sel(d2, START, HOLDOUT_FROM - dt.timedelta(days=1))
    S2, D2, T2 = H2.exposure(d2, trs, ix2, iy2, NX2, NY2, dod, H2.P['R'], H2.P['FILL'])
    m2 = H2.fit(S2, D2, T2, NX2, NY2)
    raw = m2['Ts'].sum(1)
    # test points: every test slot, aggregated to 5x5-cell blocks x 3-hour bands x daytype; need 15+ slots
    ixt = (te['x'] // CS).astype(np.int64) + 6; iyt = (te['y'] // CS).astype(np.int64) + 6
    ok = (ixt >= 0) & (ixt < NX) & (iyt >= 0) & (iyt < NY) & (te['hour'] >= 5) & (te['hour'] <= 21)
    kt = dod[te['day']][ok]; ht = te['hour'][ok].astype(int); cell = (iyt * NX + ixt)[ok]; yv = te['v'][ok]
    cnt_train = N.sum((0, 1)).reshape(-1)           # train slots per cell (all hours/classes)
    blk = (iyt[ok] // 5) * 10000 + ixt[ok] // 5
    key = (kt * 10 + (ht - 5) // 3) * 10_000_000 + blk
    df = pd.DataFrame(dict(key=key, y=yv, cell=cell, k=kt, h=ht))
    for name, fn in (('route model (new)', lambda k, h, c: m['V'][k, h, c]),
                     ('route model, all-day only', lambda k, h, c: m['Vall'][k, c]),
                     ('old heat2 (exposure rate)', lambda k, h, c: m2['rate'][k, h, c]),
                     ('raw ticket counts (oldest)', lambda k, h, c: raw[k, c])):
        pr = np.empty(len(df))
        for kk in (0, 1):
            s = (df['k'] == kk).to_numpy()
            pr[s] = fn(kk, df['h'].to_numpy()[s], df['cell'].to_numpy()[s]) if name.startswith('route model (new)') or name.startswith('old') else fn(kk, None, df['cell'].to_numpy()[s])
        df['pr'] = pr
        g = df.groupby('key').agg(obs=('y', 'mean'), n=('y', 'size'), pr=('pr', 'mean'))
        g = g[g['n'] >= 15]
        # thin-history places: blocks whose training slots were scarce
        print(f'  {name:28s} rank corr {spearman(g["obs"].to_numpy(), g["pr"].to_numpy()):.3f}  (n={len(g):,} area-hour blocks)')
    return m

def write(path_bin='data/map/heat2.bin', path_meta='data/map/heat2_meta.json'):
    d = load3()
    NX, NY = grid_dims(d)
    dod = H2.daytype_of_days(int(d['day'].max()))
    a0 = (START - EPOCH).days; b1 = (END - EPOCH).days
    rec = build_records(d, a0, b1)
    S, N, ixr, iyr, kr, hr, dr = grid_layers(rec, dod, NX, NY)
    m = fit3(S, N, NX, NY)
    NC = NX * NY
    # distinct days with route-time within ~500 m of each cell (for the confidence fade / readout)
    Dd = np.zeros((2, NY, NX), 'f4')
    for k in (0, 1):
        sel = kr == k
        days = np.unique(dr[sel])
        for dd in days:
            s2 = sel & (dr == dd)
            g = np.zeros((NY, NX), 'f4'); g[iyr[s2], ixr[s2]] = 1
            Dd[k] += (blur(g[None], 3.0)[0] > 0.1)
    Dd = Dd.reshape(2, NC)
    Neff = m['Neff']
    keep = (Dd.sum(0) >= 3)
    cells = np.nonzero(keep)[0]
    V, Vall = m['V'], m['Vall']
    top = float(np.percentile(Vall[0][keep & (Dd[0] >= 8)], 99.7))
    VMAX = float(math.ceil(top * 1.25 * 2) / 2)
    q = lambda v: np.clip(np.round(np.sqrt(np.clip(v, 0, VMAX) / VMAX) * 255), 0, 255).astype(np.uint8)
    pad = 6
    cy, cx = np.divmod(cells, NX)
    tix = np.minimum(65535, np.round(Neff.sum(0)[cells] / 8)).astype('<u2')
    vals = np.concatenate([q(V[0][HRS][:, cells]).T, q(V[1][HRS][:, cells]).T, q(Vall[0][cells])[:, None], q(Vall[1][cells])[:, None]], axis=1)
    n = len(cells)
    with open(path_bin, 'wb') as f:
        f.write(b'HT2\x01'); f.write(struct.pack('<If', n, CS)); f.write(struct.pack('<dddd', LAT0, LON0, MY, MX)); f.write(struct.pack('<fBB', VMAX, len(HRS), HRS[0]))
        f.write((cx - pad).astype('<u2').tobytes()); f.write((cy - pad).astype('<u2').tobytes())
        f.write(np.minimum(255, Dd[0][cells]).astype('u1').tobytes()); f.write(np.minimum(255, Dd[1][cells]).astype('u1').tobytes())
        f.write(tix.tobytes()); f.write(np.ascontiguousarray(vals).tobytes())
    meta = dict(asOf=END.isoformat(), from_=START.isoformat(), runs=int(rec['runs']), slots=int(len(rec['v'])), cells=int(n), cellMeters=CS, vmax=VMAX,
                hours=[HRS[0], HRS[-1]], params=Q, citywidePace=[float(m['mu'][0]), float(m['mu'][1])], model='routes',
                note='trucks per hour of working a route through the area (distinct trucks); built from reconstructed filing runs, not single cells')
    json.dump(meta, open(path_meta, 'w'), indent=1)
    import os; print('wrote', path_bin, os.path.getsize(path_bin) // 1024, 'KB', n, 'cells, vmax', VMAX, 'citywide pace', m['mu'])
    return m, keep, Dd, NX, NY

if __name__ == '__main__':
    if '--validate' in sys.argv: validate()
    if '--write' in sys.argv: write()
