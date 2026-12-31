"""Street-level evidence for the 'where I find trucks' map: which street each filing was on, spread along that same street."""
import os, json, math, collections as C
import numpy as np
import pace_tiles as T
STEP, SUB = 18.0, 5

def samples():
    """points every ~18 m along every street people can stop on (no bridges, tunnels, expressways, Staten Island)"""
    X, Y, K, W, M, keys = [], [], [], [], [], {}; DX, DY = [], []
    for s in json.load(open(os.path.join(T.CACHE, 'cscl.json'))):
        if int(s.get('boroughcode') or 0) == 5: continue
        nm = (s.get('full_street_name') or '').upper()
        if any(b in nm for b in T.BAD): continue
        k = keys.setdefault((s.get('boroughcode'), nm), len(keys)); mj = any(w in T.MAJOR for w in nm.replace('.', '').split())
        for line in s['the_geom']['coordinates']:
            a = np.array(line); xs, ys = T.xy(a[:, 1], a[:, 0]); d = np.hypot(np.diff(xs), np.diff(ys)); L = d.sum()
            if L < 1: continue
            n = max(int(round(L / STEP)), 1); u = (np.arange(n) + .5) / n * L; cum = np.r_[0, np.cumsum(d)]
            X.append(np.interp(u, cum, xs)); Y.append(np.interp(u, cum, ys)); K.append(np.full(n, k)); ud = (np.arange(n * SUB) + .5) / (n * SUB) * L; DX.append(np.interp(ud, cum, xs)); DY.append(np.interp(ud, cum, ys)); W.append(np.full(n, L / n)); M.append(np.full(n, mj))
    return tuple(np.concatenate(v) for v in (X, Y, K, W, M, DX, DY))        # DX/DY: SUB fine points per sample, for drawing

class Near:
    def __init__(self, x, y, cell=80.0):
        self.x, self.y, self.c = x, y, cell; self.x0, self.y0 = x.min() - cell, y.min() - cell
        self.nx = int((x.max() - self.x0) / cell) + 3; k = self.key(x, y); self.o = np.argsort(k, kind='stable'); self.k = k[self.o]
    def key(self, x, y): return ((y - self.y0) / self.c).astype(np.int64) * self.nx + ((x - self.x0) / self.c).astype(np.int64)
    def __call__(self, px, py):
        """nearest sample to each point (-1 if none within ~80 m)"""
        best = np.full(len(px), -1); bd = np.full(len(px), 1e18); base = self.key(px, py)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                k = base + dy * self.nx + dx; a = np.searchsorted(self.k, k); n = np.searchsorted(self.k, k, 'right') - a
                q = np.repeat(np.arange(len(px)), n); j = self.o[np.repeat(a, n) + np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)]
                d = (self.x[j] - px[q]) ** 2 + (self.y[j] - py[q]) ** 2; o = np.lexsort((d, q)); q, j, d = q[o], j[o], d[o]
                f = np.r_[True, q[1:] != q[:-1]] if len(q) else np.zeros(0, bool); q, j, d = q[f], j[f], d[f]; m = d < bd[q]; bd[q[m]] = d[m]; best[q[m]] = j[m]
        return best

def same_street(sx, sy, sk, near, px, py, sig):
    """sum over filings on the SAME street of exp(-d2/2sig2), at every sample"""
    j = near(px, py); ok = j >= 0; out = np.zeros(len(sx)); order = np.argsort(sk, kind='stable'); srt = sk[order]; fk = sk[j[ok]]; fx, fy = sx[j[ok]], sy[j[ok]]
    for k in np.unique(fk):
        idx = order[np.searchsorted(srt, k):np.searchsorted(srt, k, 'right')]; m = fk == k
        for c in range(0, m.sum(), 400):
            a, b = fx[m][c:c + 400], fy[m][c:c + 400]
            out[idx] += np.exp(-((sx[idx][:, None] - a) ** 2 + (sy[idx][:, None] - b) ** 2) / (2 * sig * sig)).sum(1)
    return out

def area(sx, sy, px, py, sig, box=T.CITY_BOX, res=20.0):
    g = T.Grid((box[0] - .01, box[1] + .01, box[2] - .013, box[3] + .013), res); sg = sig / res
    a = T.blur(g.acc(px, py, np.ones(len(px))), sg) * 2 * math.pi * sg * sg
    fx = np.clip((sx - g.x0) / res - .5, 0, g.W - 2.001); fy = np.clip((g.y1 - sy) / res - .5, 0, g.H - 2.001); i, j = fy.astype(int), fx.astype(int); u, v = fy - i, fx - j
    return a[i, j] * (1 - u) * (1 - v) + a[i + 1, j] * u * (1 - v) + a[i, j + 1] * (1 - u) * v + a[i + 1, j + 1] * u * v
