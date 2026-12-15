/* NYC street centerline (CSCL, inkn-q76z): every street segment with geometry + address ranges, for offline geocoding of tickets.
   Usage: node tools/heat_cscl.js   Output: tools/cache/cscl.json */
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'cache', 'cscl.json'), PAGE = 20000;
const sel = 'the_geom,physicalid,l_low_hn,l_high_hn,r_low_hn,r_high_hn,l_zip,r_zip,boroughcode,full_street_name,stname_label';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function page(off){
  const u = `https://data.cityofnewyork.us/resource/inkn-q76z.json?$select=${sel}&$limit=${PAGE}&$offset=${off}&$order=physicalid`;
  for(let a = 0; a < 6; a++){
    try{ const r = await fetch(u, { signal: AbortSignal.timeout(180000) }); if(r.ok) return await r.json(); console.log('  HTTP', r.status); }
    catch(e){ console.log('  ', e.message); }
    await sleep(3000 * (a + 1));
  }
  throw new Error('page ' + off);
}
(async () => {
  const all = [];
  for(let off = 0; ; off += PAGE){
    const rows = await page(off); all.push(...rows); console.log(all.length);
    if(rows.length < PAGE) break; await sleep(300);
  }
  const seen = new Set(), out = [];
  for(const r of all){ if(seen.has(r.physicalid)) continue; seen.add(r.physicalid); out.push(r); }
  fs.writeFileSync(OUT, JSON.stringify(out)); console.log('segments', out.length, (fs.statSync(OUT).size / 1e6).toFixed(0) + ' MB');
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
