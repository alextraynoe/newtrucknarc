import json,glob,pickle,collections
from shapely.geometry import shape,Point
from common import *
places=[]; drop_cat={'Undeveloped','Operations','Lot','Parkway'}   # Parkway: 2 one-minute tickets vs ~25 three-minute on 1,522 flagged blocks
drop_names={'Park Avenue Malls'}              # 95 flagged blocks, 5 one-minute tickets vs ~210 three-minute
dj=dc=0
for f in glob.glob('sp_new2/parks_*.json'):
    for r in json.load(open(f)):
        if r.get('retired') not in (False,'false') or not r.get('signname') or not r.get('multipolygon'): continue
        if r.get('signname') in drop_names: dc+=1; continue
        if not (r.get('jurisdiction') or '').startswith('DPR'): dj+=1; continue
        if r.get('typecategory') in drop_cat: dc+=1; continue
        try: g=tr(shape(r['multipolygon']))
        except Exception: continue
        info=[]
        cat=r.get('typecategory') or ''; sub=r.get('subcategory') or ''
        info.append('Type: '+(cat+(' – '+sub if sub and sub!=cat else '')).strip(' –') if cat else 'NYC park')
        if r.get('location'): info.append('Location: '+r['location'])
        elif r.get('address'): info.append('Address: '+r['address'].title())
        try:
            if float(r.get('acres') or 0)>0: info.append('Size: %.1f acres'%float(r['acres']))
        except Exception: pass
        info.append('Run by: NYC Parks'+(' with the Dept. of Education' if 'DOE' in (r.get('jurisdiction') or '') else ''))
        places.append({'name':r['signname'],'kind':2,'proj':g,'pid':r.get('gispropnum'),'info':info})
print('parks kept',len(places),'dropped non-DPR',dj,'dropped non-park category',dc)
fac=json.load(open('sch/facdb.json'))
import re
def _nm(t):
    t=re.sub(r'[^A-Z0-9 ]',' ',t.upper()); t=re.sub(r'\b(THE|SCHOOL|SCHOOLS|NYC|NY|OF|AND|AT|INC|LLC)\b',' ',t); return re.sub(r'[^A-Z0-9]','',t)
_cited={_nm(n) for n,b,v in json.load(open('cited_names.json')) if len(_nm(n))>=7}
DROP_TYPES={'REGENTS APPROVED FOREIGN COLLEGES','PRE-SCHOOL EVALUATION PROVIDERS FOR SWD','NYCHA COMMUNITY CENTER - SCHOOL','NYCHA COMMUNITY CENTER - CHILD CARE - UPK 2014','SATELLITE SITE FOR STUDENTS WITH DISABILITIES'}
_dropped={d['uid'] for d in json.load(open('drop_uids.json'))}   # audit 12/14/2026: no sign of operating in NYSED 2025-26 / Blue Book / DOHMH / tickets
_before=len(fac); _kept=[]
for s in fac:
    if s['factype'] in DROP_TYPES or s['uid'] in _dropped: continue
    if s['facsubgrp']=='PRESCHOOLS FOR STUDENTS WITH DISABILITIES' and _nm(s['facname']) not in _cited: continue   # special-ed preschool with no ticket ever naming it
    _kept.append(s)
fac=_kept; print('school records',_before,'->',len(fac),'after audit')
lots=json.load(open('sch/lots.json'))
groups=collections.OrderedDict(); src=collections.Counter()
for s in fac:
    try: lat=float(s['latitude']); lon=float(s['longitude'])
    except Exception: continue
    bbl=str(int(float(s['bbl']))) if s.get('bbl') else None
    key=bbl if bbl in lots else 'pt:%s,%s'%(round(lat,5),round(lon,5))
    groups.setdefault(key,[]).append((s,lat,lon))
for key,items in groups.items():
    s0,lat,lon=items[0]; names=[]
    for s,_,_ in items:
        n=s['facname'].title()
        if n not in names: names.append(n)
    name=' / '.join(names[:3])+(f' (+{len(names)-3} more)' if len(names)>3 else '')
    if key in lots: g=tr(shape(lots[key])); src['tax lot']+=1
    else: g=Point(lon*KX,lat*KY).buffer(30); src['30 m circle']+=1
    addr=(s0.get('address') or '').title()+((', '+s0['boro'].title()) if s0.get('boro') else '')
    info=[]
    types=[]; ops=[]; cap=0
    for sx,_,_ in items:
        t=(sx.get('factype') or '').title().replace(' - ',' – ')
        if t and t not in types: types.append(t)
        o=sx.get('opname') or ''
        if o and o.title() not in ops and o.upper()!=(sx.get('facname') or '').upper(): ops.append(o.title())
        try: cap+=int(float(sx.get('capacity') or 0))
        except Exception: pass
    if types: info.append('Type: '+'; '.join(types[:3]))
    if sx.get('facsubgrp') and False: pass
    if ops: info.append('Operator: '+'; '.join(ops[:2]))
    if cap>0: info.append('Capacity: %d %s'%(cap,(s0.get('captype') or 'seats')))
    if s0.get('schooldist'): info.append('School district: '+str(s0['schooldist']))
    if len(names)>1: info.append('Also at this site: '+'; '.join(names[1:5]))
    if (s0.get('overagency') or ''): info.append('Overseen by: '+s0['overagency'])
    places.append({'name':name,'kind':1,'proj':g,'pt':[round(lat,5),round(lon,5)],'addr':addr.strip(', '),'info':info})
print('school sites',sum(1 for p in places if p['kind']==1),'from',len(fac),'records; outline source',dict(src))
pickle.dump(places,open('places_v2.pkl','wb'))
