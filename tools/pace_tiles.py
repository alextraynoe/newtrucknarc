#!/usr/bin/env python3
"""Where-you-find-trucks heat map -> map tiles (site Map tab + iOS app).   (12/30/2026, replaces the heat3 street-pace map)

WHAT IT SHOWS (Alex's rulings, 12/29-12/30):  plain density of YOUR weekday 9am-3pm filings, drawn as a gradient on every street.
  - 75% your own filings (smoothed 110 m), 25% a land-use guess (industrial / storage / garage floor area share warms an area, housing cools it)
    from NYC PLUTO tax lots.  Everyone's tickets and DOT truck routes were tried as the prior and dropped (no relation to your pace, see CLAUDE.md).
  - 'rode through and found little' (long legs between two filings with nothing in between) cools the shade slightly (-0.10 max).
  - Midtown (13th-60th, river to river) and the rest of the city are scaled SEPARATELY (each to its own 99th percentile) so Midtown's reds do not
    set the colours of Hunts Point or Flushing.  Every street has a shade; parks/cemeteries are cut out; Staten Island is left out.
  - One view: weekday 9am-3pm.  No hour slider, no certainty fading, no spots layer (all declined by Alex).

OUTPUT
  data/map/pace/{z}/{x}/{y}.png      palette PNG tiles (transparent where there is no street): z10-14 city-wide, z15-16 Midtown only
  data/map/pace_meta.json            when built, counts, parameters, tile ranges (the site reads the Midtown box + zoom limits from here)
  data/map/pace.pack                 same tiles in one file for the iOS app ("PTL1": u32 count, count x (z,x,y,off,len : u32), then PNG bytes)
INPUT   tools/cache/sheet_{161715193,1809279047,1576428771}.csv (the three master tabs), optionally the newest nycidlingcomplaints_full_*.csv in
        ~/Downloads (AT NYC, newer than the sheet copy), tools/cache/cscl.json (centerlines), tools/cache/parks/{parks,cem}.json,
        tools/cache/pluto_grid.json (python3 tools/pace_tiles.py --download-pluto, needs curl)
RUN     python3 tools/pace_tiles.py            (about 5 minutes; numpy only)
After a run copy data/map/pace.pack to TruckNarcAI/TruckNarcAI/Data/pace.pack in the iOS project."""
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
SIG = 110.0            # smoothing, metres
W_PRIOR = 0.25         # land-use weight
PW = 0.5               # value = (filings / zone peak) ** PW
COLD_MAX = 0.10
MIDTOWN = (40.7355, 40.7645, -74.006, -73.965)           # 13th to 60th St, river to river: its own scale
CITY_BOX = (40.54, 40.92, -74.05, -73.69)                # Staten Island is left out
MID_BOX = (40.722, 40.778, -74.015, -73.957)             # fine grid + z15/16 tiles
ZMIN, ZCITY, ZMID = 10, 14, 16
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
def load_streets():
    cs = json.load(open(os.path.join(CACHE, 'cscl.json')))
    segs = []
    for s in cs:
        if int(s.get('boroughcode') or 0) == 5: continue
        nm = (s.get('full_street_name') or '').upper(); bad = any(b in nm for b in BAD)
        major = any(w in MAJOR for w in nm.replace('.', '').split())
        for line in s['the_geom']['coordinates']:
            a = np.array(line); xs, ys = xy(a[:, 1], a[:, 0]); segs.append((xs, ys, bad, 1.0 if major else CROSS_W))
    return segs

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

def park_mask(rings, H, W, x0, y1, res):
    mk = np.zeros((H, W), bool)
    for xs, ys in rings:
        if (xs.max() - xs.min()) * (ys.max() - ys.min()) < 4e4: continue
        c0 = max(int((xs.min() - x0) / res) - 1, 0); c1 = min(int((xs.max() - x0) / res) + 2, W)
        r0 = max(int((y1 - ys.max()) / res) - 1, 0); r1 = min(int((y1 - ys.min()) / res) + 2, H)
        if c1 <= c0 or r1 <= r0: continue
        cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1))
        px = x0 + (cc + 0.5) * res; py = y1 - (rr + 0.5) * res
        inside = np.zeros(px.shape, bool); n = len(xs)
        for i in range(n):
            xa, ya, xb, yb = xs[i], ys[i], xs[(i + 1) % n], ys[(i + 1) % n]
            if ya == yb: continue
            inside ^= ((ya > py) != (yb > py)) & (px < (xb - xa) * (py - ya) / (yb - ya) + xa)
        mk[r0:r1, c0:c1] |= inside
    return mk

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

