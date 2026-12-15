#!/usr/bin/env node
/* What is a day / a place worth? Explores how your realized money differs by borough, plate state, offense tier and company type,
   then tests candidate "day value" measures against your real outcomes.   node tools/place_value.js [months=12] */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), CACHE = path.join(__dirname, 'cache');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let src = html.match(/<script>([\s\S]*)<\/script>/)[1];
src = src.slice(0, src.indexOf('/* ============================== RENDER: HOME'));
const sb = { localStorage:{getItem:()=>null,setItem(){},removeItem(){}}, location:{protocol:'https:'}, document:{getElementById:()=>({textContent:'',className:'',insertAdjacentElement(){}})}, console, structuredClone:o=>JSON.parse(JSON.stringify(o)), fetch(){}, AbortController:class{constructor(){this.signal=null}abort(){}}, setTimeout, clearTimeout };
vm.createContext(sb); vm.runInContext(src, sb);
const scores = JSON.parse(fs.readFileSync(path.join(ROOT, 'company_scores.json'), 'utf8'));
const sheet = gid => sb.parseCSV(fs.readFileSync(path.join(CACHE, 'sheet_' + gid + '.csv'), 'utf8'));
const col = (rows, re) => Object.keys(rows[0] || {}).find(k => re.test(k));
const money = s => parseFloat(String(s || '').replace(/[$,]/g, '')) || 0;
const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const pct = x => (100 * x).toFixed(0) + '%', usd = x => '$' + x.toFixed(0);

