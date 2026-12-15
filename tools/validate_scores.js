#!/usr/bin/env node
/* Does the company score actually predict YOUR money? Tests company_scores.json against your real filings.
   Run after build_scores.js:  node tools/validate_scores.js
   Outcome per filing ("realized so far"): Paid To Me if paid; else 25% of the penalty if requested; else 25% of the penalty if NYC
   already shows PAID IN FULL; else $0 (open, disqualified or dismissed). The score is built from NYC data only (never from your
   outcomes — except the small DQ-rate-by-state term), so this is an honest out-of-sample test. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), CACHE = path.join(__dirname, 'cache');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let src = html.match(/<script>([\s\S]*)<\/script>/)[1];
const snap = JSON.parse(src.match(/let CT_SNAPSHOT = (\{[\s\S]*?\});\nfunction ctSnapshotData/)[1]);
src = src.slice(0, src.indexOf('/* ============================== RENDER: HOME'));
const sb = { localStorage:{getItem:()=>null,setItem(){},removeItem(){}}, location:{protocol:'https:'}, document:{getElementById:()=>({textContent:'',className:'',insertAdjacentElement(){}})}, console, structuredClone:o=>JSON.parse(JSON.stringify(o)), fetch(){}, AbortController:class{constructor(){this.signal=null}abort(){}}, setTimeout, clearTimeout };
vm.createContext(sb); vm.runInContext(src, sb);
const scores = JSON.parse(fs.readFileSync(path.join(ROOT, 'company_scores.json'), 'utf8'));
const sheet = gid => sb.parseCSV(fs.readFileSync(path.join(CACHE, 'sheet_' + gid + '.csv'), 'utf8'));
const col = (rows, re) => Object.keys(rows[0] || {}).find(k => re.test(k));
const money = s => parseFloat(String(s || '').replace(/[$,]/g, '')) || 0;

/* ---- outcomes ---- */
const paidRows = sheet('1900607470'), reqRows = sheet('879915234');
const paidAmt = new Map(); { const sc = col(paidRows, /summons/i), ac = col(paidRows, /paid to me/i); for(const r of paidRows){ const s = (r[sc] || '').trim(); if(s) paidAmt.set(s, money(r[ac])); } }
const reqSet = new Set(); { const sc = col(reqRows, /summons/i); for(const r of reqRows){ const s = (r[sc] || '').trim(); if(s) reqSet.add(s); } }
const F = [];
for(const gid of ['161715193', '1809279047', '1576428771']){
  const rows = sheet(gid);
  for(const r of rows){
    const company = (r['Company Name'] || '').trim(), d = sb.ctKey(company); if(!d) continue;
    const key = sb.ctLoose(d), summ = (r['Summons Number'] || '').trim(), date = sb.parseDate(r['Date Submitted'] || '');
    if(!date) continue;
    const dq = /disqualified/i.test(r['Status'] || ''), hs = String(r['hearing_status'] || '').toUpperCase(), hr = String(r['hearing_result'] || '').toUpperCase();
    const pen = money(r['penalty_imposed']) || money(r['total_violation_amount']) || 350, paid = money(r['paid_amount']);
    const basis = paid > 0 ? Math.min(pen, paid) : pen;
    let y = 0, kind = 'open';
    if(dq) kind = 'dq'; else if(hr.includes('DISMISSED')) kind = 'dismissed';
    else if(summ && paidAmt.has(summ)){ y = paidAmt.get(summ); kind = 'paid'; }
    else if(summ && reqSet.has(summ)){ y = 0.25 * basis; kind = 'requested'; }
    else if(hs.includes('PAID IN FULL')){ y = 0.25 * basis; kind = 'pif'; }
    else if(summ) kind = 'ticketed';
    const sc = scores.companies[key];
    const ev = sc ? sc[1] : scores.noRecordEV * (1 - scores.dqBase), evT = sc && sc[5] != null ? sc[5] : scores.noRecordEV, prior = sc && sc[6] != null ? sc[6] : scores.noRecordEV, iN = sc && sc[7] != null ? sc[7] : 0, score = sc ? sc[0] : 1 + scores.bands.filter(b => ev >= b).length;
    F.push({ key, company: d, date, y, kind, ev, evT, prior, iN, score, conf: sc ? sc[2] : 'none', tier: Math.max(sb.detectOffense(r['Description'] || '') || 1, ({ 1000:1, 1500:2, 2000:3, 440:2, 450:2, 600:3 })[money(r['penalty_imposed'])] || 1, ({ 440:2, 450:2, 600:3 })[money(r['total_violation_amount'])] || 1), reviewed: kind !== 'open' });
  }
}
// simple alternatives, from the same lookups the score used
const canonMap = fs.existsSync(path.join(CACHE, 'canon.json')) ? JSON.parse(fs.readFileSync(path.join(CACHE, 'canon.json'), 'utf8')) : {};
const LK = new Map(); for(const line of fs.readFileSync(path.join(CACHE, 'lookups.jsonl'), 'utf8').split('\n')) if(line.trim()){ try{ const o = JSON.parse(line); LK.set(o.key, o); }catch(e){} }
for(const f of F){ const L = LK.get(canonMap[f.key] || f.key), o = (L && L.oath) || {}; f.size = o.i_n || 0; f.paidShare = ((o.i_paid || 0) + 10 * 0.67) / ((o.i_n || 0) + 10); f.otherN = o.o_n || 0; }
const now = new Date('2026-11-26');
const ageM = f => (now - f.date) / (30.44 * 86400000);

