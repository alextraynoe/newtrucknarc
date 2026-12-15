#!/usr/bin/env node
/* Builds company_scores.json (1-10 score + expected $ per filed complaint for EVERY company you've filed on).
   Normally run through tools/refresh_company_table.sh (bulk download → company_nyc.js → lookup_companies.js → this).
   What it does, in order:
     1. EV model: ridge regression, trained on NYC respondents with 30+ idling tickets (their real outcome =
        25% x paid penalties / tickets), on free signals only: industry (from the name), their other-ticket history
        in OATH, NYS corporation record, FMCSA census, and a "no record anywhere" flag. Cross-validated, with each
        signal group dropped in turn to show what it's worth.
     2. Posterior: the model is the prior; a company's own NYC idling record updates it (more tickets = more weight).
     3. DQ model: logistic regression on YOUR filings (did DEP disqualify it?) using company/plate state, industry
        and the same signals; shrunk toward the company's own DQ record.
     4. $ per filed complaint = EV per ticket x (1 - P(disqualified)); banded 1-10 on fixed dollar bands.
     5. Backtest on your own old filings. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), CACHE = path.join(__dirname, 'cache');
const M_PRIOR = 40;                                   // pseudo-tickets the model prior is worth
const BANDS = [20, 35, 55, 75, 95, 120, 150, 190, 240]; // $ per filed complaint -> score 1..10
const SEGS = [
  ['elevator', /ELEVATOR|ESCALATOR/], ['hvac_plumbing', /PLUMB|HEATING|HVAC|MECHANICAL|BOILER|AIR COND|REFRIGERAT|COOLING|FIRE PROTECT|SPRINKLER|SYSTEMS/],
  ['electric_telecom', /ELECTRIC|WIRING|TELECOM|CABLE|FIBER|NETWORK|COMMUNICATION|DATACOM|WIRELESS|LIGHTING/],
  ['waste_env', /CARTING|WASTE|DISPOSAL|SANITATION|RECYCL|SEWER|DRAIN|CESSPOOL|ENVIRONMENTAL|HAULING|DUMPSTER|CONTAINER/],
  ['trucking_logistics', /TRUCKING|TRANSPORT|FREIGHT|LOGISTIC|EXPRESS|DELIVERY|COURIER|CARRIER|DISTRIBUT|SHIPPING|MOVING|STORAGE|VAN LINES/],
  ['rental_fleet', /RENT|LEASING|LEASE|FLEET|TRUST|EQUIPMENT|MOTORS|AUTO/], ['bus_limo', /BUS\b|COACH|TOURS|LIMO|CHARTER|SHUTTLE|AMBULETTE|TRANSIT|CAB\b|TAXI|TRAVEL/],
  ['security', /SECURITY|ARMORED|ALARM|GUARD/], ['utility_gov', /EDISON|GRID|GAS\b|WATER|UTILITY|CITY OF|AUTHORITY|DEPARTMENT|STATE OF/],
  ['health_edu_nonprofit', /MEDICAL|HOSPITAL|HEALTH|LAB\b|CLINIC|PHARM|SCHOOL|COLLEGE|UNIVERSITY|CHURCH|FOUNDATION|FUND\b|ASSOCIATION|COUNCIL|CENTER|BLOOD/],
  ['food_supply', /FOOD|BAKERY|DELI|RESTAURANT|BEVERAGE|BREWING|DAIRY|MEAT|FISH|PRODUCE|PROVISION|WINE|LIQUOR|MARKET|GROCER|SUPPLY|SUPPLIES|WHOLESALE|PAPER|PACKAG|PRINT/],
  ['landscape_clean', /LANDSCAP|TREE|LAWN|GARDEN|NURSERY|SNOW|CLEAN|MAINTENANCE|JANITOR/],
  ['construction', /CONSTRUCT|CONTRACT|BUILD|CONCRETE|PAVING|MASON|ROOF|STEEL|DEMOLITION|EXCAVAT|RESTOR|PAINT|WINDOW|GLASS|INTERIOR|CARPENT|DRYWALL|FLOOR|DEVELOP|ENGINEER|SCAFFOLD|DOOR|FENCE|IRON|WELD|MILLWORK|DESIGN/]
];
const SEG_NAMES = SEGS.map(s => s[0]).concat('other');
const segOf = name => { const n = String(name).toUpperCase(); for(const [k, re] of SEGS) if(re.test(n)) return k; return 'other'; };
const CA_PROV = new Set(['ON', 'QC', 'BC', 'AB', 'MB', 'NB', 'NS', 'NL', 'PE', 'SK']);

/* ---- tiny linear algebra / stats ---- */
function solve(A, b){                                  // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((r, i) => r.concat(b[i]));
  for(let c = 0; c < n; c++){
    let p = c; for(let r = c + 1; r < n; r++) if(Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for(let r = c + 1; r < n; r++){ const f = M[r][c] / M[c][c]; for(let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for(let r = n - 1; r >= 0; r--){ let s = M[r][n]; for(let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}
function fitRidge(X, y, w, lambda){                    // X rows WITHOUT intercept; returns {b0, b}
  const n = X.length, p = X[0].length, Z = X.map(r => [1].concat(r));
  const A = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0)), b = new Array(p + 1).fill(0);
  for(let i = 0; i < n; i++) for(let a = 0; a <= p; a++){ const za = Z[i][a] * w[i]; b[a] += za * y[i]; for(let c = a; c <= p; c++) A[a][c] += za * Z[i][c]; }
  for(let a = 0; a <= p; a++){ for(let c = 0; c < a; c++) A[a][c] = A[c][a]; if(a) A[a][a] += lambda; }
  const s = solve(A, b); return { b0: s[0], b: s.slice(1) };
}
const predict = (m, x) => m.b0 + m.b.reduce((s, v, i) => s + v * x[i], 0);
function fitLogistic(X, y, lambda, iters = 600, lr = 0.5){
  const n = X.length, p = X[0].length; let b0 = Math.log(y.reduce((s, v) => s + v, 0) / n / (1 - y.reduce((s, v) => s + v, 0) / n)), b = new Array(p).fill(0);
  for(let it = 0; it < iters; it++){
    const g = new Array(p).fill(0); let g0 = 0;
    for(let i = 0; i < n; i++){ let z = b0; for(let j = 0; j < p; j++) z += b[j] * X[i][j]; const e = 1 / (1 + Math.exp(-z)) - y[i]; g0 += e; for(let j = 0; j < p; j++) g[j] += e * X[i][j]; }
    b0 -= lr * g0 / n; for(let j = 0; j < p; j++) b[j] -= lr * (g[j] / n + lambda * b[j]);
  }
  return { b0, b };
}
const sigmoid = z => 1 / (1 + Math.exp(-z));
const predLogit = (m, x) => sigmoid(m.b0 + m.b.reduce((s, v, i) => s + v * x[i], 0));
function ranks(a){ const idx = a.map((v, i) => i).sort((i, j) => a[i] - a[j]), r = new Array(a.length); for(let k = 0; k < idx.length;){ let e = k; while(e + 1 < idx.length && a[idx[e + 1]] === a[idx[k]]) e++; for(let q = k; q <= e; q++) r[idx[q]] = (k + e) / 2; k = e + 1; } return r; }
function pearson(a, b){ const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let x = 0, y = 0, z = 0; for(let i = 0; i < n; i++){ x += (a[i] - ma) * (b[i] - mb); y += (a[i] - ma) ** 2; z += (b[i] - mb) ** 2; } return x / Math.sqrt(y * z); }
const spearman = (a, b) => pearson(ranks(a), ranks(b));
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

/* ---- load ---- */
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let src = html.match(/<script>([\s\S]*)<\/script>/)[1];
// NYC side of the table: data/company_nyc.json (tools/company_nyc.js, from the bulk OATH download); the copy built into index.html is only the fallback
const nycFile = path.join(ROOT, 'data', 'company_nyc.json');
const snap = fs.existsSync(nycFile) ? JSON.parse(fs.readFileSync(nycFile, 'utf8')) : JSON.parse(src.match(/let CT_SNAPSHOT = (\{[\s\S]*?\});\nfunction ctSnapshotData/)[1]);
src = src.slice(0, src.indexOf('/* ============================== RENDER: HOME'));
const sb = { localStorage:{getItem:()=>null,setItem(){},removeItem(){}}, location:{protocol:'https:'}, document:{getElementById:()=>({textContent:'',className:'',insertAdjacentElement(){}})}, console, structuredClone:o=>JSON.parse(JSON.stringify(o)), fetch(){}, AbortController:class{constructor(){this.signal=null}abort(){}}, setTimeout, clearTimeout };
vm.createContext(sb); vm.runInContext(src, sb);
{ const xwf = path.join(ROOT, 'company_crosswalk.json'); if(fs.existsSync(xwf)) sb.ctSetCrosswalk(JSON.parse(fs.readFileSync(xwf, 'utf8')).groups); }   // idling.nyc's curated groups
const gMean = 0.25 * snap.total.pen / snap.total.n;
// key -> canonical key (typo / truncation clusters), written by lookup_companies.js; members is its inverse
const canonMap = fs.existsSync(path.join(CACHE, 'canon.json')) ? JSON.parse(fs.readFileSync(path.join(CACHE, 'canon.json'), 'utf8')) : {};
const root = k => canonMap[k] || k;
const members = new Map(); for(const [k, r] of Object.entries(canonMap)){ (members.get(r) || members.set(r, []).get(r)).push(k); }
const lookups = new Map();
for(const line of fs.readFileSync(path.join(ROOT, 'data', 'company_lookups.jsonl'), 'utf8').split('\n')) if(line.trim()){ try{ const o = JSON.parse(line); lookups.set(o.key, o); }catch(e){} }
const sheet = gid => sb.parseCSV(fs.readFileSync(path.join(CACHE, 'sheet_' + gid + '.csv'), 'utf8'));
const col = (rows, re) => Object.keys(rows[0] || {}).find(k => re.test(k));

/* NYC idling aggregates per company key (the training outcomes) */
const nyc = new Map();
for(const r of snap.rows){ const d = sb.ctKey(r[0]); if(!d) continue; const k = root(sb.ctLoose(d)); const o = nyc.get(k) || { n:0, pen:0 }; o.n += r[1]; o.pen += r[2]; nyc.set(k, o); }

/* Your filings, per company */
const mine = new Map();
const paidRows = sheet('1900607470'), reqRows = sheet('879915234');
const paidAmt = new Map(); const sumCol = (rows, re) => col(rows, re);
{ const sc = sumCol(paidRows, /summons/i), ac = col(paidRows, /paid to me/i); for(const r of paidRows){ const s = (r[sc] || '').trim(); if(s) paidAmt.set(s, parseFloat(String(r[ac]).replace(/[$,]/g, '')) || 0); } }
const reqSet = new Set(); { const sc = sumCol(reqRows, /summons/i); for(const r of reqRows){ const s = (r[sc] || '').trim(); if(s) reqSet.add(s); } }
const filings = [];
for(const gid of ['161715193', '1809279047', '1576428771']){
  const rows = sheet(gid), cC = col(rows, /^company name$/i), cS = col(rows, /^status$/i), cSum = col(rows, /^summons number$/i), cD = col(rows, /^date submitted$/i), cCS = col(rows, /^company state$/i), cLS = col(rows, /^license state$/i);
  for(const r of rows){
    const d = sb.ctKey(r[cC] || ''); if(!d) continue; const k = root(sb.ctLoose(d));
    const summ = (r[cSum] || '').trim(), dq = /disqualified/i.test(r[cS] || '');
    const f = { key:k, dq, summ, moneyed: !!(summ && (paidAmt.has(summ) || reqSet.has(summ))), $: summ ? (paidAmt.has(summ) ? paidAmt.get(summ) : (reqSet.has(summ) ? 100 : 0)) : 0, date: sb.parseDate(r[cD] || ''), cs: (r[cCS] || '').trim().toUpperCase(), ls: (r[cLS] || '').trim().toUpperCase() };
    filings.push(f);
    const o = mine.get(k) || { key:k, name:d, filings:0, dq:0, ticketed:0, cs:{}, ls:{} };
    o.filings++; if(dq) o.dq++; else if(summ) o.ticketed++;
    if(f.cs) o.cs[f.cs] = (o.cs[f.cs] || 0) + 1; if(f.ls) o.ls[f.ls] = (o.ls[f.ls] || 0) + 1;
    mine.set(k, o);
  }
}
const mode = o => { let b = '', n = 0; for(const [k, v] of Object.entries(o)) if(v > n){ b = k; n = v; } return b; };

/* ---- features ---- */
const shr = (x, n, mu, m = 10) => (x + m * mu) / (n + m);
const GROUPS = { industry: [], other_tickets: [], state_corp: [], trucking_census: [], no_record: [] };
function features(L, raw){
  const f = {}, seg = segOf(raw);
  SEG_NAMES.forEach(s => f['seg_' + s] = seg === s ? 1 : 0);
  const o = (L && L.oath) || { o_n:0, o_paid:0, o_dism:0, o_dflt:0 }, d = L && L.dos, m = L && L.fm;
  f.o_logn = Math.log1p(o.o_n); f.o_paid = shr(o.o_paid, o.o_n, 0.78); f.o_dism = shr(o.o_dism, o.o_n, 0.04); f.o_dflt = shr(o.o_dflt, o.o_n, 0.14);
  f.dos_found = d ? 1 : 0; f.dos_ny = d && d.ny ? 1 : 0; f.dos_age = d && d.year ? Math.min(60, Math.max(0, 2026 - d.year)) / 30 : 0;
  f.dos_llc = d && /LIMITED LIABILITY/.test(d.type || '') ? 1 : 0; f.dos_nonprofit = d && /NOT-FOR-PROFIT|NONPROFIT/.test(d.type || '') ? 1 : 0; f.dos_foreign = d && /FOREIGN/.test(d.type || '') ? 1 : 0;
  f.fm_found = m ? 1 : 0; f.fm_pu = m ? Math.log1p(m.pu) : 0; f.fm_dr = m ? Math.log1p(m.dr) : 0; f.fm_region = m && ['NY', 'NJ', 'CT'].includes(m.state) ? 1 : 0;
  f.no_record = (!d && !m && o.o_n === 0) ? 1 : 0;
  return f;
}
const FEATURE_GROUP = k => /^seg_/.test(k) ? 'industry' : /^o_/.test(k) ? 'other_tickets' : /^dos_/.test(k) ? 'state_corp' : /^fm_/.test(k) ? 'trucking_census' : 'no_record';
const FEATURE_KEYS = Object.keys(features(null, ''));
function matrix(rows, drop){ drop = drop ? [].concat(drop) : []; const keys = FEATURE_KEYS.filter(k => !drop.includes(FEATURE_GROUP(k))); return { keys, X: rows.map(r => keys.map(k => r.f[k])) }; }
function standardize(X){ const p = X[0].length, mu = new Array(p).fill(0), sd = new Array(p).fill(0); for(const r of X) r.forEach((v, j) => mu[j] += v / X.length); for(const r of X) r.forEach((v, j) => sd[j] += (v - mu[j]) ** 2 / X.length); sd.forEach((v, j) => sd[j] = Math.sqrt(v) || 1); return { mu, sd, Z: X.map(r => r.map((v, j) => (v - mu[j]) / sd[j])) }; }

/* ---- 1. EV model on NYC respondents ---- */
const train = [];
for(const [k, a] of nyc){ if(a.n < 30) continue; const L = lookups.get(k); if(!L) continue; train.push({ key:k, f:features(L, L.raw), y:0.25 * a.pen / a.n, w:Math.min(a.n, 400), n:a.n }); }
const report = [];
const say = s => { console.log(s); report.push(s); };
say(`EV model training set: ${train.length} NYC respondents with 30+ idling tickets (citywide mean $${gMean.toFixed(1)} / ticket)`);
function cv(drop, lambda){
  const { X } = matrix(train, drop), Y = train.map(t => t.y), W = train.map(t => t.w), n = train.length;
  const idx = [...Array(n).keys()].sort(() => rnd() - 0.5), pred = new Array(n);
  for(let fold = 0; fold < 5; fold++){
    const te = idx.filter((_, i) => i % 5 === fold), tr = idx.filter((_, i) => i % 5 !== fold);
    const st = standardize(tr.map(i => X[i])), m = fitRidge(st.Z, tr.map(i => Y[i]), tr.map(i => W[i]), lambda);
    for(const i of te) pred[i] = Math.max(3, Math.min(330, predict(m, X[i].map((v, j) => (v - st.mu[j]) / st.sd[j]))));
  }
  const wm = Y.reduce((s, v, i) => s + v * W[i], 0) / W.reduce((s, v) => s + v, 0);
  const sse = Y.reduce((s, v, i) => s + W[i] * (v - pred[i]) ** 2, 0), sst = Y.reduce((s, v, i) => s + W[i] * (v - wm) ** 2, 0);
  return { r2: 1 - sse / sst, rho: spearman(pred, Y), mae: Y.reduce((s, v, i) => s + Math.abs(v - pred[i]), 0) / n };
}
// Let cross-validation pick the simplest feature set + strength that actually generalizes (an overfit prior is worse than a flat one).
const ALL = Object.keys(GROUPS), CANDS = [[], ['industry'], ['industry', 'no_record'], ['industry', 'no_record', 'state_corp'], ['industry', 'no_record', 'trucking_census'], ['industry', 'no_record', 'state_corp', 'trucking_census']];
let bestL = 100, bestDrop = ALL, bestR = -9;
for(const d of CANDS) for(const L of [10, 30, 100, 300, 1000, 3000]){ seed = 99; const r = cv(d, L); if(r.r2 > bestR){ bestR = r.r2; bestL = L; bestDrop = d; } }
seed = 99; const full = cv(bestDrop, bestL);
say(`chosen by cross-validation: use signal groups [${ALL.filter(g => !bestDrop.includes(g)).join(', ')}], lambda ${bestL}`);
say(`\n5-fold cross-validated, held-out companies (ridge lambda ${bestL}):`);
say(`  chosen signals:       R² ${full.r2.toFixed(3)} · rank corr ${full.rho.toFixed(2)} · mean abs error $${full.mae.toFixed(0)} per ticket`);
for(const g of Object.keys(GROUPS)){ seed = 99; const r = cv(bestDrop.includes(g) ? bestDrop : bestDrop.concat(g), bestL); say(`  ${bestDrop.includes(g) ? 'chosen set (already dropped)' : 'also without ' + g.padEnd(16)} R² ${r.r2.toFixed(3)} (${(r.r2 - full.r2 >= 0 ? '+' : '') + (r.r2 - full.r2).toFixed(3)}) · rank corr ${r.rho.toFixed(2)}  [${g}]`); }
seed = 99; { const r = cv(ALL, 1e9); say(`  flat prior (nothing but the mean): R² ${r.r2.toFixed(3)}`); }
{ const only = FEATURE_KEYS.filter(k => FEATURE_GROUP(k) === 'industry'); const Y = train.map(t => t.y), W = train.map(t => t.w); const wm = Y.reduce((s, v, i) => s + v * W[i], 0) / W.reduce((s, v) => s + v, 0); say(`  (baseline: predict the mean for everyone → R² 0.000; industry alone is the first line above minus the others)`); }

const { keys: FK, X: X0 } = matrix(train, bestDrop), st0 = standardize(X0), evModel = fitRidge(st0.Z, train.map(t => t.y), train.map(t => t.w), bestL);
const evPrior = f => Math.max(3, Math.min(330, predict(evModel, FK.map((k, j) => (f[k] - st0.mu[j]) / st0.sd[j]))));
say('\nStrongest signals (standardized coefficients, $ per ticket per 1 SD):');
FK.map((k, j) => [k, evModel.b[j]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 10).forEach(([k, v]) => say(`  ${k.padEnd(18)} ${(v >= 0 ? '+' : '') + v.toFixed(1)}`));

/* industry-only and no-record priors, for companies the lookup couldn't find ANYTHING for */
const noRecEV = evPrior(features(null, ''));
const segPrior = {}; for(const s of SEG_NAMES){ const f = features(null, ''); SEG_NAMES.forEach(x => f['seg_' + x] = x === s ? 1 : 0); segPrior[s] = +evPrior(f).toFixed(1); }
say(`\nA company with no record anywhere (and no industry hint): $${noRecEV.toFixed(0)} per ticket, vs citywide $${gMean.toFixed(0)}`);

/* ---- 2/3. per-company posterior + DQ model ---- */
const comps = [];
for(const o of mine.values()){
  const L = lookups.get(o.key) || null, raw = (L && L.raw) || o.name, f = features(L, raw);
  f.cs_out = 0; const cs = mode(o.cs), ls = mode(o.ls);
  comps.push({ o, L, raw, f, cs, ls, seg: segOf(raw) });
}
// Disqualification: the logistic model showed no lift on held-out companies, so use plain rates by where the company is based
// (DQ / (DQ + ticketed), the same Q the grand formula uses), shrunk toward the company's own record.
const byKey = new Map(comps.map(c => [c.o.key, c]));
// Where a company is based is NOT used (NY 6.7% vs out-of-state 5.7% is noise). Type and fleet size are: DQ rate by industry segment and by FMCSA
// fleet bucket, each shrunk toward the overall rate (m = 100 reviewed filings), combined as a ratio-to-overall product.
const fleetOf = c => { const pu = c.L && c.L.fm && c.L.fm.pu; return !c.L || !c.L.fm ? 'unknown' : pu >= 20 ? '20+' : pu >= 5 ? '5-19' : '1-4'; };
let gDq = 0, gRev = 0; for(const c of comps){ gDq += c.o.dq; gRev += c.o.dq + c.o.ticketed; }
const gRate = gDq / gRev, DQ_M = 100;
const grpStat = fn => { const m = {}; for(const c of comps){ const k = fn(c), o = m[k] || (m[k] = { dq:0, rev:0 }); o.dq += c.o.dq; o.rev += c.o.dq + c.o.ticketed; } return m; };
const segStat = grpStat(c => c.seg), fleetStat = grpStat(fleetOf);
const ratio = (st, k) => { const o = st[k] || { dq:0, rev:0 }; return ((o.dq + DQ_M * gRate) / (o.rev + DQ_M)) / gRate; };
const dqP = c => Math.min(0.4, Math.max(0.005, gRate * ratio(segStat, c.seg) * ratio(fleetStat, fleetOf(c))));
const fmtSt = st => Object.entries(st).map(([k, o]) => `${k} ${(100 * o.dq / Math.max(1, o.rev)).toFixed(1)}% (${o.rev})`).join(' · ');
say('\nDisqualification rate by company type (DQ / reviewed): ' + fmtSt(segStat));
say('Disqualification rate by fleet size (FMCSA power units): ' + fmtSt(fleetStat) + ` · overall ${(100 * gRate).toFixed(1)}%`);
// Group history: what companies of this TYPE and FLEET SIZE actually did with their NYC idling tickets (2022-24): paid share and bounty/ticket,
// each as a shrunk (m = 150 tickets) ratio to the all-company figure; the two ratios multiply. This is the starting guess for a company, and
// its own record takes over as its ticket count grows.
// A few giants (Con Ed, a bus line) hold most tickets, so each company counts at most 150 tickets, scaled down evenly, when pooling a group.
const HCAP = 150, oathOf = c => { const o = (c.L && c.L.oath) || {}, w = o.i_n > HCAP ? HCAP / o.i_n : 1; return { i_n: (o.i_n || 0) * w, i_pen: (o.i_pen || 0) * w, i_paid: (o.i_paid || 0) * w }; };
const gT = { n:0, pen:0, paid:0 }; for(const c of comps){ const o = oathOf(c); gT.n += o.i_n || 0; gT.pen += o.i_pen || 0; gT.paid += o.i_paid || 0; }
const grpHist = fn => { const m = {}; for(const c of comps){ const o = oathOf(c), k = fn(c), g = m[k] || (m[k] = { n:0, pen:0, paid:0, co:0 }); g.n += o.i_n || 0; g.pen += o.i_pen || 0; g.paid += o.i_paid || 0; if(o.i_n) g.co++; } return m; };
const HIST_M = 150, segHist = grpHist(c => c.seg), fleetHist = grpHist(fleetOf);
const hRatio = (st, k, f) => { const g = st[k] || { n:0, pen:0, paid:0 }, all = gT[f] / gT.n; return ((g[f] + HIST_M * all) / (g.n + HIST_M)) / all; };
const gPaidShare = gT.paid / gT.n, histPrior = c => gMean * hRatio(segHist, c.seg, 'pen') * hRatio(fleetHist, fleetOf(c), 'pen');
const paidPrior = c => Math.min(0.95, Math.max(0.2, gPaidShare * hRatio(segHist, c.seg, 'paid') * hRatio(fleetHist, fleetOf(c), 'paid')));
const fmtH = st => Object.entries(st).filter(([, g]) => g.n >= 100).map(([k, g]) => `${k} ${(100 * g.paid / g.n).toFixed(0)}% paid, $${(0.25 * g.pen / g.n).toFixed(0)}/ticket (${g.n.toLocaleString()} tickets, ${g.co} cos)`).join('\n  ');
say(`\nPaid share + bounty by company type (NYC idling 2022-24; all companies ${(100 * gPaidShare).toFixed(0)}% / $${(0.25 * gT.pen / gT.n).toFixed(0)}):\n  ` + fmtH(segHist));
say('By fleet size:\n  ' + fmtH(fleetHist));
for(const c of comps){
  const own = (lookups.get(c.o.key) && lookups.get(c.o.key).oath) || {}, a = nyc.get(c.o.key);
  const iN = a ? a.n : (own.i_n || 0), iPen = a ? a.pen : (own.i_pen || 0);
  c.prior = histPrior(c); c.pPaid = paidPrior(c);
  c.evTicket = (0.25 * iPen + M_PRIOR * c.prior) / (iN + M_PRIOR);
  c.iN = iN;
  const reviewed = c.o.dq + c.o.ticketed, p0 = dqP(c);
  c.pDq = (c.o.dq + 10 * p0) / (reviewed + 10);
  c.ev = c.evTicket * (1 - c.pDq);
  c.score = 1 + BANDS.filter(b => c.ev >= b).length;
  const L = c.L, hasRec = L && ((L.oath && (L.oath.o_n || L.oath.i_n)) || L.dos || L.fm);
  c.conf = iN >= 100 ? 'high' : (iN >= 10 || (L && L.oath && L.oath.o_n >= 20) || (L && L.fm && L.fm.pu > 0)) ? 'medium' : hasRec ? 'low' : 'none';
  const why = [SEG_NAMES.includes(c.seg) ? c.seg.replace(/_/g, ' ') : c.seg];
  if(iN >= 10) why.push(`NYC idling: ${iN.toLocaleString()} tickets`);
  if(L && L.oath && L.oath.o_n >= 5) why.push(`${L.oath.o_n} other tickets, ${Math.round(100 * L.oath.o_paid / L.oath.o_n)}% paid`);
  if(L && L.dos) why.push(L.dos.ny ? `NY corp ${L.dos.year || ''}`.trim() : `out-of-state corp`); else if(c.conf !== 'none') why.push('no NY corp record');
  if(L && L.fm && L.fm.pu) why.push(`${L.fm.pu} trucks`);
  if(c.conf === 'none') why.push('no records found anywhere → industry + no-record estimate');
  c.why = why.join(' · ');
}

/* ---- 5. backtest on your own mature filings ---- */
const cutoff = new Date('2024-06-30'), start = new Date('2022-06-01');
const bt = filings.filter(f => f.date && f.date >= start && f.date <= cutoff && byKey.has(f.key)).map(f => ({ c: byKey.get(f.key), $: f.$, dq: f.dq, m: f.moneyed }));
say(`\nBacktest on your own filings from Jun 2022 – Jun 2024 (${bt.length.toLocaleString()} filings; payouts = Paid To Me, requested counted at $100):`);
const bands = [[1, 3], [4, 5], [6, 7], [8, 10]];
say('  score   filings   paid/requested   disqualified   realized $ per filing   model said');
for(const [lo, hi] of bands){ const s = bt.filter(b => b.c.score >= lo && b.c.score <= hi); if(!s.length) continue; say(`  ${(lo + '–' + hi).padEnd(7)} ${String(s.length).padStart(7)}   ${(100 * s.filter(b => b.m).length / s.length).toFixed(0).padStart(10)}%   ${(100 * s.filter(b => b.dq).length / s.length).toFixed(0).padStart(10)}%     $${(s.reduce((a, b) => a + b.$, 0) / s.length).toFixed(0).padStart(6)}          $${(s.reduce((a, b) => a + b.c.ev, 0) / s.length).toFixed(0)}`); }
{ const per = new Map(); for(const b of bt){ const o = per.get(b.c.o.key) || { n:0, $:0, ev:b.c.ev }; o.n++; o.$ += b.$; per.set(b.c.o.key, o); }
  const big = [...per.values()].filter(o => o.n >= 5); if(big.length > 8) say(`  rank correlation, company score vs realized $/filing (${big.length} companies with 5+ filings): ${spearman(big.map(o => o.ev), big.map(o => o.$ / o.n)).toFixed(2)}`); }
const all = comps.map(c => c.score), dist = Array(11).fill(0); comps.forEach(c => dist[c.score] += c.o.filings);
say('\nYour filings by score: ' + dist.slice(1).map((n, i) => `${i + 1}:${n}`).join('  '));
const confN = {}; comps.forEach(c => confN[c.conf] = (confN[c.conf] || 0) + c.o.filings); say('Your filings by confidence: ' + JSON.stringify(confN) + ` · ${comps.filter(c => c.conf === 'none').length} companies with no records anywhere`);

/* ---- output ---- */
// raw NYC idling history (2022-24) for the tab's NYC columns: [paid, dismissed, still-default, 2nd/3rd-offense, raw $/summons, other-ticket count, other paid]
function histOf(c){ const o = (c.L && c.L.oath) || {}, n = o.i_n || 0; return n ? [o.i_paid || 0, o.i_dism || 0, o.i_dflt || 0, (o.i_second || 0) + (o.i_third || 0), +(0.25 * (o.i_pen || 0) / n).toFixed(1), o.o_n || 0, o.o_paid || 0, (c.L && c.L.pat) || ''] : [0, 0, 0, 0, 0, o.o_n || 0, o.o_paid || 0, (c.L && c.L.pat) || '']; }
const out = { generated: new Date().toISOString().slice(0, 10), bands: BANDS, gMean: +gMean.toFixed(2), noRecordEV: +noRecEV.toFixed(1), segPrior, segments: SEG_NAMES, dqBase: +(gDq / gRev).toFixed(4), 
  // every spelling that clusters into a company points at the same entry, so the app finds it whichever variant it holds
  companies: Object.fromEntries(comps.flatMap(c => [c.o.key].concat(members.get(c.o.key) || []).map(k => [k, [c.score, +c.ev.toFixed(1), c.conf, SEG_NAMES.indexOf(c.seg), c.why, +c.evTicket.toFixed(1), +c.prior.toFixed(1), c.iN, +((((c.L && c.L.oath && c.L.oath.i_paid) || 0) + 10 * c.pPaid) / (((c.L && c.L.oath && c.L.oath.i_n) || 0) + 10)).toFixed(3)].concat(histOf(c))]))) };
fs.writeFileSync(path.join(ROOT, 'company_scores.json'), JSON.stringify(out));
fs.writeFileSync(path.join(CACHE, 'model_report.txt'), report.join('\n'));
console.log(`\nwrote company_scores.json: ${comps.length} companies (${Object.keys(out.companies).length} keys incl. spelling variants), ${(fs.statSync(path.join(ROOT, 'company_scores.json')).size / 1024).toFixed(0)} KB`);