const paidRows = sheet('1900607470'), reqRows = sheet('879915234');
const paidAmt = new Map(); { const sc = col(paidRows, /summons/i), ac = col(paidRows, /paid to me/i); for(const r of paidRows){ const s = (r[sc] || '').trim(); if(s) paidAmt.set(s, money(r[ac])); } }
const reqSet = new Set(); { const sc = col(reqRows, /summons/i); for(const r of reqRows){ const s = (r[sc] || '').trim(); if(s) reqSet.add(s); } }
const BORO = b => { b = String(b || '').toUpperCase(); return /MANH/.test(b) ? 'Manhattan' : /BRONX/.test(b) ? 'Bronx' : /BROOK/.test(b) ? 'Brooklyn' : /QUEEN/.test(b) ? 'Queens' : /STATEN/.test(b) ? 'Staten Island' : 'unknown'; };
const F = [];
for(const gid of ['161715193', '1809279047', '1576428771']){
  const rows = sheet(gid); const bc = col(rows, /^borough of occurrence/i), lc = col(rows, /^license state/i), cs = col(rows, /^company state/i);
  for(const r of rows){
    const d = sb.ctKey((r['Company Name'] || '').trim());
    const summ = (r['Summons Number'] || '').trim(), sub = sb.parseDate(r['Date Submitted'] || ''), from = sb.parseDate(r['From'] || ''), to = sb.parseDate(r['To'] || '');
    const date = from || sub; if(!date) continue;
    const dq = /disqualified/i.test(r['Status'] || ''), hs = String(r['hearing_status'] || '').toUpperCase(), hr = String(r['hearing_result'] || '').toUpperCase();
    const pen = money(r['penalty_imposed']) || money(r['total_violation_amount']) || 350, paid = money(r['paid_amount']), basis = paid > 0 ? Math.min(pen, paid) : pen;
    let y = 0, kind = 'open';
    if(dq) kind = 'dq'; else if(hr.includes('DISMISSED')) kind = 'dismissed';
    else if(summ && paidAmt.has(summ)){ y = paidAmt.get(summ); kind = 'paid'; }
    else if(summ && reqSet.has(summ)){ y = 0.25 * basis; kind = 'requested'; }
    else if(hs.includes('PAID IN FULL')){ y = 0.25 * basis; kind = 'pif'; }
    else if(summ) kind = 'ticketed';
    const tier = Math.max(sb.detectOffense(r['Description'] || '') || 1, ({ 1000:1, 1500:2, 2000:3, 440:2, 450:2, 600:3 })[money(r['penalty_imposed'])] || 1, ({ 440:2, 450:2, 600:3 })[money(r['total_violation_amount'])] || 1);
    const plate = (r[lc] || '').trim().toUpperCase(), comp = (r[cs] || '').trim().toUpperCase();
    const key = d ? sb.ctLoose(d) : '', sc = key ? scores.companies[key] : null;
    F.push({ date, from, to, y, kind, tier, boro: BORO(r[bc]), plate, plateOut: plate && plate !== 'NY' ? 1 : 0, compOut: comp && comp !== 'NY' ? 1 : 0, key, known: sc ? sc[7] || 0 : 0, evT: sc ? sc[5] : scores.noRecordEV, desc: r['Description'] || '', loc: r['Idling Location'] || '' });
  }
}
const now = new Date('2026-11-26'), ageM = f => (now - f.date) / (30.44 * 86400000);
const MAT = +process.argv[2] || 12;
const M = F.filter(f => ageM(f) >= MAT);
console.log(`filings ${F.length}; mature (>=${MAT}mo) ${M.length}; with borough ${M.filter(f => f.boro !== 'unknown').length}`);
const tab = (label, groups) => {
  console.log(`\nBy ${label} (mature filings):`);
  console.log('  group            filings  share   $/filing  any$   DQ+dism  2nd/3rd  plate out-of-NY  company out-of-NY');
  for(const [g, s] of groups){ if(s.length < 15) continue; console.log(`  ${String(g).padEnd(16)} ${String(s.length).padStart(6)}  ${pct(s.length / M.length).padStart(5)}  ${usd(mean(s.map(f => f.y))).padStart(7)}  ${pct(s.filter(f => f.y > 0).length / s.length).padStart(5)}  ${pct(s.filter(f => f.kind === 'dq' || f.kind === 'dismissed').length / s.length).padStart(6)}   ${pct(s.filter(f => f.tier > 1).length / s.length).padStart(5)}       ${pct(mean(s.map(f => f.plateOut))).padStart(5)}          ${pct(mean(s.map(f => f.compOut))).padStart(5)}`); }
};
const group = (arr, fn) => { const m = new Map(); arr.forEach(f => { const k = fn(f); (m.get(k) || m.set(k, []).get(k)).push(f); }); return [...m].sort((a, b) => b[1].length - a[1].length); };
tab('borough', group(M, f => f.boro));
tab('offense tier', group(M, f => 'tier ' + f.tier));
tab('plate state', group(M, f => f.plate === 'NY' ? 'NY' : f.plate === 'NJ' ? 'NJ' : f.plate === 'CT' ? 'CT' : f.plate === 'PA' ? 'PA' : f.plate ? 'other state' : 'blank'));
tab('company size (NYC idling tickets)', group(M, f => f.known >= 500 ? '500+ (big)' : f.known >= 50 ? '50-499' : f.known >= 5 ? '5-49' : '0-4 (small/none)'));
tab('borough x plate', group(M.filter(f => f.boro === 'Manhattan' || f.boro === 'Bronx'), f => f.boro + (f.plateOut ? ' out' : ' NY')));

/* ---- what does the 2026 mix (no outcomes yet) look like by borough? ---- */
const R = F.filter(f => ageM(f) < 8);
console.log(`\n=== RECENT filings (< 8 months old, mostly no outcomes yet): ${R.length} ===`);
console.log('  group                filings   2nd/3rd offense   plate out-of-NY   big co (500+ NYC tix)   small/unknown (<5)   avg company $/ticket');
for(const [g, ss] of group(R, f => f.boro + (f.plateOut ? ' · out-of-state plate' : ' · NY plate'))){ if(ss.length < 20) continue; console.log(`  ${g.padEnd(32)} ${String(ss.length).padStart(5)}      ${pct(ss.filter(f => f.tier > 1).length / ss.length).padStart(5)}            ${pct(mean(ss.map(f => f.plateOut))).padStart(5)}                ${pct(ss.filter(f => f.known >= 500).length / ss.length).padStart(5)}                 ${pct(ss.filter(f => f.known < 5).length / ss.length).padStart(5)}           ${usd(mean(ss.map(f => f.evT)))}`); }

