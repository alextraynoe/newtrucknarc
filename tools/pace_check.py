#!/usr/bin/env python3
"""Triple check of the heat tiles: (1) every street has a shade, (2) neighbouring tiles agree along their shared edge, (3) no heat on water / in parks,
(4) the iOS pack equals the tiles.   python3 tools/pace_check.py"""
import os, sys, json, math, struct, zlib, collections as C
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import pace_tiles as T
b = open(os.path.join(T.OUT, 'pace.pack'), 'rb').read(); n = struct.unpack('<I', b[4:8])[0]; st = 8 + 20 * n; tl = {}
for i in range(n):
    z, x, y, o, l = struct.unpack('<5I', b[8 + 20 * i:28 + 20 * i]); d = b[st + o:st + o + l]; k = d.index(b'IDAT'); L = struct.unpack('>I', d[k - 4:k])[0]
    tl[z, x, y] = np.frombuffer(zlib.decompress(d[k + 4:k + 4 + L]), np.uint8).reshape(256, 257)[:, 1:]
    assert open(os.path.join(T.OUT, 'pace', str(z), str(x), f'{y}.png'), 'rb').read() == d, 'pack differs from tile'
al = lambda i: np.where(i > 0, (i.astype(int) - 1) % T.NA + 1, 0); va = lambda i: np.where(i > 0, (i.astype(int) - 1) // T.NA, 0)
bad = 0
for z in range(T.ZMIN, T.ZMAX + 1):
    e, inner, worst = [], [], []
    for (zz, x, y), t in tl.items():
        if zz != z: continue
        inner.append(np.abs(np.diff(al(t), axis=1)).mean())
        for k, p, q in (((z, x + 1, y), t[:, -1], 0), ((z, x, y + 1), t[-1], 1)):
            o = tl.get(k); q = (o[:, 0] if q == 0 else o[0]) if o is not None else np.zeros(256, np.uint8)
            both = (p > 0) & (q > 0); e.append(np.abs(al(p) - al(q)).mean()); vd = np.abs(va(p) - va(q))[both].mean() if both.sum() > 20 else 0; worst.append((max(np.abs(al(p) - al(q)).mean(), vd / 3), k))
    w = max(worst); ok = np.mean(e) < 1.6 * np.mean(inner) + .05 and w[0] < 1.6; bad += not ok
    print(f'z{z}: {len(inner)} tiles, step across edges {np.mean(e):.3f} vs inside tiles {np.mean(inner):.3f}, worst edge {w[0]:.2f}', 'ok' if ok else 'SEAM ' + str(w))
s = np.load(os.path.join(T.CACHE, 'pace_values.npz')); lo = s['x'] / T.MLON + T.LON0; la = s['y'] / T.MLAT + T.LAT0; N = 2 ** 15 * 256
def look(la, lo):
    X = ((lo + 180) / 360 * N).astype(int); Y = ((1 - np.arcsinh(np.tan(np.radians(la))) / math.pi) / 2 * N).astype(int); out = np.zeros(len(X), np.uint8); key = (X >> 8) * 100000 + (Y >> 8); o = np.argsort(key); u, i = np.unique(key[o], return_index=True)
    for a, e, k in zip(i, np.r_[i[1:], len(o)], u):
        t = tl.get((15, int(k // 100000), int(k % 100000)))
        if t is not None: j = o[a:e]; out[j] = t[Y[j] & 255, X[j] & 255]
    return out
m = (la > T.CITY_BOX[0]) & (la < T.CITY_BOX[1]) & (lo > T.CITY_BOX[2]) & (lo < T.CITY_BOX[3]); hit = look(la[m], lo[m]) > 0
g = T.Grid(T.CITY_BOX, 10.0); pk = np.zeros((g.H, g.W), bool); ld = np.zeros((g.H, g.W), bool)
class Win: pass
for r in T.load_rings():
    if np.ptp(r[0]) * np.ptp(r[1]) < 4e4: continue
    c0 = max(int((r[0].min() - g.x0) / 10) - 2, 0); r0 = max(int((g.y1 - r[1].max()) / 10) - 2, 0); w = Win(); w.res = 10.0; w.x0 = g.x0 + c0 * 10; w.y1 = g.y1 - r0 * 10
    w.W = min(int(np.ptp(r[0]) / 10) + 5, g.W - c0); w.H = min(int(np.ptp(r[1]) / 10) + 5, g.H - r0)
    if w.W > 0 and w.H > 0: one = np.zeros((w.H, w.W), bool); T.fill(r, w, one); pk[r0:r0 + w.H, c0:c0 + w.W] |= one
for r in T.load_land(): T.fill(r, g, ld)
r, c = g.idx(s['x'][m], s['y'][m]); near = lambda a, k: T.blur(a.astype(float), k) > .02
okp = near(pk, 2)[r, c]; offland = near(~ld, 2)[r, c]; miss = ~hit & ~okp & ~offland
print(f'streets: {m.sum()} points, unshaded and not park/shore edge: {miss.sum()}'); bad += miss.sum() > 0
if miss.any(): print('  e.g.', [(round(a, 5), round(b, 5)) for a, b in zip(la[m][miss][:8], lo[m][miss][:8])])
rng = np.random.default_rng(1); q = rng.integers(0, g.H * g.W, 400000); rr, cc = q // g.W, q % g.W; X = g.x0 + (cc + .5) * 10; Y = g.y1 - (rr + .5) * 10; h = al(look(Y / T.MLAT + T.LAT0, X / T.MLON + T.LON0))
wat = ~near(ld, 2)[rr, cc]; par = ~near(~pk, 2)[rr, cc]; lnd = ~near(~ld, 2)[rr, cc] & ~near(pk, 2)[rr, cc]
print(f'water shaded {np.mean(h[wat] > 0):.2%}, park interiors shaded {np.mean(h[par] > 0):.2%}, other land shaded {np.mean(h[lnd] > 0):.2%}'); bad += (h[wat] > 0).any() + (h[par] > 0).any()
def area(nm, la0, la1, lo0, lo1): k = (la > la0) & (la < la1) & (lo > lo0) & (lo < lo1); v = np.sort(s['v'][k]); print(f'  {nm:22} typical {v[len(v) // 2]:.2f}  hottest tenth {v[int(len(v) * .9)]:.2f}  max {v[-1]:.2f}')
for a in (('Midtown', 40.745, 40.762, -73.99, -73.97), ('Chelsea/Flatiron', 40.738, 40.75, -74.0, -73.985), ('FiDi', 40.703, 40.713, -74.016, -74.003), ('Upper East Side', 40.765, 40.785, -73.965, -73.947), ('Upper West Side', 40.775, 40.795, -73.985, -73.968), ('Downtown Brooklyn', 40.687, 40.698, -73.992, -73.978), ('Hunts Point', 40.803, 40.82, -73.895, -73.872), ('E. Williamsburg', 40.703, 40.717, -73.94, -73.92), ('Springfield Gardens', 40.655, 40.663, -73.775, -73.76), ('Rockaways', 40.57, 40.60, -73.87, -73.78), ('Harlem', 40.805, 40.82, -73.955, -73.935)): area(*a)
print('ALL GOOD' if not bad else f'{bad} PROBLEM(S)'); sys.exit(bool(bad))
