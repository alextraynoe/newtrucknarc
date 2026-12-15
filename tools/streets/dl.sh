#!/bin/bash
cd /private/tmp/claude-501/s/220790437983/scratchpad/lion/pages
for off in $(seq 0 5000 122000); do
  f=p_$off.json
  [ -s $f ] && python3 -I -c "import json,sys;json.load(open('$f'))" 2>/dev/null && continue
  for try in 1 2 3 4 5 6; do
    curl -s -m 120 -G 'https://data.cityofnewyork.us/resource/inkn-q76z.json' --data-urlencode '$select=the_geom,l_low_hn,l_high_hn,r_low_hn,r_high_hn,full_street_name,boroughcode,rw_type,physicalid' --data-urlencode '$order=objectid' --data-urlencode '$limit=5000' --data-urlencode "\$offset=$off" -o $f.tmp
    if python3 -I -c "import json;d=json.load(open('$f.tmp'));assert isinstance(d,list)" 2>/dev/null; then mv $f.tmp $f; break; fi
    sleep 3
  done
  echo "$off $(wc -c < $f 2>/dev/null)"
done
echo DONE
