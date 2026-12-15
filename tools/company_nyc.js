#!/usr/bin/env node
/* Aggregates the bulk OATH download (tools/download_oath.js) into the NYC side of the company table, in ONE pass, with no API calls:
     data/company_nyc.json            what the Company Tiers tab loads (same rows the tab used to fetch live: 6 Socrata requests, ~1 in 5 failed)
     tools/cache/oath_by_respondent.json   every respondent (any size) — lets lookup_companies.js refresh a company's idling record offline
   Cohort = DEP idling tickets with violation years 2022-24 (CT_YEARS in index.html); the definitions of paid / dismissed / defaulted /
   2nd / 3rd match CT_SELECT exactly, so the numbers are interchangeable with the live query.
   Row format: [name, n, pen, paid, dism, dflt, third, second]  (pen = penalty_imposed summed over PAID IN FULL tickets; names are NYC's 30-char raw spelling)
   Usage: node tools/company_nyc.js [path-to-bulk.csv] */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = process.argv[2] || path.join(__dirname, 'cache', 'oath_dep_idling_2022-01-01.csv');
const YEARS = ['2022', '2023', '2024'];
/* streaming CSV: quoted fields, "" escapes, embedded newlines */
function eachRow(file, cb){
  const fd = fs.openSync(file, 'r'), buf = Buffer.alloc(1 << 22); let rem = '', field = '', row = [], inQ = false, pendingQuote = false;
  const dec = new (require('string_decoder').StringDecoder)('utf8');
  for(;;){
    const n = fs.readSync(fd, buf, 0, buf.length, null); const s = dec.write(buf.slice(0, n)); if(!n) break;
    for(let i = 0; i < s.length; i++){
      const c = s[i];
      if(pendingQuote){ pendingQuote = false; if(c === '"'){ field += '"'; continue; } inQ = false; }
      if(inQ){ if(c === '"') pendingQuote = true; else field += c; continue; }
      if(c === '"') inQ = true;
      else if(c === ','){ row.push(field); field = ''; }
      else if(c === '\n'){ row.push(field.replace(/\r$/, '')); field = ''; cb(row); row = []; }
      else field += c;
    }
  }
  if(field || row.length){ row.push(field); cb(row); }
  fs.closeSync(fd);
}
let H = null, ix = {}, seen = new Set(), dup = 0;
const by = new Map(), total = { n: 0, pen: 0 };
eachRow(SRC, r => {
  if(!H){ H = r; H.forEach((h, i) => ix[h] = i); for(const k of ['ticket_number', 'respondent_last_name', 'violation_date', 'hearing_status', 'hearing_result', 'penalty_imposed', 'charge_1_code_description']) if(ix[k] == null) throw new Error('missing column ' + k); return; }
  const y = (r[ix.violation_date] || '').slice(0, 4); if(!YEARS.includes(y)) return;
  const t = r[ix.ticket_number]; if(seen.has(t)){ dup++; return; } seen.add(t);   // Socrata paging can repeat boundary rows
  const desc = (r[ix.charge_1_code_description] || '').toUpperCase(); if(!desc.includes('IDLING')) return;
  const name = (r[ix.respondent_last_name] || '').trim();
  const paid = r[ix.hearing_status] === 'PAID IN FULL', pen = paid ? (parseFloat(r[ix.penalty_imposed]) || 0) : 0;
  total.n++; total.pen += pen;
  if(!name) return;
  let o = by.get(name); if(!o) by.set(name, o = [name, 0, 0, 0, 0, 0, 0, 0]);
  o[1]++; o[2] += pen; if(paid) o[3]++;
  if(r[ix.hearing_result] === 'DISMISSED') o[4]++;
  if(r[ix.hearing_status] === 'DEFAULTED') o[5]++;
  if(desc.includes('3RD')) o[6]++;
  if(desc.includes('2ND')) o[7]++;
});
const all = [...by.values()].sort((a, b) => b[1] - a[1]);
const meta = (() => { try{ return JSON.parse(fs.readFileSync(SRC.replace(/\.csv$/, '.meta.json'), 'utf8')); }catch(e){ return {}; } })();
const out = { fetchedAt: meta.downloaded ? Date.parse(meta.downloaded) : fs.statSync(SRC).mtimeMs, years: YEARS.map(Number), total, rows: all.filter(r => r[1] >= 20) };
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data', 'company_nyc.json'), JSON.stringify(out));
fs.writeFileSync(path.join(__dirname, 'cache', 'oath_by_respondent.json'), JSON.stringify(all));
console.log(`${total.n.toLocaleString()} idling tickets 2022-24 (${dup} repeated rows ignored), ${all.length.toLocaleString()} respondents, ${out.rows.length.toLocaleString()} with 20+ tickets → data/company_nyc.json (${(fs.statSync(path.join(ROOT, 'data', 'company_nyc.json')).size / 1024).toFixed(0)} KB)`);
