#!/usr/bin/env node
/* Fetches every unresolved summons' status straight from the NYC ticket portal (no CORS problem
   server-side) and writes one small JSON file the site's Really Good Refresh reads instantly.

   usage: node tools/portal_snapshot.js <forecast.json> <out.json> [concurrency=40]

   Summons list = every item in the nightly forecast (all unresolved filings). Output:
   { generated, count, ok, rows: { "0223137173": [status, balanceDue, hearingResult], ... } }
   A row the portal answers "No Record Available" is stored as null; a request that failed is left
   out entirely so the site treats it as "unknown", not "no record". */
const fs = require('fs');
const [,, fcPath, outPath, conc] = process.argv;
if(!fcPath || !outPath){ console.error('usage: portal_snapshot.js <forecast.json> <out.json> [concurrency]'); process.exit(2); }
const CONC = +conc || 40;
const fc = JSON.parse(fs.readFileSync(fcPath, 'utf8'));
const norm = s => { let v = String(s == null ? '' : s).replace(/[^0-9A-Za-z]/g, '').toUpperCase(); if(/^\d{9}$/.test(v)) v = '0' + v; return v; };
const set = new Set((fc.items || []).map(i => i.summons).filter(Boolean).map(s => String(s).padStart(10, '0')));

/* Self-pursue cases live on their own published tab; pull its Summons Number column too (env
   SHEET_CSV_URL, with {gid}, same variable the forecast job uses). Failure here must not sink the run. */
function csvRows(t){
  const rows = []; let row = [], f = '', q = false;
  for(let i = 0; i < t.length; i++){
    const c = t[i];
    if(q){ if(c === '"'){ if(t[i+1] === '"'){ f += '"'; i++; } else q = false; } else f += c; }
    else if(c === '"') q = true;
    else if(c === ','){ row.push(f); f = ''; }
    else if(c === '\n'){ row.push(f); rows.push(row); row = []; f = ''; }
    else if(c !== '\r') f += c;
  }
  if(f || row.length){ row.push(f); rows.push(row); }
  return rows;
}
async function sheetSummonses(gid){
  const tpl = process.env.SHEET_CSV_URL; if(!tpl) return [];
  try{
    const r = await fetch(tpl.replace('{gid}', gid));
    if(!r.ok) return [];
    const rows = csvRows(await r.text()); if(!rows.length) return [];
    const col = rows[0].findIndex(h => /^(summons|ticket)(\s*(number|#|no\.?))?$/i.test(h.trim()));
    if(col < 0) return [];
    return rows.slice(1).map(x => norm(x[col])).filter(Boolean);
  }catch(e){ return []; }
}
// Self-Pursue tab + the three master tabs (ATNYC / AT / MBT): so a filing that got its summons AFTER the last nightly
// forecast is still checked. Failures here never sink the run (the forecast list is the floor).
const SHEET_GIDS = (process.env.SNAPSHOT_GIDS || '1766977092,161715193,1809279047,1576428771').split(',');
async function selfPursueSummonses(){ const all = []; for(const g of SHEET_GIDS) all.push(...await sheetSummonses(g.trim())); return all; }
let list = [...set];

function parse(html){
  if(/No Record Available/i.test(html)) return null;
  const st = html.match(/Status of Summons\/Notice:[\s\S]{0,40}?<td>\s*([A-Z][A-Z \/]*)/i);
  if(!st) return undefined; // page without the details section — treat as a failed read
  const bal = html.match(/Balance Due:[\s\S]{0,60}?<td>\s*([\d,.]+)/i);
  const res = html.match(/Hearing Result:[\s\S]{0,40}?<td[^>]*>\s*([^<]*)<\/td>/i);
  return [st[1].trim(), bal ? parseFloat(bal[1].replace(/,/g, '')) : null, res ? res[1].trim() : null];
}
async function one(s){
  const url = `https://a820-ecbticketfinder.nyc.gov/getViolationbyID.action?searchViolationObject.violationNo=${s}&searchViolationObject.searchType=violationNumber&submit=Search`;
  for(let a = 0; a < 3; a++){
    try{
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
      const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
      if(r.ok){ const p = parse(await r.text()); if(p !== undefined) return p; }
    }catch(e){}
    await new Promise(r => setTimeout(r, 500 * (a + 1)));
  }
  return undefined;
}
(async () => {
  const sp = await selfPursueSummonses();
  for(const s of sp) set.add(s);
  list = [...set];
  console.log(`${list.length} summonses (forecast items + ${sp.length} read off the sheet tabs, de-duplicated)`);
  const rows = {}; let i = 0, ok = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: CONC }, async () => {
    while(i < list.length){
      const s = list[i++]; const p = await one(s);
      if(p !== undefined){ rows[s] = p; ok++; }
    }
  }));
  // refuse to publish a mostly-failed run
  if(ok < list.length * 0.9){ console.error(`only ${ok}/${list.length} answered — not writing`); process.exit(1); }
  fs.writeFileSync(outPath, JSON.stringify({ generated: new Date().toISOString(), count: list.length, ok, rows }));
  console.log(`${ok}/${list.length} summonses in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
})();