/* ---- DAY level: which day-ingredients predict a day's realized money? ---- */
const dayKey = f => f.date.getFullYear() + '-' + String(f.date.getMonth() + 1).padStart(2, '0') + '-' + String(f.date.getDate()).padStart(2, '0');
const days = new Map(); M.forEach(f => (days.get(dayKey(f)) || days.set(dayKey(f), []).get(dayKey(f))).push(f));
function ranks(a){ const idx = a.map((v, i) => i).sort((i, j) => a[i] - a[j]), r = new Array(a.length); for(let k = 0; k < idx.length;){ let e = k; while(e + 1 < idx.length && a[idx[e + 1]] === a[idx[k]]) e++; for(let q = k; q <= e; q++) r[idx[q]] = (k + e) / 2; k = e + 1; } return r; }
function pearson(a, b){ const n = a.length, ma = mean(a), mb = mean(b); let x = 0, y = 0, z = 0; for(let i = 0; i < n; i++){ x += (a[i] - ma) * (b[i] - mb); y += (a[i] - ma) ** 2; z += (b[i] - mb) ** 2; } return x / Math.sqrt(y * z); }
const spearman = (a, b) => pearson(ranks(a), ranks(b));
const D = [...days.values()].filter(a => a.length >= 6).map(a => {
  const froms = a.filter(f => f.from).map(f => +f.from), tos = a.filter(f => f.to).map(f => +f.to);
  const hours = froms.length && tos.length ? Math.min(14, (Math.max(...tos) - Math.min(...froms)) / 3600000) : 0;
  return { n: a.length, hours, y: a.reduce((s, f) => s + f.y, 0), big: mean(a.map(f => f.known >= 500 ? 1 : 0)), small: mean(a.map(f => f.known < 5 ? 1 : 0)), plateOut: mean(a.map(f => f.plateOut)), compOut: mean(a.map(f => f.compOut)), evT: mean(a.map(f => f.evT)), man: mean(a.map(f => f.boro === 'Manhattan' ? 1 : 0)), any: mean(a.map(f => f.y > 0 ? 1 : 0)) };
}).filter(d => d.hours >= 1.5);
D.forEach(d => { d.ypf = d.y / d.n; d.yph = d.y / d.hours; d.tph = d.n / d.hours; });
console.log(`\n=== DAY level: ${D.length} mature days (12+ months old, 6+ filings, 1.5+ hours) ===`);
console.log(`  average day: ${mean(D.map(d => d.n)).toFixed(0)} filings, ${mean(D.map(d => d.hours)).toFixed(1)} h, ${usd(mean(D.map(d => d.y)))} realized, ${usd(mean(D.map(d => d.ypf)))}/filing, ${usd(mean(D.map(d => d.yph)))}/hour, ${mean(D.map(d => d.tph)).toFixed(1)} filings/hour`);
console.log('  ingredient (per day)                               rank corr with $/filing   with $/hour');
for(const [name, fn] of [['share of filings on BIG companies (500+ NYC tickets)', d => d.big], ['share on small/unknown companies (<5 NYC tickets)', d => d.small], ['share with out-of-NY plate', d => d.plateOut], ['share with out-of-NY company', d => d.compOut], ['average company $/ticket (NYC-record EV)', d => d.evT], ['share in Manhattan', d => d.man], ['filings per hour (truck density)', d => d.tph], ['number of filings that day', d => d.n]])
  console.log(`  ${name.padEnd(52)} ${spearman(D.map(fn), D.map(d => d.ypf)).toFixed(2).padStart(6)}               ${spearman(D.map(fn), D.map(d => d.yph)).toFixed(2).padStart(6)}`);
