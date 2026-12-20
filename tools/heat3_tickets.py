"""Step 1 of the time-aware heat map: every DEP idling ticket + AE9x citizen-complaint idling ticket from FROM_DATE on, placed on a street
(the same geocoder the old heat map used), with its day and time of day.  Writes tools/cache/heat3_tickets.npz.
Run from the repo root:  python3 tools/heat2_tickets.py   (inputs: tools/cache/oath_dep_idling_2022-01-01.csv, oath_ae9x_2022-01-01.csv, cscl.json)"""
import csv, sys, collections, datetime as dt
import numpy as np
sys.path.insert(0, 'tools')
import heat_geocode as G
FROM = '2022-06-01'
files = ['tools/cache/oath_dep_idling_2022-01-01.csv', 'tools/cache/oath_ae9x_2022-01-01.csv']
cache = {}; seen = set(); stats = collections.Counter()
lat, lon, w, day, tm, src, co = [], [], [], [], [], [], []
import re, zlib
epoch = dt.date(2022, 1, 1)
for fi, f in enumerate(files):
    for row in csv.DictReader(open(f, newline='')):
        t = row['ticket_number']
        if t in seen: continue
        seen.add(t)
        d = row['violation_date'][:10]
        if d < FROM: continue
        hhmm = row['violation_time'][:5]
        if len(hhmm) < 5 or not hhmm[:2].isdigit(): stats['no time'] += 1; continue
        res, how = G.place_row(row, cache)
        if not res: stats['not placed'] += 1; continue
        y, m, dd = int(d[:4]), int(d[5:7]), int(d[8:10])
        di = (dt.date(y, m, dd) - epoch).days
        hr = int(hhmm[:2]) + int(hhmm[3:5]) / 60
        nm = re.sub(r'[^A-Z0-9]', '', (row.get('respondent_last_name') or '').upper())[:6]
        cid = 0 if (len(nm) < 3 or nm in ('UNKNOW', 'NONE', 'NA')) else zlib.crc32(nm.encode()) % 2147483647 + 1
        for la, lo, wt in res:
            co.append(cid)
            lat.append(la); lon.append(lo); w.append(wt); day.append(di); tm.append(hr); src.append(fi)
        stats['placed'] += 1
np.savez_compressed('tools/cache/heat3_tickets.npz', lat=np.array(lat, 'f8'), lon=np.array(lon, 'f8'), w=np.array(w, 'f4'),
                    day=np.array(day, 'i4'), hr=np.array(tm, 'f4'), src=np.array(src, 'i1'), co=np.array(co, 'i4'))
print(dict(stats), 'rows', len(lat), 'weight', round(sum(w)))