/* ---- stats helpers ---- */
const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
function ranks(a){ const idx = a.map((v, i) => i).sort((i, j) => a[i] - a[j]), r = new Array(a.length); for(let k = 0; k < idx.length;){ let e = k; while(e + 1 < idx.length && a[idx[e + 1]] === a[idx[k]]) e++; for(let q = k; q <= e; q++) r[idx[q]] = (k + e) / 2; k = e + 1; } return r; }
function pearson(a, b){ const n = a.length, ma = mean(a), mb = mean(b); let x = 0, y = 0, z = 0; for(let i = 0; i < n; i++){ x += (a[i] - ma) * (b[i] - mb); y += (a[i] - ma) ** 2; z += (b[i] - mb) ** 2; } return x / Math.sqrt(y * z); }
const spearman = (a, b) => pearson(ranks(a), ranks(b));
function auc(pred, pos){ const r = ranks(pred); let n1 = 0, s = 0; pos.forEach((p, i) => { if(p){ n1++; s += r[i] + 1; } }); const n0 = pred.length - n1; return (s - n1 * (n1 + 1) / 2) / (n1 * n0); }
let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
function bootCI(rows, predFn, reps = 300){   // resample COMPANIES (filings of one company aren't independent)
  const by = new Map(); rows.forEach(f => (by.get(f.key) || by.set(f.key, []).get(f.key)).push(f));
  const cs = [...by.values()], out = [];
  for(let b = 0; b < reps; b++){ const s = []; for(let i = 0; i < cs.length; i++) s.push(...cs[Math.floor(rnd() * cs.length)]); out.push(spearman(s.map(predFn), s.map(f => f.y))); }
  out.sort((a, b) => a - b); return [out[Math.floor(reps * 0.025)], out[Math.floor(reps * 0.975)]];
}
const pct = x => (100 * x).toFixed(0) + '%', usd = x => '$' + x.toFixed(0);

/* ---- 0. how fast does your money materialize? ---- */
console.log(`Filings: ${F.length.toLocaleString()} · realized so far: $${F.reduce((s, f) => s + f.y, 0).toFixed(0)} (paid ${F.filter(f => f.kind === 'paid').length}, requested ${F.filter(f => f.kind === 'requested').length}, paid-in-full at NYC ${F.filter(f => f.kind === 'pif').length})`);
console.log('\nHow mature is each cohort? (share of filings that have reached an outcome)');
console.log('  submitted      filings  reviewed  moneyed  $/filing so far');
const cohorts = [['2022', '2023-06'], ['2023-07', '2024-06'], ['2024-07', '2024-12'], ['2025-01', '2025-06'], ['2025-07', '2026-01'], ['2026-02', '2026-12']];
const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
for(const [a, b] of cohorts){ const s = F.filter(f => ym(f.date) >= a && ym(f.date) <= b); if(s.length) console.log(`  ${(a + '..' + b).padEnd(15)}${String(s.length).padStart(6)}   ${pct(s.filter(f => f.reviewed).length / s.length).padStart(7)}  ${pct(s.filter(f => f.y > 0).length / s.length).padStart(7)}   ${usd(mean(s.map(f => f.y))).padStart(8)}`); }