def street_rasters(g, streets, rings):
    dens = np.zeros((g.H, g.W)); mw = np.zeros((g.H, g.W))
    for xs, ys, bad, wt in streets:
        if bad: continue
        if xs.max() < g.x0 or xs.min() > g.x1 or ys.max() < g.y0 or ys.min() > g.y1: continue
        for a, b, c, d in zip(xs[:-1], ys[:-1], xs[1:], ys[1:]):
            L = math.hypot(c - a, d - b); n = max(int(L / (g.res * 0.7)), 1); t = np.arange(n + 1) / n
            r, cc = g.idx(a + (c - a) * t, b + (d - b) * t); ok = (r >= 0) & (r < g.H) & (cc >= 0) & (cc < g.W)
            np.add.at(dens, (r[ok], cc[ok]), L / (n + 1)); np.add.at(mw, (r[ok], cc[ok]), wt * L / (n + 1))
    pk = park_mask(rings, g.H, g.W, g.x0, g.y1, g.res)
    dens[pk] = 0; mw[pk] = 0
    return dens, mw, pk

def along_streets(g, pts, mwb, sg):
    """Heat travels along streets, not in circles: points are pulled onto the street raster and spread (normalised convolution) over it only,
    avenues fully weighted, cross streets at CROSS_W.  A faint round halo is mixed in so a lone filing still reads."""
    Fr = g.acc(pts[0], pts[1], np.ones(len(pts[0])))
    snap = blur(Fr, 1.5) * 2 * math.pi * 1.5 ** 2
    near = snap * mwb / max(mwb.max(), 1e-9)
    num = blur(near, sg); den = blur(mwb, sg)
    line = np.where(den > 0.02 * den.max(), num / np.maximum(den, 1e-9), 0) * mwb / max(mwb.max(), 1e-9)
    halo = blur(Fr, sg) * 2 * math.pi * sg * sg
    line *= halo.sum() / max(line.sum(), 1e-9)
    return 0.85 * line + 0.15 * halo

def build_fields(g, fl, pas, streets, rings, pluto, allpts, sig=SIG):
    sg = sig / g.res
    dens, mw, pk = street_rasters(g, streets, rings)
    mwb = blur(mw, 1.2)
    Fs = along_streets(g, (fl[:, 0], fl[:, 1]), mwb, sg)
    Cs = along_streets(g, allpts, mwb, sg)
    Ps = blur(g.acc(pas[:, 0], pas[:, 1], np.ones(len(pas))), 1.5 * sg) * 2 * math.pi * (1.5 * sg) ** 2 / 6.0
    dsm = blur(dens, 130 / g.res)
    ref = np.percentile(dsm[dsm > 0], 60) if (dsm > 0).any() else 1
    cover = np.clip((dsm / ref - 0.12) / 0.35, 0, 1) ** 0.7
    cover *= 1 - np.clip(blur(pk.astype(float), 60 / g.res) * 1.6, 0, 1)
    # water stays clear (12/30, "the water south of Manhattan is heated"): nothing is drawn farther than ~75 m from an actual street, so the harbor,
    # the rivers and the Upper Bay get no glow from the filings (FiDi's) on the shore.
    sgn = 40.0 / g.res
    nearst = blur((dens > 0).astype(float), sgn) / (1 / (math.sqrt(2 * math.pi) * sgn))
    cover *= np.clip((nearst - 0.20) / 0.25, 0, 1)
    px, py, frw, rsw, lotw = pluto
    s5 = 500.0 / g.res
    fr, rs, lot = blur(g.acc(px, py, frw), s5), blur(g.acc(px, py, rsw), s5), blur(g.acc(px, py, lotw), s5)
    sc = np.log1p(fr / np.maximum(lot, 1) * 5) - 0.6 * np.log1p(rs / np.maximum(lot, 1))
    return dict(Fs=Fs, Cs=Cs, Ps=Ps, cover=cover, sc=sc)

# areas where Alex wants everyone's tickets to count for more (12/30): Upper East Side, Upper West Side, Downtown Brooklyn.  (lat0, lat1, lon0, lon1)
OTHERS_BOOST = [(40.762, 40.800, -73.972, -73.940), (40.776, 40.806, -73.992, -73.960), (40.684, 40.706, -74.006, -73.974)]
BOOST_W = 0.45         # in those areas: 45% everyone's tickets, 45% yours, 10% land use (elsewhere 75% yours, 25% land use)

