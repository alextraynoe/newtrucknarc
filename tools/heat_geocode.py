"""Offline geocoder for the heat map. Reads tools/cache/heat_tickets.csv (heat_download.js) + tools/cache/cscl.json (heat_cscl.js)
and writes tools/cache/heat_points.json: [[lat, lon, ticketCount], ...] (points rounded to ~1 m, tickets summed).
Three ticket shapes, all in violation_location_street_name (30-char truncated!):
  1. house number + street        -> interpolated along the centerline segment whose address range holds the number
  2. 'ON A BETWEEN B AND C'       -> midpoint of A x B and A x C (just A x B when C was cut off)
  3. 'INTERSECTION OF A AND B' / 'VIC A AND B' -> A x B
  fallback: centroid of street A inside the ticket's ZIP.  Anything that can't be placed is counted and reported, never silently dropped."""
import csv, json, re, math, collections, sys
BORO = {'MANHATTAN': '1', 'BRONX': '2', 'BROOKLYN': '3', 'QUEENS': '4', 'STATEN IS': '5', 'STATEN ISLAND': '5'}
ORD = {'FIRST':'1','SECOND':'2','THIRD':'3','FOURTH':'4','FIFTH':'5','SIXTH':'6','SEVENTH':'7','EIGHTH':'8','NINTH':'9','TENTH':'10','ELEVENTH':'11','TWELFTH':'12'}
SUF = {'STREET':'ST','AVENUE':'AVE','AV':'AVE','BOULEVARD':'BLVD','PLACE':'PL','ROAD':'RD','DRIVE':'DR','PARKWAY':'PKWY','EXPRESSWAY':'EXPY',
       'TERRACE':'TER','LANE':'LN','COURT':'CT','SQUARE':'SQ','HIGHWAY':'HWY','TURNPIKE':'TPKE','PLAZA':'PLZ','CIRCLE':'CIR','BRIDGE':'BRG','EXPWY':'EXPY','EXPRESSWY':'EXPY',
       'WEST':'W','EAST':'E','NORTH':'N','SOUTH':'S','SAINT':'ST','BWAY':'BROADWAY','STR':'ST'}
def norm(s):
    s = s.upper().replace('&', ' AND ').replace('.', ' ').replace("'", '').replace(',', ' ')
    s = re.sub(r'\b(AVENUE|AVE) OF THE AMERICAS\b', '6 AVE', s)
    s = re.sub(r'\b([NSEW])(\d)', r'\1 \2', s)
    s = re.sub(r'\b(STREET|AVENUE|AVE|AV|ST|RD|DR|DRIVE|BLVD|PL|PLACE|WAY|BROADWAY|BWAY|PKWY|LANE|CT|TER|PLAZA|BOULEVARD|ROAD|SQ|SQUARE)B\b', r'\1', s)
    s = re.sub(r'\b(\d+)(ST|ND|RD|TH)\b', r'\1', s)
    toks = [ORD.get(t, t) for t in s.split()]
    toks = [SUF.get(t, t) for t in toks]
    return ' '.join(toks).strip()
def hn_val(h):
    h = h.strip()
    m = re.fullmatch(r'(\d+)-(\d+)', h)
    if m: return int(m.group(1)) * 1000 + int(m.group(2))
    return int(h) if h.isdigit() else None
def r5(x): return round(x, 5)

