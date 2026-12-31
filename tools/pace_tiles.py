#!/usr/bin/env python3
"""Where-you-find-trucks heat map -> map tiles (site Map tab + iOS app).   (v2, 12/30/2026)

WHAT IT SHOWS (Alex's rulings, 12/29-12/30): density of YOUR weekday 9am-3pm filings as a gradient over every street.
  - 75% your own filings, 25% a land-use guess (industrial / storage / garage space warms, housing cools; NYC PLUTO).  Upper East Side, Upper West Side
    and Downtown Brooklyn: 45% everyone's tickets.  Midtown (13th-60th) has its own scale.  Springfield Gardens is lifted by hand (Alex's word, not data).
  - 'rode through and found little' cools the shade slightly.  Parks, cemeteries and water are clear; Staten Island is left out.  One view, see-through.
HOW (v2): every ~18 m of street gets ONE value, computed once for the whole city: filings within 110 m (avenues full, cross streets 0.45) + 4 x filings on
  the SAME street (140 m along it).  Holding out Oct-Dec 2026 this predicts later filings better than v1 (57% vs 54.5% on the hottest 1% of streets,
  log-lik -13.89 vs -14.11; same direction from July).  Caveat: it predicts where he FILES, which includes where he chooses to go.
  Tiles only draw those values, with fixed constants, so neighbours always agree.  (v1 normalised each chunk to its own maximum = seams and pale strips.)
OUTPUT  data/map/pace/{z}/{x}/{y}.png (z10-15, whole city), pace_meta.json, pace.pack (iOS: "PTL1", u32 count, count x (z,x,y,off,len u32), PNG bytes)
INPUT   tools/cache: sheet_*.csv, cscl.json, parks/, boro.json (NYC gthc-hcne), pluto_grid.json (--download-pluto), heat3_tickets.npz; newest ~/Downloads export
RUN     python3 tools/pace_tiles.py     (~2 min).  Then copy data/map/pace.pack to TruckNarcAI/TruckNarcAI/Data/ in the iOS project."""
import sys, os, io, csv, json, math, glob, zlib, struct, subprocess, collections as C
from datetime import datetime, date
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools', 'cache')
OUT = os.path.join(ROOT, 'data', 'map')
LAT0, LON0 = 40.75, -73.98
MLAT, MLON = 111200.0, 84400.0
def xy(la, lo): return ((np.asarray(lo) - LON0) * MLON, (np.asarray(la) - LAT0) * MLAT)

# model parameters (see header)
SIG, SIG_ST, K_ST = 110.0, 140.0, 4.0     # area radius, along-street radius, weight of same-street filings
W_PRIOR, PW, COLD_MAX = 0.25, 0.5, 0.10
HAND = [(40.6585, -73.7675, 700.0, 0.86)]  # Springfield Gardens
MIDTOWN = (40.7355, 40.7645, -74.006, -73.965)           # 13th to 60th St, river to river: its own scale
CITY_BOX = (40.54, 40.92, -74.05, -73.69)                # Staten Island is left out
ZMIN, ZMAX = 10, 15
RES, PAD = 4.0, 450.0  # drawing grid, margin (both metres)
HOL = {'2022-11-24','2022-12-26','2023-01-02','2023-01-16','2023-02-20','2023-05-29','2023-06-19','2023-07-04','2023-09-04','2023-11-23','2023-12-25',
       '2024-01-01','2024-01-15','2024-02-19','2024-05-27','2024-06-19','2024-07-04','2024-09-02','2024-11-28','2024-12-25',
       '2025-01-01','2025-01-20','2025-02-17','2025-05-26','2025-06-19','2025-07-04','2025-09-01','2025-11-27','2025-12-25',
       '2026-01-01','2026-01-19','2026-02-16','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-10-12','2026-11-11','2026-11-26','2026-12-25'}
MAJOR = {'AVE', 'AVENUE', 'BLVD', 'BOULEVARD', 'BROADWAY', 'PARKWAY', 'PKWY', 'ROAD', 'RD', 'TURNPIKE', 'TPKE', 'CONCOURSE', 'BOWERY', 'PLAZA'}
CROSS_W = 0.45         # cross streets carry less of the heat than avenues (Alex: heat should follow the major avenues, not sit in dots)
BAD = ('BRIDGE', 'TUNNEL', 'EXPRESSWAY', 'FDR', 'F D R', 'HIGHWAY', 'THRUWAY')