/* ---- predictors ---- */
const data = { total: snap.total, rows: snap.rows.map(r => ({ name:r[0], n:r[1], pen:r[2], paid:r[3], dism:r[4], dflt:r[5], third:r[6], second:r[7] })) };
sb.__d = data; sb.__k = [...new Set(F.map(f => f.key))];
const T = vm.runInContext('ctBuild(__d, __k)', sb);
const nycEv = f => { const c = T.byKey.get(T.resolve(f.key)); return c && c.rated ? c.eb : T.gMean; };
const TIER_EV = { 1: 366, 2: 560, 3: 751 };
const tierEv = f => 0.25 * (TIER_EV[f.tier] || 366);

/* ---- evaluate on mature cohorts only ---- */
const MATURE_MONTHS = +process.argv[2] || 12;
const M = F.filter(f => ageM(f) >= MATURE_MONTHS);
const R = M.filter(f => f.reviewed);
console.log(`\n=== Test set: filings at least ${MATURE_MONTHS} months old: ${M.length.toLocaleString()} (of which DEP-reviewed: ${R.length.toLocaleString()}) · average realized $${mean(M.map(f => f.y)).toFixed(0)} per filing ===`);

// leave-one-out own-history baseline (uses YOUR other filings of the same company)
const byCo = new Map(); M.forEach(f => (byCo.get(f.key) || byCo.set(f.key, []).get(f.key)).push(f));
const gY = mean(M.map(f => f.y));
const loo = f => { const o = byCo.get(f.key); const n = o.length - 1; return n <= 0 ? gY : ((o.reduce((s, g) => s + g.y, 0) - f.y) + 3 * gY) / (n + 3); };

const preds = [
  ['Company score (the thing we built)', f => f.ev],
  ['Score WITHOUT the DQ term (no outcome of yours in it)', f => f.evT],
  ['PRIOR only (never sees any idling ticket — leak-free)', f => f.prior],
  ['NYC record only (rated companies; flat for the rest)', nycEv],
  ['Offense tier of the filing (1st/2nd/3rd)', tierEv],
  ['Your OWN other filings of that company (leave-one-out)', loo],
  ['SIMPLE: how many NYC idling tickets the company has (log)', f => Math.log1p(f.size)],
  ['SIMPLE: share of the company\'s NYC idling tickets that got paid', f => f.paidShare],
  ['Flat (everyone the same)', f => 0]
];
function evaluate(label, set){
  console.log(`\n--- ${label} (${set.length.toLocaleString()} filings) ---`);
  console.log('  predictor                                              rank corr with $  95% CI (by company)   AUC(any money)');
  for(const [name, fn] of preds){
    if(name.startsWith('Flat')) continue;
    const p = set.map(fn), y = set.map(f => f.y), rho = spearman(p, y), ci = bootCI(set, fn, 200), a = auc(p, y.map(v => v > 0));
    console.log(`  ${name.padEnd(55)} ${rho.toFixed(3).padStart(6)}       [${ci[0].toFixed(2)}, ${ci[1].toFixed(2)}]          ${a.toFixed(3)}`);
  }
}
evaluate('ALL mature filings', M);
evaluate('only DEP-REVIEWED filings (removes pipeline-lag noise)', R);
evaluate('only 1st-offense filings (isolates the COMPANY effect from offense tier)', M.filter(f => f.tier === 1));
{ const mineN = new Map(); F.forEach(f => mineN.set(f.key, (mineN.get(f.key) || 0) + 1));
  const clean = M.filter(f => f.iN >= 5 * (mineN.get(f.key) || 1) || f.iN === 0);   // your tickets are <=20% of the company's NYC record
  evaluate('LEAK-FREE subset: your own tickets are <=20% of the NYC record the score uses (or it has none)', clean);
  const noNyc = M.filter(f => f.iN < 10);
  evaluate('companies with <10 NYC idling tickets (the long tail: score is mostly the prior)', noNyc); }

