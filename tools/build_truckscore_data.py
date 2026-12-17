#!/usr/bin/env python3
"""Builds data/truckscore/ for the site from the iOS app's own files, so both grade trucks identically:
quality.json (company paid records + approved name aliases) and history.json (the locked TruckScores/Quality).
Usage: python3 tools/build_truckscore_data.py [path to TruckNarcAI/TruckNarcAI]"""
import json, os, re, sqlite3, sys
app = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/Desktop/TruckNarcAI/TruckNarcAI')
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'truckscore')
os.makedirs(out, exist_ok=True)
db = sqlite3.connect(os.path.join(app, 'Data', 'company_stats.sqlite'))
meta = dict(db.execute('select k, v from meta'))
companies = {k: [n, p] for k, n, p in db.execute('select name_normalized, n, paid from company_stats')}
def groups_in(path, start):
    src = open(path).read()
    src = src[src.index(start):]
    res = []
    for line in src.splitlines():
        s = line.strip().rstrip(',')
        if s.startswith('["') and s.endswith('"]'):
            res.append(json.loads(s))
        elif s == ']' and res:
            break
    return res
aliases = groups_in(os.path.join(app, 'Models', 'PriorOffense.swift'), 'enum CompanyAliases {') + \
          groups_in(os.path.join(app, 'Models', 'CompanyAliasesGenerated.swift'), 'enum CompanyAliasesGenerated')
q = {'paidShare': meta['paid_share'], 'avgPenalty': {t: meta[f'avg_pen_{t}'] for t in '123'}, 'aliases': aliases, 'companies': companies}
json.dump(q, open(os.path.join(out, 'quality.json'), 'w'), separators=(',', ':'))
h = {'lockedThrough': re.search(r'lockedThrough = "([\d-]+)"', open(os.path.join(app, 'Models', 'TruckScore.swift')).read())[1],
     'score': json.load(open(os.path.join(app, 'Data', 'truckscore_history.json'))),
     'quality': json.load(open(os.path.join(app, 'Data', 'truckscore_quality_history.json')))}
# the Day Score each locked day was graded against isn't stored in the app; it lives only in this file, so carry it over
prev = os.path.join(out, 'history.json')
h['dayScore'] = json.load(open(prev)).get('dayScore', {}) if os.path.exists(prev) else {}
json.dump(h, open(prev, 'w'), separators=(',', ':'))
print(len(companies), 'companies,', len(aliases), 'alias groups,', len(h['score']), 'locked days')