console.log('\n  What explains a day\'s $/HOUR? (filings per hour x $ per filing)');
console.log(`    rank corr($/hour, filings/hour) = ${spearman(D.map(d => d.yph), D.map(d => d.tph)).toFixed(2)}   rank corr($/hour, $/filing) = ${spearman(D.map(d => d.yph), D.map(d => d.ypf)).toFixed(2)}`);
console.log(`    spread across days: $/filing  p10 ${usd(pq(D.map(d => d.ypf), 0.1))} / p50 ${usd(pq(D.map(d => d.ypf), 0.5))} / p90 ${usd(pq(D.map(d => d.ypf), 0.9))}   filings/hour p10 ${pq(D.map(d => d.tph), 0.1).toFixed(1)} / p50 ${pq(D.map(d => d.tph), 0.5).toFixed(1)} / p90 ${pq(D.map(d => d.tph), 0.9).toFixed(1)}`);
function pq(a, q){ const s = a.slice().sort((x, y) => x - y); return s[Math.floor(q * (s.length - 1))]; }


/* ---- THE MEASURE: expected $ per filing from components priced by evidence, then per hour ----
   E[$ | filing] = (1 - P(DQ)) x P(company pays) x payout-if-paid(offense tier)
     P(DQ)       = 6.3% (no location/plate effect found in your data)
     P(pays)     = the company's NYC idling paid share, shrunk (m=10) toward 67% — the best single predictor in the validation
     payout      = 25% of the average penalty on tickets that end up paid, by tier: $136 / $184 / $231 (NYC 2022-23 data) */
const canonMap = fs.existsSync(path.join(CACHE, 'canon.json')) ? JSON.parse(fs.readFileSync(path.join(CACHE, 'canon.json'), 'utf8')) : {};
const LK = new Map(); for(const line of fs.readFileSync(path.join(CACHE, 'lookups.jsonl'), 'utf8').split('\n')) if(line.trim()){ try{ const o = JSON.parse(line); LK.set(o.key, o); }catch(e){} }
const PAYOUT = { 1: 136, 2: 183.75, 3: 230.5 };
for(const f of F){ const L = LK.get(canonMap[f.key] || f.key), o = (L && L.oath) || {}; f.paidShare = ((o.i_paid || 0) + 6.7) / ((o.i_n || 0) + 10); f.ev = (1 - 0.063) * f.paidShare * PAYOUT[f.tier]; }
console.log(`\n=== THE MEASURE: expected $ per filing = (1-DQ) x P(company pays) x payout(tier) ===`);
console.log('  average over all filings: ' + usd(mean(F.map(f => f.ev))) + ' (tier 1 ' + usd(mean(F.filter(f => f.tier === 1).map(f => f.ev))) + ', tier 2 ' + usd(mean(F.filter(f => f.tier === 2).map(f => f.ev))) + ', tier 3 ' + usd(mean(F.filter(f => f.tier === 3).map(f => f.ev))) + ')');