/* ---- is the shrinkage too heavy? (score = (25% x paid penalties + m x prior) / (tickets + m)) ---- */
{ const mineN = new Map(); F.forEach(f => mineN.set(f.key, (mineN.get(f.key) || 0) + 1));
  const clean = M.filter(f => f.iN >= 5 * (mineN.get(f.key) || 1) || f.iN === 0);
  for(const f of F){ const L = LK.get(canonMap[f.key] || f.key), o = (L && L.oath) || {}; f.i_n = o.i_n || 0; f.i_pen = o.i_pen || 0; f.i_paid = o.i_paid || 0; }
  console.log('\nShrinkage test: how many "phantom tickets at the model prior" should the score use? (currently 40)');
  console.log('  m      ALL mature: rank corr   AUC     LEAK-FREE subset: rank corr   AUC');
  for(const m of [1, 3, 10, 20, 40, 100]){
    const fn = f => (0.25 * f.i_pen + m * f.prior) / (f.i_n + m);
    const a1 = M.map(fn), y1 = M.map(f => f.y), a2 = clean.map(fn), y2 = clean.map(f => f.y);
    console.log(`  ${String(m).padEnd(5)}  ${spearman(a1, y1).toFixed(3).padStart(10)}      ${auc(a1, y1.map(v => v > 0)).toFixed(3)}        ${spearman(a2, y2).toFixed(3).padStart(10)}           ${auc(a2, y2.map(v => v > 0)).toFixed(3)}`);
  }
  const fp = f => (f.i_paid + 6.7) / (f.i_n + 10);
  console.log(`  paid-share only (m=10 @67%)  ${spearman(M.map(fp), M.map(f => f.y)).toFixed(3).padStart(6)}      ${auc(M.map(fp), M.map(f => f.y > 0)).toFixed(3)}        ${spearman(clean.map(fp), clean.map(f => f.y)).toFixed(3).padStart(10)}           ${auc(clean.map(fp), clean.map(f => f.y > 0)).toFixed(3)}`);
}

/* ---- quintiles of the score: does higher score = more money? ---- */
function quint(label, set, fn){
  const s = set.slice().sort((a, b) => fn(a) - fn(b)), q = 5, out = [];
  for(let i = 0; i < q; i++){ const part = s.slice(Math.floor(i * s.length / q), Math.floor((i + 1) * s.length / q)); out.push(part); }
  console.log(`\n${label}`);
  console.log('  quintile   filings   avg predicted   realized $/filing   any money   DQ+dismissed');
  out.forEach((p, i) => console.log(`  ${i + 1}${i === 0 ? ' (lowest)' : i === 4 ? ' (highest)' : ''}`.padEnd(13) + String(p.length).padStart(6) + '      ' + usd(mean(p.map(fn))).padStart(8) + '          ' + usd(mean(p.map(f => f.y))).padStart(8) + '         ' + pct(p.filter(f => f.y > 0).length / p.length).padStart(5) + '        ' + pct(p.filter(f => f.kind === 'dq' || f.kind === 'dismissed').length / p.length).padStart(5)));
  const lo = out[0], hi = out[4]; console.log(`  top-vs-bottom quintile: ${usd(mean(hi.map(f => f.y)))} vs ${usd(mean(lo.map(f => f.y)))} per filing (${(mean(hi.map(f => f.y)) / Math.max(1, mean(lo.map(f => f.y)))).toFixed(1)}x)`);
}
quint('SCORE quintiles — all mature filings', M, f => f.ev);
quint('SCORE WITHOUT the DQ term — quintiles (no outcome of yours inside it)', M, f => f.evT);
quint('OFFENSE-TIER-only quintiles (for comparison)', M, tierEv);

/* ---- "could I have skipped the bottom?" cumulative gains ---- */
console.log('\nCould you have skipped the low scorers? (all mature filings, sorted worst → best by predictor)');
console.log('  skip the worst…   by SCORE: filings skipped → $ given up     by OFFENSE TIER: → $ given up     random');
const totalY = M.reduce((s, f) => s + f.y, 0);
for(const frac of [0.1, 0.2, 0.3, 0.4, 0.5]){
  const cut = fn => { const s = M.slice().sort((a, b) => fn(a) - fn(b)).slice(0, Math.floor(M.length * frac)); return s.reduce((a, f) => a + f.y, 0) / totalY; };
  console.log(`  worst ${pct(frac).padStart(3)}            ${pct(cut(f => f.ev)).padStart(5)} of all $                         ${pct(cut(tierEv)).padStart(5)} of all $              ${pct(frac)}`);
}

