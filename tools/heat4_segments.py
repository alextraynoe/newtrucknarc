"""Street-level layer of the idling heat map: every street BLOCK gets its own pace (different trucks ticketed per hour of working a route),
so good streets and bad streets are visible, nothing is drawn over water, and a street with no evidence isn't drawn at all.

Builds on heat3_model (filing runs -> 15-minute route slots).  Each slot is assigned to the nearest street block within 45 m; a block's value is
  (its own slots + half-weight slots of the same street within 300 m + M x the surrounding-area value) / (weights + M)
so a block with little of its own evidence takes its area's value, and one with lots of evidence shows its own.  Hour-smoothed like heat3.
Output data/map/heat3.bin ("HT3", see write()) read by the site Map tab and the iOS app.

usage:  python3 -I tools/heat4_segments.py --validate     train 6/2022-12/2024, test 2025: does the street beat the area?
        python3 -I tools/heat4_segments.py --write"""
import sys, json, re, math, struct, collections, datetime as dt
import numpy as np
import pandas as pd
sys.path.insert(0, 'tools')
import heat2_model as H2
import heat3_model as M
from heat2_model import EPOCH, START, END, HOLDOUT_FROM, CS, LAT0, LON0, MY, MX, HRS, blur, spearman

MAXD = 45.0            # a slot belongs to the nearest block within this many metres
NEIGH_M, NEIGH_W = 300.0, 0.5
TARGET = 'g'          # 'g' = share of good hours (reliability, 0-1) ; 'v' = mean pace (trucks per hour)
SEG = dict(M_SEG=6.0, W_EMPTY=1.0, MIN_EVID=2.0)
BAD_NAME = re.compile(r'\b(BRG|BRIDGE|TUNNEL|EXPY|EXPWY|FERRY|HWY)\b|^FDR|HENRY HUDSON|^ROOSEVELT ISLAND|^ELEVATED')

def load_segments():
    segs = json.load(open('tools/cache/cscl.json'))
    xs1, ys1, xs2, ys2, key, lon1, lat1, lon2, lat2 = [], [], [], [], [], [], [], [], []
    for r in segs:
        coords = [c for part in r['the_geom']['coordinates'] for c in part]
        if len(coords) < 2: continue
        nm = (r.get('full_street_name') or r.get('stname_label') or '').upper()
        if not nm or BAD_NAME.search(nm): continue
        (a, b), (c, d) = coords[0][:2], coords[-1][:2]
        lon1.append(a); lat1.append(b); lon2.append(c); lat2.append(d)
        key.append((r['boroughcode'], nm))
    lon1, lat1, lon2, lat2 = (np.array(v, 'f8') for v in (lon1, lat1, lon2, lat2))
    X1 = (lon1 - LON0) * MX; Y1 = (lat1 - LAT0) * MY; X2 = (lon2 - LON0) * MX; Y2 = (lat2 - LAT0) * MY
    return dict(x1=X1, y1=Y1, x2=X2, y2=Y2, lon1=lon1, lat1=lat1, lon2=lon2, lat2=lat2, key=key)

def assign(seg, x, y):
    """index of the nearest block within MAXD for each point, -1 if none"""
    mx = (seg['x1'] + seg['x2']) / 2; my = (seg['y1'] + seg['y2']) / 2
    cell = lambda a: np.floor(a / 120.0).astype(np.int64)
    buckets = collections.defaultdict(list)
    for i, (a, b) in enumerate(zip(cell(mx), cell(my))): buckets[(a, b)].append(i)
    buckets = {k: np.array(v) for k, v in buckets.items()}
    out = np.full(len(x), -1, np.int64)
    X1, Y1, X2, Y2 = seg['x1'], seg['y1'], seg['x2'], seg['y2']
    cx, cy = cell(x), cell(y)
    for n in range(len(x)):
        cand = [buckets[(cx[n] + i, cy[n] + j)] for i in (-1, 0, 1) for j in (-1, 0, 1) if (cx[n] + i, cy[n] + j) in buckets]
        if not cand: continue
        c = np.concatenate(cand)
        dx = X2[c] - X1[c]; dy = Y2[c] - Y1[c]; L2 = np.maximum(dx * dx + dy * dy, 1e-6)
        t = np.clip(((x[n] - X1[c]) * dx + (y[n] - Y1[c]) * dy) / L2, 0, 1)
        d = np.hypot(x[n] - (X1[c] + t * dx), y[n] - (Y1[c] + t * dy))
        j = int(np.argmin(d))
        if d[j] <= MAXD: out[n] = c[j]
    return out