// all days (expected values need no outcomes): majority-borough day type
const allDays = new Map(); F.forEach(f => (allDays.get(dayKey(f)) || allDays.set(dayKey(f), []).get(dayKey(f))).push(f));
const AD = [...allDays.values()].filter(a => a.length >= 6).map(a => {
  const froms = a.filter(f => f.from).map(f => +f.from), tos = a.filter(f => f.to).map(f => +f.to);
  const hours = froms.length && tos.length ? Math.min(14, (Math.max(...tos) - Math.min(...froms)) / 3600000) : 0;
  const bo = group(a, f => f.boro)[0]; const type = bo[1].length / a.length >= 0.8 ? bo[0] : 'mixed';
  return { a, n: a.length, hours, type, evf: mean(a.map(f => f.ev)), rep: mean(a.map(f => f.tier > 1 ? 1 : 0)), plateOut: mean(a.map(f => f.plateOut)), small: mean(a.map(f => f.known < 5 ? 1 : 0)), date: a[0].date, y: a.reduce((s, f) => s + f.y, 0) };
}).filter(d => d.hours >= 1.5);
AD.forEach(d => { d.tph = d.n / d.hours; d.eph = d.evf * d.tph; });
console.log(`\nDay types, ALL ${AD.length} days with 6+ filings over 1.5+ hours (expected values, so recent days count too):`);
console.log('  day type        days   filings/hour   repeat-offense   out-of-state plate   small cos   expected $/filing   expected $/HOUR');
for(const [t, ds] of group(AD, d => d.type)){ if(ds.length < 3) continue; console.log(`  ${t.padEnd(14)} ${String(ds.length).padStart(5)}   ${mean(ds.map(d => d.tph)).toFixed(1).padStart(8)}        ${pct(mean(ds.map(d => d.rep))).padStart(5)}            ${pct(mean(ds.map(d => d.plateOut))).padStart(5)}           ${pct(mean(ds.map(d => d.small))).padStart(5)}        ${usd(mean(ds.map(d => d.evf))).padStart(6)}            ${usd(mean(ds.map(d => d.eph))).padStart(6)}`); }

/* validation on mature days: does the measure add to truck density? */
const MD = AD.filter(d => ageM({ date: d.date }) >= MAT);
MD.forEach(d => { d.yph = d.y / d.hours; d.ypf = d.y / d.n; });
console.log(`\nValidation on ${MD.length} mature days (realized outcomes exist):`);
console.log('  predictor                                                     rank corr with realized $/hour    with realized $/filing');
for(const [n, fn, fn2] of [['filings per hour alone', d => d.tph, d => d.tph], ['expected $/filing (composition) alone', d => d.evf, d => d.evf], ['expected $/HOUR  (density x composition)', d => d.eph, d => d.evf], ['avg company score of the day (what the Calendar shows)', d => mean(d.a.map(f => scores.companies[f.key] ? scores.companies[f.key][0] : 5)), d => mean(d.a.map(f => scores.companies[f.key] ? scores.companies[f.key][0] : 5))]])
  console.log(`  ${n.padEnd(60)} ${spearman(MD.map(fn), MD.map(d => d.yph)).toFixed(2).padStart(6)}                          ${spearman(MD.map(fn2), MD.map(d => d.ypf)).toFixed(2).padStart(6)}`);

/* the ceiling: how much of a day's $/filing is luck? split each mature day's filings in two halves */
{ let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const A = [], B = [];
  for(const d of MD){ const s = d.a.slice().sort(() => rnd() - 0.5), h = Math.floor(s.length / 2); A.push(mean(s.slice(0, h).map(f => f.y))); B.push(mean(s.slice(h).map(f => f.y))); }
  const r = spearman(A, B), rel = 2 * r / (1 + r);
  console.log(`\nHow much of a day's $/filing is signal vs luck? split-half correlation of the same day's two random halves: ${r.toFixed(2)} (full-day reliability ≈ ${rel.toFixed(2)}).`);
  console.log(`  => with ~${mean(MD.map(d => d.n)).toFixed(0)} filings a day, no day-level measure can correlate with a single day's realized $/filing much above ${Math.sqrt(Math.max(0, rel)).toFixed(2)}.`); }

console.log('\nExpected $ per filing by place x plate (recent filings, < 8 months old):');
console.log('  group                                filings   repeat offense   expected $/filing   vs Manhattan-NY-plate');
const base = mean(R.filter(f => f.boro === 'Manhattan' && !f.plateOut).map(f => f.ev));
for(const [g, ss] of group(R, f => f.boro + (f.plateOut ? ' · out-of-state plate' : ' · NY plate'))){ if(ss.length < 20) continue; const e = mean(ss.map(f => f.ev)); console.log(`  ${g.padEnd(36)} ${String(ss.length).padStart(5)}        ${pct(ss.filter(f => f.tier > 1).length / ss.length).padStart(5)}           ${usd(e).padStart(6)}            ${(100 * e / base).toFixed(0)}%`); }
