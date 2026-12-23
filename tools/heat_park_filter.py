#!/usr/bin/env python3 -I
"""Drop street blocks deep inside parks and cemeteries from heat3.bin (12/21/2026 audit).

Park drives and cemetery roads aren't curbs a truck idles at, and their heat spilled over lawns and lakes (Prospect Park's West Drive,
Green-Wood). A block is dropped when its midpoint is INSIDE a park / cemetery footprint and at least EDGE_M metres from its boundary,
so the streets that run along a park's edge (Prospect Park West, Central Park West...) stay.

Footprints (not committed; tools/cache is git-ignored):
  tools/cache/parks/parks.json  NYC Parks Properties (enfh-gkve), acres >= 5, park-like categories only (parkways are roads: kept)
  tools/cache/parks/cem.json    OpenStreetMap landuse=cemetery (Overpass, bbox of NYC)
Idempotent: rewrites data/map/heat3.bin and the iOS copy in place, and the block count in heat3_meta.json.

  python3 -I tools/heat_park_filter.py [--dry]
"""
import json, math, os, struct, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = [os.path.join(ROOT, 'data/map/heat3.bin'), '/Users/alextraynor/Desktop/TruckNarcAI/TruckNarcAI/Data/heat3.bin']
META = os.path.join(ROOT, 'data/map/heat3_meta.json')
EDGE_M = 25.0
PARK_TYPES = {'Flagship Park', 'Community Park', 'Neighborhood Park', 'Nature Area', 'Recreational Field/Courts',
              'Historic House Park', 'Playground', 'Undeveloped'}
M_LAT, M_LON = 111_000.0, 111_000.0 * math.cos(math.radians(40.7))


def rings_of_parks():
    out = []
    for p in json.load(open(os.path.join(ROOT, 'tools/cache/parks/parks.json'))):
        if p.get('typecategory') not in PARK_TYPES or not p.get('multipolygon'):
            continue
        for poly in p['multipolygon']['coordinates']:
            out.append((p.get('signname', '?'), [np.array([(lat, lon) for lon, lat in ring]) for ring in poly]))
    return out


def join_ways(ways):
    """Chain open way geometries (lists of (lat,lon)) into closed rings."""
    rings, ways = [], [w[:] for w in ways if len(w) > 1]
    while ways:
        cur = ways.pop()
        grew = True
        while grew and cur[0] != cur[-1]:
            grew = False
            for k, w in enumerate(ways):
                if w[0] == cur[-1]: cur += w[1:]
                elif w[-1] == cur[-1]: cur += w[::-1][1:]
                elif w[-1] == cur[0]: cur = w[:-1] + cur
                elif w[0] == cur[0]: cur = w[::-1][:-1] + cur
                else: continue
                ways.pop(k); grew = True; break
        if cur[0] == cur[-1] and len(cur) > 3: rings.append(cur)
    return rings


def rings_of_cemeteries():
    out = []
    for e in json.load(open(os.path.join(ROOT, 'tools/cache/parks/cem.json')))['elements']:
        name = (e.get('tags') or {}).get('name', 'cemetery')
        if e['type'] == 'way' and e.get('geometry'):
            g = [(p['lat'], p['lon']) for p in e['geometry']]
            if g[0] == g[-1] and len(g) > 3: out.append((name, [np.array(g)]))
        elif e['type'] == 'relation':
            outer = [[(p['lat'], p['lon']) for p in m['geometry']] for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
            inner = [[(p['lat'], p['lon']) for p in m['geometry']] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
            for r in join_ways(outer): out.append((name, [np.array(r)] + [np.array(i) for i in join_ways(inner)]))
    return out


def inside(pts, ring):
    """Even-odd ray cast of (lat,lon) points against one ring."""
    y, x = pts[:, 0], pts[:, 1]
    res = np.zeros(len(pts), bool)
    ry, rx = ring[:, 0], ring[:, 1]
    for k in range(len(ring) - 1):
        y1, x1, y2, x2 = ry[k], rx[k], ry[k + 1], rx[k + 1]
        if y1 == y2: continue
        cond = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
        res ^= cond
    return res


def edge_dist_m(pts, ring):
    py, px = pts[:, 0] * M_LAT, pts[:, 1] * M_LON
    best = np.full(len(pts), np.inf)
    for k in range(len(ring) - 1):
        ay, ax, by, bx = ring[k, 0] * M_LAT, ring[k, 1] * M_LON, ring[k + 1, 0] * M_LAT, ring[k + 1, 1] * M_LON
        dy, dx = by - ay, bx - ax
        L2 = dx * dx + dy * dy
        t = np.clip(((py - ay) * dy + (px - ax) * dx) / L2, 0, 1) if L2 > 0 else 0
        best = np.minimum(best, np.hypot(py - (ay + t * dy), px - (ax + t * dx)))
    return best


def load(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[4:8])[0]; nh = b[12]
    stride = 2 * nh + 2
    cols = [np.frombuffer(b, '<i4', n, 16 + 4 * n * k) for k in range(4)]
    o2 = 16 + 16 * n
    return b[:16], n, cols, np.frombuffer(b, 'u1', n, o2), np.frombuffer(b, 'u1', n, o2 + n), \
        np.frombuffer(b, 'u1', n * stride, o2 + 2 * n).reshape(n, stride)


def main():
    dry = '--dry' in sys.argv
    head, n, cols, dwd, dwe, vals = load(FILES[0])
    mid = np.stack([(cols[0] + cols[2]) / 2e5, (cols[1] + cols[3]) / 2e5], axis=1)
    drop = np.zeros(n, bool)
    report = {}
    for name, rings in rings_of_parks() + rings_of_cemeteries():
        outer = rings[0]
        lo, hi = outer.min(0), outer.max(0)
        cand = np.where((mid[:, 0] >= lo[0]) & (mid[:, 0] <= hi[0]) & (mid[:, 1] >= lo[1]) & (mid[:, 1] <= hi[1]) & ~drop)[0]
        if not len(cand): continue
        ins = inside(mid[cand], outer)
        for hole in rings[1:]: ins &= ~inside(mid[cand], hole)
        c2 = cand[ins]
        if not len(c2): continue
        d = np.min([edge_dist_m(mid[c2], r) for r in rings], axis=0)
        sel = c2[d >= EDGE_M]
        if len(sel):
            drop[sel] = True; report[name] = report.get(name, 0) + len(sel)
    print(f'{n} blocks; dropping {drop.sum()} inside parks/cemeteries (>= {EDGE_M:.0f} m from the edge)')
    for k, v in sorted(report.items(), key=lambda kv: -kv[1])[:15]: print(f'  {v:4d}  {k}')
    if dry or not drop.any(): return
    keep = ~drop
    for path in FILES:
        h, n0, cs, a, b2, v = load(path)
        assert n0 == n, f'{path} has {n0} blocks, expected {n}: run on the original first'
        out = bytearray(h)
        out[4:8] = struct.pack('<I', int(keep.sum()))
        for c in cs: out += c[keep].astype('<i4').tobytes()
        out += a[keep].tobytes() + b2[keep].tobytes() + v[keep].tobytes()
        open(path, 'wb').write(bytes(out))
    m = json.load(open(META)); m['blocks'] = int(keep.sum()); json.dump(m, open(META, 'w'), indent=1)
    print('wrote', ', '.join(FILES), '->', int(keep.sum()), 'blocks')


if __name__ == '__main__':
    main()