def neighbour_matrix(seg):
    """sparse-ish list: for each block, (indices, weights) of other blocks on the same street within NEIGH_M"""
    mx = (seg['x1'] + seg['x2']) / 2; my = (seg['y1'] + seg['y2']) / 2
    groups = collections.defaultdict(list)
    for i, k in enumerate(seg['key']): groups[k].append(i)
    rows, cols = [], []
    for g in groups.values():
        if len(g) < 2: continue
        g = np.array(g)
        d = np.hypot(mx[g][:, None] - mx[g][None, :], my[g][:, None] - my[g][None, :])
        a, b = np.nonzero((d <= NEIGH_M) & (d > 0))
        rows.append(g[a]); cols.append(g[b])
    return (np.concatenate(rows), np.concatenate(cols)) if rows else (np.array([], int), np.array([], int))

def seg_layers(seg, rec, dod, n, w_empty):
    ids = assign(seg, rec['x'], rec['y'])
    ok = (ids >= 0) & (rec['hour'] >= 0) & (rec['hour'] < 24)
    k = dod[rec['day']][ok]; h = rec['hour'][ok].astype(np.int64); sid = ids[ok]
    w = np.where(rec['v'][ok] > 0, 1.0, w_empty)
    flat = (k * 24 + h) * n + sid
    S = np.bincount(flat, weights=w * rec['v'][ok], minlength=2 * 24 * n).reshape(2, 24, n)
    N = np.bincount(flat, weights=w, minlength=2 * 24 * n).reshape(2, 24, n)
    return S, N, ids

