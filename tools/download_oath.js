/* Downloads every DEP idling ticket in NYC's OATH dataset (jz4z-kudi) with violation date >= 2022-01-01, ALL columns, as one CSV.
   Resumable per page; polite (one request at a time, retries on Socrata's random 503s).
   Usage: node tools/download_oath.js [startDate=2022-01-01] [dep_idling|ae9x]   Output: tools/cache/oath_<tag>_<start>.csv (+ .meta.json) */
const fs = require('fs'), path = require('path');
const START = process.argv[2] || '2022-01-01', PAGE = 25000;
const TAG = process.argv[3] || 'dep_idling';   // 'ae9x' = the AE91-AE96 idling tickets issued under MISCELLANEOUS AGENCIES (where citizen-complaint tickets land from 2025)
const OUT = path.join(__dirname, 'cache', `oath_${TAG}_${START}.csv`), META = OUT.replace(/\.csv$/, '.meta.json');
const where = TAG === 'ae9x'
  ? `violation_date >= '${START}' AND charge_1_code like 'AE9%' AND NOT (issuing_agency like 'DEP%' AND charge_1_code_description like '%IDLING%')`
  : `violation_date >= '${START}' AND issuing_agency like 'DEP%' AND charge_1_code_description like '%IDLING%'`;
const base = 'https://data.cityofnewyork.us/resource/jz4z-kudi.csv';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function page(offset){
  const u = `${base}?$limit=${PAGE}&$offset=${offset}&$order=ticket_number&$where=${encodeURIComponent(where)}`;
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
  let rows = 0, header = null; const fd = fs.openSync(OUT, 'w');
  for(let off = 0; off < total; off += PAGE){
    const t = await page(off); const nl = t.indexOf('\n');
    if(!header){ header = t.slice(0, nl); fs.writeSync(fd, t); } else fs.writeSync(fd, t.slice(nl + 1));
    rows += Math.max(0, (t.match(/\n(?=")/g) || []).length);
    console.log(`  ${Math.min(off + PAGE, total)}/${total}`);
    await sleep(500);
  }
  fs.closeSync(fd);
  fs.writeFileSync(META, JSON.stringify({ downloaded: new Date().toISOString(), start: START, filter: where, expectedRows: total, source: base }, null, 1));
  console.log('done →', OUT, (fs.statSync(OUT).size / 1e6).toFixed(0) + ' MB');
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
