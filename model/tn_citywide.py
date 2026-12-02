"""Load the full citywide DEP idling extract (all filers) and derive tables used by the model."""
import pandas as pd, numpy as np, io, os
from tn_data import RAW, nname, nplate
E = pd.Timestamp('2019-01-01')
def load_full(path=None):
    path = path or os.path.join(RAW, 'citywide_full.tsv')
    s = open(path).read(); sec = {}; cur = None
    for part in s.split('\n#'):
        head, _, body = part.lstrip('#').partition('\n'); sec[head.split()[0]] = (head, body)
    names = sec['NAMES'][1].split('\n'); res = sec['RES'][1].split('\n'); st = sec['ST'][1].split('\n')
    cols = sec['ROWS'][0].split()[1:]
    df = pd.read_csv(io.StringIO(sec['ROWS'][1]), sep='\t', header=None, names=cols, dtype={'ticket': str, 'plate': str, 'zip': str, 'pstate': str, 'boro': str}, keep_default_na=False, na_values=[''])
    df['name'] = df.name.map(lambda i: names[i]); df['res'] = df.res.map(lambda i: res[i] if i >= 0 else '')
    df['st'] = df.st.map(lambda i: st[i] if i >= 0 else '')
    for c in ['vday', 'hday', 'dday']:
        v = pd.to_numeric(df[c], errors='coerce'); v = v.where(v.between(-3000, 5000))
        df[c.replace('day', 'date')] = E + pd.to_timedelta(v, unit='D')
    df['citizen'] = df.citizen.astype(bool); df['nn'] = df.name.map(nname); df['np'] = df.plate.fillna('').map(nplate)
    df['plate'] = df.plate.fillna('')
    return df
