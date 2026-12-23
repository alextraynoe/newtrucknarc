"""Drops 1-minute blocks that touch a school's building but are NOT in front of an entrance.
The builders (build_final.py / onemin4.py) flag every street within ~20-35 m of the building; DEP's rule is about the school ENTRANCE,
so a back/side street the building merely reaches is wrong. List them here (Alex tells us which); run after the builder:
    python3 -I tools/streets/entrance_filter.py        # patches data/map/onemin.bin and the iOS app's copy, idempotent
Each entry: the place's name (as in places.json) and a point ON the street block to remove (lat, lon; within ~25 m of that block's midpoint)."""
import json, struct, sys, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REMOVE = [
    # Manhattan Village Academy's entrance is 43 W 22nd St (through-lot to 23rd St, no door there) — Alex 12/21/2026
    ("Manhattan Village Academy", 40.74224, -73.99105),
]
BINS = [os.path.join(ROOT, "data/map/onemin.bin"), "/Users/alextraynor/Desktop/TruckNarcAI/TruckNarcAI/Data/onemin.bin"]
places = json.load(open(os.path.join(ROOT, "data/map/places.json")))
pid = {p["n"]: i for i, p in enumerate(places)}
def mid_dist_m(pts, lat, lon):
    best = 1e9
    for a, b in zip(pts, pts[1:]):                       # distance from the point to the polyline, metres
        ax, ay = (a[1] - lon) * 84300, (a[0] - lat) * 111000; bx, by = (b[1] - lon) * 84300, (b[0] - lat) * 111000
        dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
        t = 0 if L == 0 else max(0, min(1, -(ax * dx + ay * dy) / L))
        best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best
def _fix_meta(n):
    m = os.path.join(ROOT, "data/map/meta.json")
    t = open(m).read(); import re
    t = re.sub(r'("onemin"[^}]*?"(?:segments|n|count)"\s*:\s*)\d+', lambda g: g.group(1) + str(n), t); open(m, "w").write(t)
for path in BINS:
    if not os.path.exists(path): continue
    b = open(path, "rb").read(); n = struct.unpack("<I", b[4:8])[0]; o = 8; recs = []; dropped = 0
    for _ in range(n):
        s = o; kind, npt, no = struct.unpack("<BBB", b[o:o + 3]); o += 3
        ids = struct.unpack("<%dH" % no, b[o:o + 2 * no]); o += 2 * no
        pts = [struct.unpack("<ff", b[o + 8 * k:o + 8 * k + 8]) for k in range(npt)]; o += 8 * npt
        if any(ids and ids[0] == pid.get(nm) and mid_dist_m(pts, la, lo) < 25 for nm, la, lo in REMOVE): dropped += 1; continue
        recs.append(b[s:o])
    if dropped:
        open(path, "wb").write(b"ONM2" + struct.pack("<I", len(recs)) + b"".join(recs))
    if dropped: _fix_meta(len(recs))
    print(path, "dropped", dropped, "kept", len(recs))