def pdt(s):
    try: return datetime.strptime(s.strip(), '%Y-%m-%d, %I:%M:%S %p')
    except Exception: return None

# ---------------------------------------------------------------- filings
def load_filings():
    recs = []; last_atnyc = datetime(2000, 1, 1)
    for gid, ds in (('161715193', 'ATNYC'), ('1809279047', 'AT'), ('1576428771', 'MBT')):
        p = os.path.join(CACHE, f'sheet_{gid}.csv')
        if not os.path.exists(p): continue
        r = csv.reader(open(p, encoding='utf-8', errors='ignore')); next(r, None)
        for x in r:
            x += [''] * (33 - len(x))
            f, t = pdt(x[18]), pdt(x[19])
            try: la, lo = float(x[20]), float(x[21])
            except ValueError: continue
            if not f or not (40.4 < la < 41 and -74.3 < lo < -73.6): continue
            if not t or (t - f).total_seconds() < 0 or (t - f).total_seconds() > 3 * 3600: t = f
            recs.append((f, t, la, lo))
            if ds == 'ATNYC' and f > last_atnyc: last_atnyc = f
    exp = sorted(glob.glob(os.path.expanduser('~/Downloads/nycidlingcomplaints_full_*.csv')))
    added = 0
    if exp:
        for r in csv.DictReader(open(exp[-1], encoding='utf-8', errors='ignore')):
            f, t = pdt(r['From']), pdt(r['To'])
            try: la, lo = float(r['Latitude']), float(r['Longitude'])
            except (ValueError, KeyError): continue
            if not f or f <= last_atnyc or not (40.4 < la < 41 and -74.3 < lo < -73.6): continue
            if not t or (t - f).total_seconds() < 0 or (t - f).total_seconds() > 3 * 3600: t = f
            recs.append((f, t, la, lo)); added += 1
        print('export', os.path.basename(exp[-1]), 'added', added)
    return recs