def fit_seg(seg, S, N, area, nb, q=SEG):
    """-> V[k,h,seg] and Vall[k,seg] in trucks per hour; area = (V[k,h,cell], Vall[k,cell], NX) from heat3_model.fit3 (already x4)"""
    n = S.shape[2]
    Kh = M.hour_kernel(M.Q['SIG_H'])
    Sh = np.einsum('ab,kbc->kac', Kh, S); Nh = np.einsum('ab,kbc->kac', Kh, N)
    Sa, Na = S.sum(1), N.sum(1)
    def pool(A):                               # add the same-street neighbours at half weight
        out = A.copy()
        r, c = nb
        for idx in np.ndindex(A.shape[:-1]):
            np.add.at(out[idx], r, NEIGH_W * A[idx][c])
        return out
    Sp, Np = pool(Sh), pool(Nh); Sap, Nap = pool(Sa), pool(Na)
    mx = ((seg['x1'] + seg['x2']) / 2 // CS).astype(np.int64) + 6; my = ((seg['y1'] + seg['y2']) / 2 // CS).astype(np.int64) + 6
    Va, Vall_a, NX = area
    cellid = np.clip(my, 0, 10**6) * NX + np.clip(mx, 0, NX - 1)
    cellid = np.clip(cellid, 0, Va.shape[2] - 1)
    A = Va[:, :, cellid] / 4; Aall = Vall_a[:, cellid] / 4
    V = ((Sp + q['M_SEG'] * A) / (Np + q['M_SEG']) * 4).astype('f4')
    Vall = ((Sap + q['M_SEG'] * Aall) / (Nap + q['M_SEG']) * 4).astype('f4')
    return V, Vall, Nap, A * 4, Aall * 4

def validate():
    d = M.load3(); NX, NY = M.grid_dims(d); dod = H2.daytype_of_days(int(d['day'].max()))
    a0 = (START - EPOCH).days; a1 = (HOLDOUT_FROM - EPOCH).days; b1 = (END - EPOCH).days
    seg = load_segments(); n = len(seg['x1']); print('blocks', n)
    tr = M.build_records(d, a0, a1 - 1); te = M.build_records(d, a1, b1)
    if TARGET == 'g': tr['v'] = tr['g']; te['v'] = te['g']
    nb = neighbour_matrix(seg)
    Str, Ntr, _ = seg_layers(seg, tr, dod, n, 1.0)
    Ste, Nte, ids_te = seg_layers(seg, te, dod, n, 1.0)
    Sg, Ng, *_ = M.grid_layers(tr, dod, NX, NY); m = M.fit3(Sg, Ng, NX, NY)
    area = (m['V'], m['Vall'], NX)
    # target: each test slot's own yield; aggregate per block (and class) with >= 8 test slots
    ids = ids_te; ok = (ids >= 0) & (te['hour'] >= 5) & (te['hour'] <= 21)
    k = dod[te['day']][ok]; h = te['hour'][ok].astype(int); sid = ids[ok]; y = te['v'][ok]
    for mseg in (2.0, 4.0, 8.0, 16.0):
        q = dict(SEG, M_SEG=mseg)
        V, Vall, Nap, A, Aall = fit_seg(seg, Str, Ntr, area, nb, q)
        df = pd.DataFrame(dict(sid=sid, k=k, y=y, street=V[k, h, sid], areav=A[k, h, sid], ntr=Nap[k, sid] if Nap.ndim == 2 else 0))
        g = df.groupby(['sid', 'k']).agg(obs=('y', 'mean'), n=('y', 'size'), street=('street', 'mean'), areav=('areav', 'mean'))
        g = g[g.n >= 8]
        res = (g.obs * 4 - g.areav); gain = (g.street - g.areav)
        print(f'  M_SEG={mseg:5.1f}  blocks={len(g):5,}   street rank corr {spearman(g.obs.to_numpy(), g.street.to_numpy()):.3f}   area-only {spearman(g.obs.to_numpy(), g.areav.to_numpy()):.3f}   '
              f'corr(obs-area, street-area) {np.corrcoef(res, gain)[0, 1]:.3f}')
    return

def final_fit():
    d = M.load3(); NX, NY = M.grid_dims(d); dod = H2.daytype_of_days(int(d['day'].max()))
    a0 = (START - EPOCH).days; b1 = (END - EPOCH).days
    rec = M.build_records(d, a0, b1)
    if TARGET == 'g': rec['v'] = rec['g']
    seg = load_segments(); n = len(seg['x1'])
    Sg, Ng, ixr, iyr, kr, hr, dr = M.grid_layers(rec, dod, NX, NY)
    m = M.fit3(Sg, Ng, NX, NY)
    S, N, ids = seg_layers(seg, rec, dod, n, SEG['W_EMPTY'])
    nb = neighbour_matrix(seg)
    V, Vall, Nap, A, Aall = fit_seg(seg, S, N, (m['V'], m['Vall'], NX), nb)
    # distinct days of route-time within ~300 m of each block (area, for the fade and readout)
    Dd = np.zeros((2, NY, NX), 'f4')
    for k in (0, 1):
        sel = kr == k
        for day in np.unique(dr[sel]):
            s2 = sel & (dr == day); g = np.zeros((NY, NX), 'f4'); g[iyr[s2], ixr[s2]] = 1
            Dd[k] += (blur(g[None], 3.0)[0] > 0.1)
    mx = ((seg['x1'] + seg['x2']) / 2 // CS).astype(np.int64) + 6; my = ((seg['y1'] + seg['y2']) / 2 // CS).astype(np.int64) + 6
    cell = np.clip(my, 0, NY - 1) * NX + np.clip(mx, 0, NX - 1)
    Dd = Dd.reshape(2, -1)[:, cell]
    return seg, V, Vall, Nap[0] + Nap[1], Dd, m, rec

def write(path='data/map/heat3.bin', meta_path='data/map/heat3_meta.json'):
    seg, V, Vall, evid, Dd, m, rec = final_fit()
    keep = (evid >= SEG['MIN_EVID']) & (Dd.sum(0) >= 3)
    if TARGET == 'g': V, Vall = V / 4, Vall / 4          # fit_seg returns x4 (trucks/hour); for the good-hour share we want 0-1
    idx = np.nonzero(keep)[0]
    top = float(np.percentile(Vall[0][idx][Dd[0][idx] >= 8], 99.7)); VMAX = float(math.ceil(top * 1.25 * 2) / 2)
    if TARGET == 'g': VMAX = 1.0
    q = lambda v: np.clip(np.round(np.sqrt(np.clip(v, 0, VMAX) / VMAX) * 255), 0, 255).astype(np.uint8)
    vals = np.concatenate([q(V[0][HRS][:, idx]).T, q(V[1][HRS][:, idx]).T, q(Vall[0][idx])[:, None], q(Vall[1][idx])[:, None]], axis=1)
    pos = np.stack([seg['lat1'][idx], seg['lon1'][idx], seg['lat2'][idx], seg['lon2'][idx]], 1)
    pos = np.round(pos * 1e5).astype('<i4')               # 1e-5 deg ~ 1 m
    n = len(idx)
    with open(path, 'wb') as f:
        f.write(b'HT3\x01'); f.write(struct.pack('<I', n)); f.write(struct.pack('<fBBH', VMAX, len(HRS), HRS[0], 0))      # header = 16 bytes so the int32 columns stay aligned
        for c in range(4): f.write(np.ascontiguousarray(pos[:, c]).tobytes())
        f.write(np.minimum(255, Dd[0][idx]).astype('u1').tobytes()); f.write(np.minimum(255, Dd[1][idx]).astype('u1').tobytes())
        f.write(np.ascontiguousarray(vals).tobytes())
    meta = dict(asOf=END.isoformat(), from_=START.isoformat(), runs=int(rec['runs']), slots=int(len(rec['v'])), blocks=int(n), vmax=VMAX, hours=[HRS[0], HRS[-1]],
                params=dict(SEG, NEIGH_M=NEIGH_M, NEIGH_W=NEIGH_W, MAXD=MAXD), citywidePace=[float(m['mu'][0]), float(m['mu'][1])], model='street blocks', target=TARGET, goodCount=M.GOOD_COUNT)
    json.dump(meta, open(meta_path, 'w'), indent=1)
    import os; print('wrote', path, os.path.getsize(path) // 1024, 'KB', n, 'blocks, vmax', VMAX)
    return seg, V, Vall, idx, Dd

if __name__ == '__main__':
    if '--validate' in sys.argv: validate()
    if '--write' in sys.argv: write()