/* ---- by score band ---- */
console.log('\nBy score band (mature filings):');
console.log('  score    filings   realized $/filing   any money   reviewed   model said');
for(const [lo, hi] of [[1, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 10]]){ const p = M.filter(f => f.score >= lo && f.score <= hi); if(p.length) console.log(`  ${(lo === hi ? '' + lo : lo + '–' + hi).padEnd(8)} ${String(p.length).padStart(6)}      ${usd(mean(p.map(f => f.y))).padStart(8)}          ${pct(p.filter(f => f.y > 0).length / p.length).padStart(5)}      ${pct(p.filter(f => f.reviewed).length / p.length).padStart(5)}      ${usd(mean(p.map(f => f.ev))).padStart(6)}`); }

/* ---- what drives your money: concentration ---- */
const co = [...byCo.values()].map(o => ({ k: o[0].company, n: o.length, y: o.reduce((s, f) => s + f.y, 0), ev: o[0].ev, score: o[0].score })).sort((a, b) => b.y - a.y);
let acc = 0; const tot = co.reduce((s, c) => s + c.y, 0), marks = {};
co.forEach((c, i) => { acc += c.y; for(const n of [10, 25, 50, 100, 250]) if(i + 1 === n) marks[n] = acc / tot; });
console.log(`\nWhere your realized money comes from (mature filings): ${co.length} companies; top 10 = ${pct(marks[10])}, top 25 = ${pct(marks[25])}, top 50 = ${pct(marks[50])}, top 100 = ${pct(marks[100])}, top 250 = ${pct(marks[250])}`);
console.log('  your 12 biggest earners and the score they were given:');
co.slice(0, 12).forEach(c => console.log(`    ${c.k.slice(0, 30).padEnd(31)} ${String(c.n).padStart(4)} filings  ${usd(c.y).padStart(7)} realized  ${usd(c.y / c.n).padStart(5)}/filing   score ${c.score} (predicted ${usd(c.ev)})`));
const sizeable = co.filter(c => c.n >= 8);
console.log(`  companies with 8+ filings: ${sizeable.length}; rank corr between predicted and realized $/filing = ${spearman(sizeable.map(c => c.ev), sizeable.map(c => c.y / c.n)).toFixed(2)}; for 3-7 filings: ${(() => { const s = co.filter(c => c.n >= 3 && c.n < 8); return s.length > 5 ? spearman(s.map(c => c.ev), s.map(c => c.y / c.n)).toFixed(2) + ' (' + s.length + ' cos)' : 'n/a'; })()}`);

/* ---- by confidence ---- */
console.log('\nBy confidence level (does "high confidence" deserve it?):');
for(const c of ['high', 'medium', 'low', 'none']){ const p = M.filter(f => f.conf === c); if(p.length > 20) console.log(`  ${c.padEnd(7)} ${String(p.length).padStart(5)} filings   realized ${usd(mean(p.map(f => f.y)))}/filing   predicted ${usd(mean(p.map(f => f.ev)))}/filing   rank corr ${spearman(p.map(f => f.ev), p.map(f => f.y)).toFixed(2)}`); }

/* ---- calendar-day level ---- */
const days = new Map(); M.forEach(f => { const k = sb.localDayKey ? sb.localDayKey(f.date) : f.date.toISOString().slice(0, 10); (days.get(k) || days.set(k, []).get(k)).push(f); });
const dd = [...days.values()].filter(a => a.length >= 8);
console.log(`\nDay level (what the Calendar shows): ${dd.length} days with 8+ filings, 12+ months old`);
console.log(`  rank corr, a day's average score vs that day's realized $/filing: ${spearman(dd.map(a => mean(a.map(f => f.score))), dd.map(a => mean(a.map(f => f.y)))).toFixed(2)}`);