def boost_weight(g, feather=500.0):
    X, Y = g.xy_of(); w = np.zeros((g.H, g.W))
    for box in OTHERS_BOOST:
        xa, ya = [float(v) for v in xy(box[0], box[2])]; xb, yb = [float(v) for v in xy(box[1], box[3])]
        w = np.maximum(w, np.clip(1 - np.hypot(np.maximum(np.maximum(xa - X, X - xb), 0), np.maximum(np.maximum(ya - Y, Y - yb), 0)) / feather, 0, 1))
    return w

def zone_weight(g, box, feather=1200.0):
    xa, ya = [float(v) for v in xy(box[0], box[2])]; xb, yb = [float(v) for v in xy(box[1], box[3])]
    X, Y = g.xy_of()
    return np.clip(1 - np.hypot(np.maximum(np.maximum(xa - X, X - xb), 0), np.maximum(np.maximum(ya - Y, Y - yb), 0)) / feather, 0, 1)

def value(fields, wz, refs, rank_ref, wb):
    srt = rank_ref
    ls = np.clip((np.searchsorted(srt, fields['sc']) / len(srt) - 0.25) / 0.75, 0, 1) ** 1.5
    ref = wz * refs['core'] + (1 - wz) * refs['outer']
    vm = np.clip((fields['Fs'] / ref) ** PW, 0, 1)
    cold = fields['Ps'] / (fields['Ps'] + 2.0 * fields['Fs'] + 0.05)
    cold = np.clip((fields['Ps'] - 0.45) / 1.0, 0, 1) * cold ** 2 * (1 - np.clip(vm * 4, 0, 1))
    vc = np.clip((fields['Cs'] / refs['all']) ** PW, 0, 1)
    base = (1 - W_PRIOR) * vm + W_PRIOR * ls
    boosted = (1 - BOOST_W) * 0.9 * vm + BOOST_W * vc + (1 - BOOST_W) * 0.1 * ls
    return (1 - wb) * base + wb * boosted - COLD_MAX * cold

# ---------------------------------------------------------------- colours + tiles
WARM = [(0.0, (47, 100, 160)), (0.12, (120, 170, 205)), (0.26, (240, 236, 185)), (0.42, (254, 204, 92)), (0.60, (253, 141, 60)), (0.80, (227, 26, 28)), (1.0, (102, 0, 20))]
NV, NA = 48, 4
ALPHAS = [0.0, 0.14, 0.28, 0.42, 0.56]     # see-through (12/30): the base map must stay readable under blue AND red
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

class Pyr:
    """value*cover and cover, averaged 2x2 per level (so low zooms do not alias thin streets)"""
    def __init__(self, g, v, cover):
        self.g = g; self.res0 = g.res
        a = np.clip(v, 0, 1) * cover; b = cover.copy(); self.lv = [(a, b)]
        while min(a.shape) > 64:
            h, w = (a.shape[0] // 2) * 2, (a.shape[1] // 2) * 2
            a = a[:h, :w].reshape(h // 2, 2, w // 2, 2).mean((1, 3)); b = b[:h, :w].reshape(h // 2, 2, w // 2, 2).mean((1, 3)); self.lv.append((a, b))
    def sample(self, X, Y, mpp):
        L = int(max(0, min(len(self.lv) - 1, math.floor(math.log2(max(mpp / self.res0, 1e-9)))))); a, b = self.lv[L]; res = self.res0 * 2 ** L
        fx = (X - self.g.x0) / res - 0.5; fy = (self.g.y1 - Y) / res - 0.5
        x0 = np.floor(fx).astype(int); y0 = np.floor(fy).astype(int); tx = fx - x0; ty = fy - y0
        H, W = a.shape
        def g(arr, yy, xx):
            ok = (yy >= 0) & (yy < H) & (xx >= 0) & (xx < W)
            return np.where(ok, arr[np.clip(yy, 0, H - 1), np.clip(xx, 0, W - 1)], 0.0)
        def bil(arr): return (g(arr, y0, x0) * (1 - tx) * (1 - ty) + g(arr, y0, x0 + 1) * tx * (1 - ty) + g(arr, y0 + 1, x0) * (1 - tx) * ty + g(arr, y0 + 1, x0 + 1) * tx * ty)
        A, B = bil(a), bil(b)
        return np.where(B > 1e-4, A / np.maximum(B, 1e-4), 0.0), B

def merc(z, x, y):
    n = 2.0 ** z; px = (x + (np.arange(256) + 0.5) / 256) / n; py = (y + (np.arange(256) + 0.5) / 256) / n
    lon = px * 360 - 180; lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * py))))
    return lon, lat
def tiles_for(box, z):
    n = 2 ** z
    def tx(lo): return int((lo + 180) / 360 * n)
    def ty(la): return int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n)
    return range(tx(box[2]), tx(box[3]) + 1), range(ty(box[1]), ty(box[0]) + 1)

