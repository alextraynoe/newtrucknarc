import json,subprocess,time,collections
from concurrent.futures import ThreadPoolExecutor
def get(url,params=None,tries=6):
    for a in range(tries):
        cmd=['curl','-s','-m','120','-G',url]
        for k,v in (params or {}).items(): cmd+=['--data-urlencode',f'{k}={v}']
        out=subprocess.run(cmd,capture_output=True,text=True).stdout
        try: return json.loads(out)
        except Exception: time.sleep(3+a*3)
    return None
groups=["PUBLIC K-12 SCHOOLS","CHARTER K-12 SCHOOLS","NON-PUBLIC K-12 SCHOOLS","DOE UNIVERSAL PRE-KINDERGARTEN","PUBLIC AND PRIVATE SPECIAL EDUCATION SCHOOLS","PRESCHOOLS FOR STUDENTS WITH DISABILITIES"]
where=" OR ".join(f"facsubgrp='{g}'" for g in groups)
S=get('https://data.cityofnewyork.us/resource/ji82-xba5.json',{'$where':where,'$select':'uid,facname,address,boro,bin,bbl,latitude,longitude,datasource,factype,facsubgrp,optype,opname,overagency','$limit':'8000'})
print('schools',len(S)); json.dump(S,open('sch/facdb.json','w'))
bbls=sorted({str(int(float(s['bbl']))) for s in S if s.get('bbl') and float(s['bbl'])>1000000000 and not str(int(float(s['bbl']))).endswith('0000000')})
def lot(chunk):
    j=get('https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/arcgis/rest/services/MAPPLUTO/FeatureServer/0/query',{'where':'BBL IN ('+','.join(chunk)+')','outFields':'BBL','outSR':'4326','f':'geojson','geometryPrecision':'6'})
    return j.get('features',[]) if j else None
chunks=[bbls[i:i+80] for i in range(0,len(bbls),80)]
with ThreadPoolExecutor(4) as ex: res=list(ex.map(lot,chunks))
lots={}; bad=0
for r in res:
    if r is None: bad+=1; continue
    for f in r: lots[str(int(f['properties']['BBL']))]=f['geometry']
print('distinct bbl',len(bbls),'lots found',len(lots),'failed chunks',bad)
json.dump(lots,open('sch/lots.json','w'))