def exposure(recs):
    byday = C.defaultdict(list)
    for f, t, la, lo in recs:
        if f.weekday() < 5 and str(f.date()) not in HOL and 9 <= f.hour < 15: byday[f.date()].append((f, t, la, lo))
    fl = []; ex = []; pas = []
    for d, seq in byday.items():
        seq.sort()
        runs = []; cur = [seq[0]]
        for a, b in zip(seq, seq[1:]):
            if (b[0] - a[1]).total_seconds() / 60 > 90: runs.append(cur); cur = [b]
            else: cur.append(b)
        runs.append(cur)
        for run in runs:
            x0, y0 = xy(run[0][2], run[0][3]); ex.append((float(x0), float(y0), 10 / 60))
            xl, yl = xy(run[-1][2], run[-1][3]); ex.append((float(xl), float(yl), 5 / 60))
            for r in run:
                x, y = xy(r[2], r[3]); fl.append((float(x), float(y)))
                ex.append((float(x), float(y), max((r[1] - r[0]).total_seconds() / 60, 1.0) / 60))
            for a, b in zip(run, run[1:]):
                ax, ay = map(float, xy(a[2], a[3])); bx, by = map(float, xy(b[2], b[3]))
                dist = math.hypot(bx - ax, by - ay)
                G = max((b[0] - a[1]).total_seconds() / 60, 0)
                ride = 1.27 * dist / 250.0
                work = min(G, 35.0) if dist < 400 else min(max(G - ride, 0), 35.0)
                ex.append((ax, ay, work / 2 / 60)); ex.append((bx, by, work / 2 / 60))
                if dist > 800:                                   # rode through: nothing found in between
                    n = int(dist // 100)
                    for i in range(2, n - 1):
                        t_ = i / n; pas.append((ax + (bx - ax) * t_, ay + (by - ay) * t_))
    print('weekday 9-3 filings', len(fl), 'days', len(byday), 'pass-through samples', len(pas))
    return np.array(fl), np.array(ex), np.array(pas)

# ---------------------------------------------------------------- map data
def load_rings():
    out = []
    for p in json.load(open(os.path.join(CACHE, 'parks', 'parks.json'))):
        for poly in (p.get('multipolygon') or {}).get('coordinates', []):
            a = np.array(poly[0]); out.append(xy(a[:, 1], a[:, 0]))
    c = json.load(open(os.path.join(CACHE, 'parks', 'cem.json')))
    for e in c.get('elements', []):
        g = e.get('geometry')
        if g and len(g) > 3: out.append(xy([q['lat'] for q in g], [q['lon'] for q in g]))
    return out

def load_pluto():
    p = os.path.join(CACHE, 'pluto_grid.json')
    if not os.path.exists(p): sys.exit('missing tools/cache/pluto_grid.json - run: python3 tools/pace_tiles.py --download-pluto')
    pl = json.load(open(p)); g = lambda r, k: float(r.get(k, 0) or 0)
    px, py = xy(np.array([float(r['la']) for r in pl]), np.array([float(r['lo']) for r in pl]))
    return (px, py, np.array([g(r, 'fac') + g(r, 'stg') + g(r, 'gar') for r in pl]),
            np.array([g(r, 'res') for r in pl]), np.array([g(r, 'lot') for r in pl]))

def download_pluto():
    url = 'https://data.cityofnewyork.us/resource/64uk-42ks.json'
    q = ['--data-urlencode', '$select=round(latitude,3) as la, round(longitude,3) as lo, sum(lotarea) as lot, sum(factryarea) as fac, sum(strgearea) as stg, sum(garagearea) as gar, sum(retailarea) as ret, sum(officearea) as off, sum(comarea) as com, sum(resarea) as res, sum(unitsres) as units, count(*) as n',
         '--data-urlencode', '$group=la,lo', '--data-urlencode', '$limit=300000', '--data-urlencode', '$where=latitude is not null']
    subprocess.check_call(['curl', '-s', '--max-time', '300', '-G', url] + q + ['-o', os.path.join(CACHE, 'pluto_grid.json')])
    print('saved tools/cache/pluto_grid.json')

# ---------------------------------------------------------------- fields
def blur(a, sig):
    if sig < 0.01: return a
    H, W = a.shape
    ky = np.fft.fftfreq(H)[:, None]; kx = np.fft.rfftfreq(W)[None, :]
    F = np.fft.rfft2(a); F *= np.exp(-2 * math.pi ** 2 * sig ** 2 * (kx ** 2 + ky ** 2))
    return np.maximum(np.fft.irfft2(F, s=a.shape), 0)

def fill(ring, g, out):
    """even-odd polygon fill, XORed into out (numpy scanline)"""
    x, y = ring; r = (g.y1 - y) / g.res - .5; c = (x - g.x0) / g.res - .5
    r0, r1, c0, c1 = r, np.roll(r, -1), c, np.roll(c, -1); lo, hi = np.minimum(r0, r1), np.maximum(r0, r1); m = (hi > 0) & (lo < g.H) & (r0 != r1)
    if not m.any(): return
    r0, r1, c0, c1, lo, hi = r0[m], r1[m], c0[m], c1[m], lo[m], hi[m]
    a = np.maximum(np.ceil(lo), 0).astype(int); n = np.maximum(np.minimum(np.ceil(hi), g.H).astype(int) - a, 0)
    e = np.repeat(np.arange(len(n)), n); rr = a[e] + np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)
    cc = np.clip(np.ceil(c0[e] + (rr - r0[e]) * (c1 - c0)[e] / (r1 - r0)[e]), 0, g.W).astype(int)
    t = np.bincount(rr * (g.W + 1) + cc, minlength=g.H * (g.W + 1)).reshape(g.H, g.W + 1)
    out ^= (np.cumsum(t, 1)[:, :g.W] & 1).astype(bool)

def load_land():
    out = []
    for b in json.load(open(os.path.join(CACHE, 'boro.json'))):
        if b['boroname'] == 'Staten Island': continue
        for pg in b['the_geom']['coordinates']:
            for r in pg: a = np.array(r); out.append(xy(a[:, 1], a[:, 0]))
    return out

class Grid:
    def __init__(self, bbox, res):
        self.res = res
        self.x0, self.y0 = [float(v) for v in xy(bbox[0], bbox[2])]; self.x1, self.y1 = [float(v) for v in xy(bbox[1], bbox[3])]
        self.W = int((self.x1 - self.x0) / res) + 1; self.H = int((self.y1 - self.y0) / res) + 1
    def idx(self, x, y): return ((self.y1 - np.asarray(y)) / self.res).astype(int), ((np.asarray(x) - self.x0) / self.res).astype(int)
    def acc(self, xs, ys, ws):
        r, c = self.idx(xs, ys); ok = (r >= 0) & (r < self.H) & (c >= 0) & (c < self.W)
        return np.bincount(r[ok] * self.W + c[ok], weights=np.asarray(ws)[ok], minlength=self.H * self.W).reshape(self.H, self.W)
    def xy_of(self):
        rr, cc = np.mgrid[0:self.H, 0:self.W]
        return self.x0 + (cc + 0.5) * self.res, self.y1 - (rr + 0.5) * self.res