def render(pyr, z, x, y):
    lon, lat = merc(z, x, y); X, Y = xy(lat[:, None] * np.ones((1, 256)), lon[None, :] * np.ones((256, 1)))
    mpp = 156543.03392 * math.cos(math.radians(40.7)) / 2 ** z
    v, cov = pyr.sample(X, Y, mpp)
    # cold/blue areas stay faintest, hot areas strongest, but nothing is ever opaque
    ai = np.clip(np.round(np.clip(cov * (0.45 + 0.55 * np.clip(v * 2.2, 0, 1)), 0, 1) * NA), 0, NA).astype(int)
    vi = np.clip(np.round(np.clip(v, 0, 1) * (NV - 1)), 0, NV - 1).astype(int)
    idx = np.where(ai > 0, 1 + vi * NA + (ai - 1), 0).astype(np.uint8)
    return idx

def main():
    if '--download-pluto' in sys.argv: return download_pluto()
    recs = load_filings(); fl, ex, pas = exposure(recs); allpts = load_all_tickets()
    streets = load_streets(); rings = load_rings(); pluto = load_pluto()
    print('streets', len(streets), 'park rings', len(rings))
    city = Grid(CITY_BOX, 14.0)
    fc = build_fields(city, fl, pas, streets, rings, pluto, allpts)
    wz = zone_weight(city, MIDTOWN); X, Y = city.xy_of()
    core = (wz > 0.99) & (fc['cover'] > 0.5); outer = (wz < 0.01) & (fc['cover'] > 0.5)
    refs = dict(core=float(np.percentile(fc['Fs'][core], 99)), outer=float(np.percentile(fc['Fs'][outer], 99.8)), all=float(np.percentile(fc['Cs'][fc['cover'] > 0.5], 99)))
    rank_ref = np.sort(fc['sc'][fc['cover'] > 0.5])
    print('zone peaks (filings within ~110 m): Midtown', round(refs['core'], 1), 'rest of city', round(refs['outer'], 1))
    vc = value(fc, wz, refs, rank_ref, boost_weight(city))
    mid = Grid(MID_BOX, 5.0)
    fm = build_fields(mid, fl, pas, streets, rings, pluto, allpts)
    vm = value(fm, zone_weight(mid, MIDTOWN), refs, rank_ref, boost_weight(mid))
    pc, pm = Pyr(city, vc, fc['cover']), Pyr(mid, vm, fm['cover'])
    os.makedirs(os.path.join(OUT, 'pace'), exist_ok=True)
    import shutil; shutil.rmtree(os.path.join(OUT, 'pace')); os.makedirs(os.path.join(OUT, 'pace'))
    pack = []; counts = C.Counter()
    def emit(z, x, y, idx):
        if not idx.any(): return
        data = png_palette(idx); d = os.path.join(OUT, 'pace', str(z), str(x)); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, f'{y}.png'), 'wb').write(data); pack.append((z, x, y, data)); counts[z] += 1
    for z in range(ZMIN, ZCITY + 1):
        xs, ys = tiles_for(CITY_BOX, z)
        for x in xs:
            for y in ys: emit(z, x, y, render(pc, z, x, y))
    for z in range(ZCITY + 1, ZMID + 1):
        xs, ys = tiles_for(MID_BOX, z)
        for x in xs:
            for y in ys: emit(z, x, y, render(pm, z, x, y))
    print('tiles per zoom', dict(sorted(counts.items())), 'total', len(pack))
    blob = b''; ent = b''; off = 0
    for z, x, y, data in pack:
        ent += struct.pack('<IIIII', z, x, y, off, len(data)); blob += data; off += len(data)
    open(os.path.join(OUT, 'pace.pack'), 'wb').write(b'PTL1' + struct.pack('<I', len(pack)) + ent + blob)
    meta = dict(built=date.today().isoformat(), filings=int(len(fl)), through=max(r[0] for r in recs).date().isoformat(), sigma_m=SIG, prior_weight=W_PRIOR,
                zmin=ZMIN, zcity=ZCITY, zmid=ZMID, mid_box=list(MID_BOX), city_box=list(CITY_BOX), midtown=list(MIDTOWN), tiles=dict(counts),
                zone_peaks=refs, window='weekdays 9am-3pm', bytes=int(sum(len(p[3]) for p in pack)))
    json.dump(meta, open(os.path.join(OUT, 'pace_meta.json'), 'w'), indent=1)
    print('wrote data/map/pace/, pace.pack (%d KB), pace_meta.json' % (os.path.getsize(os.path.join(OUT, 'pace.pack')) // 1024))

if __name__ == '__main__': main()
