/* Heat-map source: every DEP idling ticket + AE9x citizen-complaint idling ticket since 2020-01-01, location columns only (light).
   Usage: node tools/heat_download.js [startDate=2020-01-01]   Output: tools/cache/heat_tickets.csv  (resumable by restart, polite, retries on Socrata 503s) */
const fs = require('fs'), path = require('path');
const START = process.argv[2] || '2020-01-01', PAGE = 50000;
const OUT = path.join(__dirname, 'cache', 'heat_tickets.csv');
const cols = 'ticket_number,violation_date,violation_location_borough,violation_location_block_no,violation_location_lot_no,violation_location_house,violation_location_street_name,violation_location_zip_code,issuing_agency';
const where = `violation_date >= '${START}' AND ((issuing_agency like 'DEP%' AND charge_1_code_description like '%IDLING%') OR charge_1_code like 'AE9%')`;
const base = 'https://data.cityofnewyork.us/resource/jz4z-kudi.csv';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function page(offset){
  const u = `${base}?$select=${cols}&$limit=${PAGE}&$offset=${offset}&$order=ticket_number&$where=${encodeURIComponent(where)}`;
  for(let a = 0; a < 6; a++){
    try{ const res = await fetch(u, { signal: AbortSignal.timeout(180000) }); if(res.ok) return await res.text(); console.log('  HTTP', res.status, 'retry', a + 1); }
    catch(e){ console.log('  ', e.message, 'retry', a + 1); }
    await sleep(3000 * (a + 1));
  }
  throw new Error('page ' + offset + ' failed');
}
(async () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const cnt = await (await fetch(`https://data.cityofnewyork.us/resource/jz4z-kudi.json?$select=count(*)&$where=${encodeURIComponent(where)}`)).json();
  const total = +cnt[0].count; console.log('rows to download:', total);
  let header = null; const fd = fs.openSync(OUT, 'w');
  for(let off = 0; off < total; off += PAGE){
    const t = await page(off); const nl = t.indexOf('\n');
    if(!header){ header = t.slice(0, nl); fs.writeSync(fd, t); } else fs.writeSync(fd, t.slice(nl + 1));
    console.log(`  ${Math.min(off + PAGE, total)}/${total}`); await sleep(400);
  }
  fs.closeSync(fd);
  fs.writeFileSync(OUT.replace(/\.csv$/, '.meta.json'), JSON.stringify({ downloaded: new Date().toISOString(), start: START, filter: where, expectedRows: total }, null, 1));
  console.log('done →', OUT, (fs.statSync(OUT).size / 1e6).toFixed(0) + ' MB');
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