def load_all_tickets():
    """everyone's weekday 9am-3pm tickets (2022-06 .. 2025-08); used only where Alex asked for more weight on others' data"""
    z = np.load(os.path.join(CACHE, 'heat3_tickets.npz')); m = (z['w'] == 1)
    day = z['day'][m]; hr = z['hr'][m]; dow = (5 + day) % 7
    start = (date(2022, 6, 1) - date(2022, 1, 1)).days; end = (date(2025, 8, 31) - date(2022, 1, 1)).days
    k = (dow < 5) & (hr >= 9) & (hr < 15) & (day >= start) & (day <= end)
    return xy(z['lat'][m][k], z['lon'][m][k])

# areas where Alex wants everyone's tickets to count for more (12/30): Upper East Side, Upper West Side, Downtown Brooklyn.  (lat0, lat1, lon0, lon1)
OTHERS_BOOST = [(40.762, 40.800, -73.972, -73.940), (40.776, 40.806, -73.992, -73.960), (40.684, 40.706, -74.006, -73.974)]
BOOST_W = 0.45         # in those areas: 45% everyone's tickets, 45% yours, 10% land use (elsewhere 75% yours, 25% land use)

def boost_weight(X, Y, feather=500.0):
    w = np.zeros(len(X))
    for box in OTHERS_BOOST: w = np.maximum(w, zone_weight(X, Y, box, feather))
    return w

def zone_weight(X, Y, box, feather=1200.0):
    xa, ya = [float(v) for v in xy(box[0], box[2])]; xb, yb = [float(v) for v in xy(box[1], box[3])]
    return np.clip(1 - np.hypot(np.maximum(np.maximum(xa - X, X - xb), 0), np.maximum(np.maximum(ya - Y, Y - yb), 0)) / feather, 0, 1)

def wpct(v, w, p): o = np.argsort(v); c = np.cumsum(w[o]); return float(v[o][min(np.searchsorted(c, p / 100 * c[-1]), len(v) - 1)])

def street_values(sx, sy, sk, sw, sm, fl, pas, pluto, allpts):
    import pace_streets as S
    near = S.Near(sx, sy); cls = np.where(sm, 1.0, CROSS_W)
    ev = lambda px, py: S.area(sx, sy, px, py, SIG) * cls + K_ST * S.same_street(sx, sy, sk, near, px, py, SIG_ST)
    F = ev(fl[:, 0], fl[:, 1]); A = ev(*allpts); Ps = S.area(sx, sy, pas[:, 0], pas[:, 1], 165.0) / 6
    px, py, frw, rsw, lotw = pluto; g = Grid(CITY_BOX, 25.0); q = lambda w: blur(g.acc(px, py, w), 20.0)
    lot = q(lotw); sc = np.log1p(q(frw) / np.maximum(lot, 1) * 5) - 0.6 * np.log1p(q(rsw) / np.maximum(lot, 1))
    r, c = g.idx(sx, sy); sc = sc[np.clip(r, 0, g.H - 1), np.clip(c, 0, g.W - 1)]
    wz = zone_weight(sx, sy, MIDTOWN); core, outer = wz > .99, wz < .01
    refs = dict(core=wpct(F[core], sw[core], 99), outer=wpct(F[outer], sw[outer], 99.8), all=wpct(A, sw, 99))
    ls = np.clip((np.searchsorted(np.sort(sc), sc) / len(sc) - 0.25) / 0.75, 0, 1) ** 1.5
    ref = wz * refs['core'] + (1 - wz) * refs['outer']; vm = np.clip((F / ref) ** PW, 0, 1); vc = np.clip((A / refs['all']) ** PW, 0, 1)
    cold = np.clip((Ps - 0.45), 0, 1) * (Ps / (Ps + 2 * F / (1 + K_ST) + .05)) ** 2 * (1 - np.clip(vm * 4, 0, 1))
    wb = boost_weight(sx, sy)
    v = (1 - wb) * ((1 - W_PRIOR) * vm + W_PRIOR * ls) + wb * ((1 - BOOST_W) * .9 * vm + BOOST_W * vc + (1 - BOOST_W) * .1 * ls) - COLD_MAX * cold
    for la, lo, rad, top in HAND:
        hx, hy = xy(la, lo); v = np.maximum(v, top * np.clip(1.6 - np.hypot(sx - hx, sy - hy) / rad, 0, 1) * np.where(sm, 1, .88))
    return np.clip(v, 0, 1), refs