print('loading centerline...', flush=True)
segs = json.load(open('tools/cache/cscl.json'))
by_name = collections.defaultdict(list)      # (boro, normname) -> [seg]
nodes = collections.defaultdict(lambda: collections.defaultdict(set))   # boro -> street -> {node}
node_xy = {}
S = []
for r in segs:
    coords = [c for part in r['the_geom']['coordinates'] for c in part]
    if len(coords) < 2: continue
    b = r['boroughcode']; names = {norm(r['full_street_name']), norm(r['stname_label'])}
    seg = {'c': coords, 'lo_l': hn_val(r.get('l_low_hn', '') or ''), 'hi_l': hn_val(r.get('l_high_hn', '') or ''),
           'lo_r': hn_val(r.get('r_low_hn', '') or ''), 'hi_r': hn_val(r.get('r_high_hn', '') or ''),
           'zip': {r.get('l_zip'), r.get('r_zip')} - {None, ''}}
    for nm in names:
        if not nm: continue
        by_name[(b, nm)].append(seg)
        for end in (coords[0], coords[-1]):
            k = (r5(end[0]), r5(end[1])); nodes[b][nm].add(k); node_xy[k] = (end[1], end[0])
names_by_boro = {b: sorted(nodes[b].keys()) for b in nodes}
nospace = {b: {n.replace(' ', ''): n for n in names_by_boro[b]} for b in names_by_boro}
print('streets', sum(len(v) for v in nodes.values()), flush=True)

def resolve_name(b, nm, allowed=None):
    """exact normalised name, else a UNIQUE name that starts with it (30-char truncation)."""
    if (b, nm) in by_name and (allowed is None or nm in allowed): return nm
    if len(nm) < 3: return None
    ns = nospace.get(b, {}).get(nm.replace(' ', ''))
    if ns and (allowed is None or ns in allowed): return ns
    if len(nm) >= 4 and nm.endswith('B') and (b, nm[:-1]) in by_name and (allowed is None or nm[:-1] in allowed): return nm[:-1]
    pool = allowed if allowed is not None else names_by_boro.get(b, [])
    c = [n for n in pool if n.startswith(nm)]
    if len(c) == 1: return c[0]
    if len(c) > 1:                      # prefer the one with the most segments (main thoroughfare)
        c.sort(key=lambda n: -len(by_name[(b, n)])); return c[0]
    return None
