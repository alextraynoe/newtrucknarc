"""Check the new export, then write data/forecast.json plus a small daily snapshot. Refuses to publish a broken run.
python tn_publish.py ../out/forecast.json ../data"""
import sys, os, json, glob
def main(src, data):
    d = json.load(open(src)); S = d['summary']
    stage = {r['stage'][:2].strip(): r['expected'] for r in d['by_stage']}
    assert len(d['items']) > 1000, 'too few items'
    assert S['expected_total'] > 0 and S['p10'] <= S['p50'] <= S['p90'], 'bad summary'
    assert stage.get('3a', 0) > 0, 'unpaid defaults valued at zero (date handling broke)'
    prev = os.path.join(data, 'forecast.json')
    if os.path.exists(prev):
        old = json.load(open(prev))['summary']['expected_total']
        assert 0.7 * old < S['expected_total'] < 1.4 * old, f"total moved too far: {old} -> {S['expected_total']} (check the inputs; delete data/forecast.json to accept)"
    hist = os.path.join(data, 'history'); os.makedirs(hist, exist_ok=True)
    json.dump(d, open(prev, 'w'), separators=(',', ':'))
    json.dump({k: d[k] for k in ['as_of', 'summary', 'by_month', 'queue']}, open(os.path.join(hist, f"forecast_{d['as_of']}.json"), 'w'), separators=(',', ':'))
    json.dump(sorted(os.path.basename(f) for f in glob.glob(os.path.join(hist, 'forecast_*.json'))), open(os.path.join(hist, 'index.json'), 'w'))
    print('published', d['as_of'], round(S['expected_total']))
if __name__ == '__main__': main(*sys.argv[1:])