# ---------------------------------------------------------------- colours + tiles
WARM = [(0.0, (47, 100, 160)), (0.12, (120, 170, 205)), (0.26, (240, 236, 185)), (0.42, (254, 204, 92)), (0.60, (253, 141, 60)), (0.80, (227, 26, 28)), (1.0, (102, 0, 20))]
NV, NA = 36, 7
ALPHAS = [0.56 * i / 7 for i in range(8)]     # see-through (12/30): the base map must stay readable under blue AND red
def ramp_rgb(v):
    out = np.zeros(v.shape + (3,))
    for (a, ca), (b, cb) in zip(WARM, WARM[1:]):
        m = (v >= a) & (v <= b); t = ((v - a) / (b - a))[m][:, None]; out[m] = np.array(ca) * (1 - t) + np.array(cb) * t
    return out
def palette():
    plte = [(0, 0, 0)]; trns = [0]
    levels = ramp_rgb(np.linspace(0, 1, NV))
    for vi in range(NV):
        for ai in range(1, NA + 1):
            plte.append(tuple(int(round(c)) for c in levels[vi])); trns.append(int(round(ALPHAS[ai] * 255)))
    return plte, trns
PLTE, TRNS = palette()

def png_palette(idx):
    H, W = idx.shape
    raw = b''.join(b'\x00' + idx[i].tobytes() for i in range(H))
    def ch(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 3, 0, 0, 0)) + ch(b'PLTE', bytes(c for p in PLTE for c in p)) +
            ch(b'tRNS', bytes(TRNS)) + ch(b'IDAT', zlib.compress(raw, 9)) + ch(b'IEND', b''))

def tiles_for(box, z):
    n = 2 ** z; tx = lambda lo: int((lo + 180) / 360 * n); ty = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n)
    return range(tx(box[2]), tx(box[3]) + 1), range(ty(box[1]), ty(box[0]) + 1)

G = {}
def draw(xy14):
    """one zoom-14 square -> its four zoom-15 tiles as (value x cover, cover)"""
    x, y = xy14; n = 2.0 ** 14; lat = lambda t: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * t / n)))); lon = lambda t: t / n * 360 - 180
    pa, po = PAD / MLAT, PAD / MLON; g = Grid((lat(y + 1) - pa, lat(y) + pa, lon(x) - po, lon(x + 1) + po), RES)
    m = (G['x'] > g.x0) & (G['x'] < g.x1) & (G['y'] > g.y0) & (G['y'] < g.y1)
    if not m.any(): return xy14, None
    w, v, px, py = G['w'][m], G['v'][m], G['x'][m], G['y'][m]; D = g.acc(px, py, w); N = g.acc(px, py, w * v)
    b = lambda a, metres: blur(a, metres / RES)
    ds = b(D, 9.0); vs = b(N, 9.0) / np.maximum(ds, 1e-9); prof = np.clip(ds * math.sqrt(2 * math.pi) * 9.0 / RES ** 2, 0, 1)       # 1 on a street's centre line, fixed constant
    d1, d2 = b(D, 45.0), b(D, 140.0); halo = (b(N, 45.0) + .05 * b(N, 140.0)) / np.maximum(d1 + .05 * d2, 1e-9)
    val = halo * .82 * (1 - prof) + vs * prof
    land = np.zeros((g.H, g.W), bool); park = np.zeros((g.H, g.W), bool)
    for r in G['land']: fill(r, g, land)
    for r in G['rings']:
        if r[0].max() < g.x0 or r[0].min() > g.x1 or r[1].max() < g.y0 or r[1].min() > g.y1 or np.ptp(r[0]) * np.ptp(r[1]) < 4e4: continue
        one = np.zeros((g.H, g.W), bool); fill(r, g, one); park |= one
    reach = np.clip(d2 * math.sqrt(2 * math.pi) * 140.0 / RES ** 2 / .35, 0, 1)            # fades out only ~250 m from the last street (runways, rail yards)
    cov = b((land & ~park).astype(float), 5.0) * reach; out = []
    for dx in (0, 1):
        for dy in (0, 1):
            n2 = 2.0 ** 15; t = (np.arange(256) + .5) / 256; lo = (2 * x + dx + t) / n2 * 360 - 180; la = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (2 * y + dy + t) / n2))))
            X, _ = xy(40.0, lo); _, Y = xy(la, -74.0); c = (X - g.x0) / RES - .5; r = (g.y1 - Y) / RES - .5
            ci, ri = c.astype(int), r.astype(int); cf, rf = (c - ci)[None, :], (r - ri)[:, None]
            bil = lambda a: (a[np.ix_(ri, ci)] * (1 - cf) + a[np.ix_(ri, ci + 1)] * cf) * (1 - rf) + (a[np.ix_(ri + 1, ci)] * (1 - cf) + a[np.ix_(ri + 1, ci + 1)] * cf) * rf
            cv = bil(cov); out.append(((2 * x + dx, 2 * y + dy), np.stack([bil(val) * cv, cv]).astype(np.float32)))
    return xy14, out