def spread(b, nm, zipc):
    """No cross street to go on: spread the ticket evenly over the street's blocks in that ZIP, so a vague address can't fake a hot spot."""
    ss = by_name.get((b, nm), [])
    sel = [s for s in ss if zipc and zipc in s['zip']] or ss
    if not sel: return None
    if len(sel) > 60: sel = sel[::len(sel) // 60 + 1]
    return [(along(s['c'], 0.5)[0], along(s['c'], 0.5)[1], 1.0 / len(sel)) for s in sel]
def centroid(b, nm, zipc):
    ss = by_name.get((b, nm), [])
    sel = [s for s in ss if zipc and zipc in s['zip']] or ss
    if not sel: return None
    pts = [s['c'][len(s['c']) // 2] for s in sel]
    return (sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts))
def crossings(b, a, c_name):
    return [node_xy[k] for k in nodes[b][a] & nodes[b][c_name]]
def pick(nodes_, ref):
    if not nodes_: return None
    if ref is None or len(nodes_) == 1: return nodes_[0]
    return min(nodes_, key=lambda p: (p[0] - ref[0]) ** 2 + (p[1] - ref[1]) ** 2)
def crossing_names(b, a):
    """street names that share an endpoint node with street a"""
    out = set(); 
    for k in nodes[b][a]:
        for nm, ks in nodes[b].items():
            pass
    return out
# node -> streets (for cross-street lookup)
node_streets = collections.defaultdict(lambda: collections.defaultdict(set))
for b, d in nodes.items():
    for nm, ks in d.items():
        for k in ks: node_streets[b][k].add(nm)
def cross_candidates(b, a):
    out = set()
    for k in nodes[b][a]: out |= node_streets[b][k]
    out.discard(a); return out

def interp(b, st, h, zipc):
    nm = resolve_name(b, st); 
    if not nm: return None
    v = hn_val(h)
    if v is None: return None
    best = None
    for s in by_name[(b, nm)]:
        for lo, hi in ((s['lo_l'], s['hi_l']), (s['lo_r'], s['hi_r'])):
            if lo is None or hi is None or (lo % 2) != (v % 2): continue
            if lo <= v <= hi:
                f = 0.5 if hi == lo else (v - lo) / (hi - lo)
                return along(s['c'], f)
            d = min(abs(v - lo), abs(v - hi))
            if best is None or d < best[0]: best = (d, s, lo, hi)
    if best and best[0] <= 300:
        d, s, lo, hi = best; return along(s['c'], 0.0 if v < lo else 1.0)
    return centroid(b, nm, zipc)
def along(c, f):
    L = [math.hypot(c[i+1][0]-c[i][0], c[i+1][1]-c[i][1]) for i in range(len(c)-1)]
    t = f * sum(L)
    for i, l in enumerate(L):
        if t <= l or i == len(L) - 1:
            u = 0 if l == 0 else min(1, t / l); return (c[i][1] + (c[i+1][1]-c[i][1]) * u, c[i][0] + (c[i+1][0]-c[i][0]) * u)
        t -= l

PREFIX = re.compile(r'^(ON THE CORNER OFF|ON THE CORNER OF|THE CORNER OF|THE CORNER OFF|CORNER OF|CORNER|ON|INTERSECTION OF|INTERSECTION|VIC|VICINITY OF|IFO|OPP|OPPOSITE|NR|NEAR|O/S|OS|AT|IN FRONT OF)\s+')
GLUE = re.compile(r'(?<=[A-Z0-9])(?=BETWEEN\b)')
def parse_block(raw, b, zipc):
    s = raw.upper().strip()
    s = re.sub(r'\b(ST|AVE|AV|PL|RD|BLVD|STREET|AVENUE|PLACE|ROAD|WAY|DR|SQ|SQUARE|PKWY|EXPY|W|E|N|S)B(?=\s*BETWEEN)', r'\1', s)   # 'AVEBETWEEN'/'PL.B BETWEEN'
    s = s.replace('.B BETWEEN', ' BETWEEN').replace('.B ', ' ')
    s = re.sub(r'(?<=[A-Z0-9])BETWEEN\b', ' BETWEEN', s)
    s = re.sub(r'\b(ST|AVE|AV|PL|RD|BLVD|DR|STREET|AVENUE)AND\b', r'\1 AND', s)
    s = re.sub(r'\bAND(?=[A-Z]{3})', 'AND ', s)
    s = re.sub(r'\bB/W\b|\bBTWN\b|\bBTW\b', 'BETWEEN', s)
    for _ in range(2): s = PREFIX.sub('', s)
    s = re.sub(r'\b(CORNER OF|CORNER OFF|NEAR)\b', 'AND', s)
    s = re.sub(r'\s*-\s*', ' AND ', s) if ' AND ' not in s and 'BETWEEN' not in s else s
    parts = re.split(r'\bBETWEEN\b', s, maxsplit=1)
    main = parts[0]; cross = []
    if len(parts) == 2:
        cross = [x for x in re.split(r'\bAND\b', parts[1]) if x.strip()]
    else:
        pp = re.split(r'\bAND\b', main)
        main = pp[0]; cross = [x for x in pp[1:] if x.strip()]
        if not cross:      # 'TOMPKINS AVE GREENE AVE': two streets run together
            m2 = re.match(r'^(.+?\b(?:ST|STREET|AVE|AVENUE|AV|PL|PLACE|BLVD|RD|ROAD|DR|DRIVE|PKWY|WAY|BROADWAY))\s+(\S.*)$', main)
            if m2: main, cross = m2.group(1), [m2.group(2)]
    main = norm(re.sub(r'\bB$', '', main.strip()))
    return main, [norm(x) for x in cross]

def geocode_text(raw, b, zipc):
    main, cross = parse_block(raw, b, zipc)
    m = resolve_name(b, main)
    if not m and b == '1' and re.fullmatch(r'\d+ ST', main):
        opts = [x for x in ('E ' + main, 'W ' + main) if (b, x) in by_name]
        okz = [x for x in opts if any(zipc in sg['zip'] for sg in by_name[(b, x)])] if zipc else []
        for x in (okz or opts):
            for c in cross[:1]:
                cn = resolve_name(b, c, cross_candidates(b, x)) if c else None
                if cn: m = x; break
            if m: break
        if not m and len(okz) == 1: m = okz[0]
    if not m: return None, 'unmatched street'
    ref = centroid(b, m, zipc)
    pts = []
    cands = cross_candidates(b, m)
    for c in cross[:2]:
        cn = resolve_name(b, c, cands) if c else None
        if cn:
            p = pick(crossings(b, m, cn), ref)
            if p: pts.append(p)
    if len(pts) == 2 and math.hypot(pts[0][0]-pts[1][0], pts[0][1]-pts[1][1]) < 0.006:
        return ((pts[0][0]+pts[1][0])/2, (pts[0][1]+pts[1][1])/2), 'block midpoint'
    if pts: return pts[0], 'one cross street'
    return spread(b, m, zipc), 'street spread (zip)'

def place_row(row, cache):
    """-> (list of (lat, lon, weight) | None, how). Same placement the heat map has always used; cache keyed by the address."""
    b = BORO.get(row['violation_location_borough'].strip().upper())
    h = row['violation_location_house'].strip(); st = row['violation_location_street_name'].strip(); z = row['violation_location_zip_code'].strip()[:5]
    if not b or not st: return None, 'no borough/street'
    if re.fullmatch(r'X+|N/?A|NONE', h.upper()): h = ''
    key = (b, h, st, z)
    if key not in cache:
        res = None; how = ''
        if h and hn_val(h) is not None:
            res = interp(b, norm(st), h, z); how = 'address'
        elif h and re.search(r'\d', h) and hn_val(re.sub(r'^\D+', '', h)) is not None:
            res = interp(b, norm(st), re.sub(r'^\D+', '', h), z); how = 'address'
        if res is None and not h:
            res, how = geocode_text(st, b, z)
        elif res is None:
            how = 'address failed'
        if res is not None and not isinstance(res, list): res = [(res[0], res[1], 1.0)]
        if res: res = [p for p in res if 40.4 < p[0] < 41.0 and -74.3 < p[1] < -73.6] or None
        if res is None and how not in ('address failed', 'unmatched street'): how = 'outside NYC'
        cache[key] = (res, how)
    return cache[key]

if __name__ == '__main__':
    cache = {}; stats = collections.Counter(); agg = collections.Counter(); seen = set(); total = 0
    r = csv.DictReader(open('tools/cache/heat_tickets.csv', newline=''))
    for row in r:
        t = row['ticket_number']
        if t in seen: continue
        seen.add(t); total += 1
        res, how = place_row(row, cache)
        stats[how if res else 'FAILED: ' + how] += 1
        if res:
            for la, lo, w in res: agg[(round(la, 5), round(lo, 5))] += w
    print('tickets', total); 
    for k, v in stats.most_common(): print(f'  {v:7d}  {k}')
    placed = sum(agg.values()); print('placed', round(placed), f'({placed/total:.1%}) in', len(agg), 'distinct points')
    json.dump([[la, lo, round(n, 3)] for (la, lo), n in agg.items()], open('tools/cache/heat_points.json', 'w'))

    if '--fails' in sys.argv:
        fc = collections.Counter(); fa = collections.Counter(); fx = collections.Counter()
        for (b, h, st, z), (res, how) in cache.items():
            if res: continue
            if how == 'unmatched street':
                m, c = parse_block(st, b, z); fc[(m, tuple(c))[0]] += 1
                if len(fx) < 400: fx[(st, m)] += 1
            else: fa[(h, st)] += 1
        print('UNMATCHED main streets:', fc.most_common(40)); print('ADDRESS FAIL:', list(fa.items())[:25])
        print(list(fx.items())[:30])