def encode(a):
    cov = a[1]; v = np.where(cov > 1e-3, a[0] / np.maximum(cov, 1e-3), 0)
    ai = np.clip(np.round(cov * (0.45 + 0.55 * np.clip(v * 2.2, 0, 1)) * NA), 0, NA).astype(int); vi = np.clip(np.round(v * (NV - 1)), 0, NV - 1).astype(int)
    return np.where(ai > 0, 1 + vi * NA + (ai - 1), 0).astype(np.uint8)
def enc_png(kv):
    i = encode(kv[1]); return kv[0], (png_palette(i) if i.any() else None)

def main():
    if '--download-pluto' in sys.argv: return download_pluto()
    import pace_streets as S, multiprocessing as mp, shutil
    recs = load_filings(); fl, ex, pas = exposure(recs); sx, sy, sk, sw, sm, dx, dy = S.samples()
    v, refs = street_values(sx, sy, sk, sw, sm, fl, pas, load_pluto(), load_all_tickets()); print('street values done', refs, flush=True)
    np.savez(os.path.join(CACHE, 'pace_values.npz'), x=sx, y=sy, w=sw, v=v, major=sm)
    G.update(x=dx, y=dy, w=np.repeat(sw / S.SUB, S.SUB), v=np.repeat(v, S.SUB), land=load_land(), rings=load_rings())
    xs, ys = tiles_for(CITY_BOX, 14); lv = {}; pack = []; counts = C.Counter()
    with mp.get_context('fork').Pool(5) as pool:
        for _, out in pool.imap_unordered(draw, [(x, y) for x in xs for y in ys], 4):
            for k, a in out or []:
                if a[1].max() > .02: lv[k] = a
        print('drawn', len(lv), flush=True)
        shutil.rmtree(os.path.join(OUT, 'pace'), ignore_errors=True)
        for z in range(ZMAX, ZMIN - 1, -1):                       # lower zooms are averages of the zoom above: nothing to disagree about
            for (x, y), data in pool.imap(enc_png, sorted(lv.items(), key=lambda t: t[0]), 8):
                if data is None: continue
                d = os.path.join(OUT, 'pace', str(z), str(x)); os.makedirs(d, exist_ok=True); open(os.path.join(d, f'{y}.png'), 'wb').write(data); pack.append((z, x, y, data)); counts[z] += 1
            up = {}
            for (x, y), a in lv.items():
                t = up.setdefault((x // 2, y // 2), np.zeros((2, 256, 256), np.float32)); r, c = (y % 2) * 128, (x % 2) * 128
                t[:, r:r + 128, c:c + 128] = a.reshape(2, 128, 2, 128, 2).mean((2, 4))
            lv = up
    pack.sort(key=lambda t: t[:3]); ent = b''; off = 0
    for z, x, y, data in pack: ent += struct.pack('<IIIII', z, x, y, off, len(data)); off += len(data)
    open(os.path.join(OUT, 'pace.pack'), 'wb').write(b'PTL1' + struct.pack('<I', len(pack)) + ent + b''.join(p[3] for p in pack))
    meta = dict(built=date.today().isoformat(), filings=int(len(fl)), through=max(r[0] for r in recs).date().isoformat(), sigma_m=SIG, prior_weight=W_PRIOR, zmin=ZMIN, zmax=ZMAX,
                city_box=list(CITY_BOX), midtown=list(MIDTOWN), tiles=dict(sorted(counts.items())), zone_peaks=refs, window='weekdays 9am-3pm', bytes=off)
    json.dump(meta, open(os.path.join(OUT, 'pace_meta.json'), 'w'), indent=1); print('tiles', meta['tiles'], 'pack', off // 1024, 'KB')

if __name__ == '__main__': main()
