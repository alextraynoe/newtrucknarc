#!/usr/bin/env node
/* Company lookups for the 1-10 company score. Free public sources only:
     - NYC OATH open data (jz4z-kudi): a respondent's idling tickets AND every other kind of ticket (2022-24)
     - NYS Dept of State active corporations (data.ny.gov n9v6-gdp6): entity type, formation year, NY vs foreign
     - FMCSA company census (data.transportation.gov az4n-8mr2): power units, drivers, state
   Universe = every company you've filed on + every NYC respondent with 30+ idling tickets (the training set).
   Resumable: results are appended to tools/cache/lookups.jsonl keyed by company key, so re-running only fetches
   what's missing. Usage:  node tools/lookup_companies.js [--refresh]            (then: node tools/build_scores.js) */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), CACHE = path.join(__dirname, 'cache');
fs.mkdirSync(CACHE, { recursive: true });
const PUB = '2PACX-1vRfzJsYWK-rLLGVKG5QR249r38fXhtEHQwZgmQM3TPVVstajGc6jI8eNs6QjxqsripL9-ett4T27BWa';
const MASTERS = { ATNYC: '161715193', AT: '1809279047', MBT: '1576428771' };
const EXTRA_TABS = ['879915234', '1900607470'];   // Requested, Paid (used by build_scores.js for the backtest)

/* ---- app helpers (ctKey etc.) straight from index.html, so keys match the app exactly ---- */
function loadApp(){
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  let src = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const nycFile = path.join(ROOT, 'data', 'company_nyc.json');   // from tools/company_nyc.js; the copy inside index.html is only the fallback
  const snap = fs.existsSync(nycFile) ? JSON.parse(fs.readFileSync(nycFile, 'utf8')) : JSON.parse(src.match(/let CT_SNAPSHOT = (\{[\s\S]*?\});\nfunction ctSnapshotData/)[1]);
  src = src.slice(0, src.indexOf('/* ============================== RENDER: HOME'));
  const sb = { localStorage:{getItem:()=>null,setItem(){},removeItem(){}}, location:{protocol:'https:'}, document:{getElementById:()=>({textContent:'',className:'',insertAdjacentElement(){}})}, console, structuredClone:o=>JSON.parse(JSON.stringify(o)), fetch(){}, AbortController:class{constructor(){this.signal=null}abort(){}}, setTimeout, clearTimeout };
  vm.createContext(sb); vm.runInContext(src, sb);
  return { sb, snap };
}
async function getJSON(url, params, tries = 5){
  const u = url + '?' + Object.entries(params).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  for(let i = 0; i < tries; i++){
    try{
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 60000);
      const r = await fetch(u, { signal: ac.signal }); clearTimeout(t);
      if(r.ok) return await r.json();
      if(r.status < 500 && r.status !== 429) return null;
      if(r.status === 429) await new Promise(r => setTimeout(r, 4000 * (i + 1)));   // FMCSA throttles bursts; back off properly
    }catch(e){}
    await new Promise(r => setTimeout(r, 900 * (i + 1) + Math.random() * 400));
  }
  return undefined;   // undefined = gave up (retry on next run); null = real error
}
async function getCSV(gid){
  const f = path.join(CACHE, 'sheet_' + gid + '.csv');
  if(!fs.existsSync(f) || process.argv.includes('--refresh-sheets')){
    const r = await fetch(`https://docs.google.com/spreadsheets/d/e/${PUB}/pub?gid=${gid}&single=true&output=csv`);
    if(!r.ok) throw new Error('sheet ' + gid + ' HTTP ' + r.status);
    fs.writeFileSync(f, await r.text());
  }
  return fs.readFileSync(f, 'utf8');
}
const SUFFIX = /\b(LLC|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LP|LLP|THE|OF|AND)\b/g;
/* Pattern for LIKE: leading words joined with % so "KAPNAG HEATING & PLUMBING CORP" and "KAPNAG HEATING PLUMBING" both match. */
function likePattern(raw){
  const all = String(raw).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(SUFFIX, ' ').split(/\s+/).filter(Boolean);
  // OATH cuts names off at 30 characters, so a token that might straddle the cut can't be part of the pattern
  const toks = []; let len = 0;
  for(const t of all.slice(0, 4)){ if(len + t.length + (toks.length ? 1 : 0) > 26 && toks.length) break; toks.push(t); len += t.length + (toks.length > 1 ? 1 : 0); }
  if(!toks.length || toks.join('').length < 4) return null;
  return toks.join('%').replace(/'/g, "''") + '%';
}
const OATH = 'https://data.cityofnewyork.us/resource/jz4z-kudi.json';
const IDL = "charge_1_code_description like '%IDLING%' AND issuing_agency like 'DEP%'";
const OATH_SELECT = [
  `sum(case(${IDL},1,true,0)) as i_n`,
  `sum(case(${IDL} AND hearing_status='PAID IN FULL',penalty_imposed,true,0)) as i_pen`,
  `sum(case(${IDL} AND hearing_status='PAID IN FULL',1,true,0)) as i_paid`,
  `sum(case(${IDL} AND hearing_result='DISMISSED',1,true,0)) as i_dism`,
  `sum(case(${IDL} AND hearing_status='DEFAULTED',1,true,0)) as i_dflt`,
  `sum(case(${IDL} AND charge_1_code_description like '%3RD%',1,true,0)) as i_third`,
  `sum(case(${IDL} AND charge_1_code_description like '%2ND%',1,true,0)) as i_second`,
  `sum(case(charge_1_code_description like '%IDLING%',0,true,1)) as o_n`,
  `sum(case(charge_1_code_description like '%IDLING%',0,hearing_status='PAID IN FULL',1,true,0)) as o_paid`,
  `sum(case(charge_1_code_description like '%IDLING%',0,hearing_result='DISMISSED',1,true,0)) as o_dism`,
  `sum(case(charge_1_code_description like '%IDLING%',0,hearing_status='DEFAULTED',1,true,0)) as o_dflt`
].join(',');

async function lookup(pat){
  const [oath, dos, fm] = await Promise.all([
    getJSON(OATH, { $select: OATH_SELECT, $where: `upper(respondent_last_name) like '${pat}' AND violation_date between '2022-01-01T00:00:00' and '2024-12-31T23:59:59'` }),
    getJSON('https://data.ny.gov/resource/n9v6-gdp6.json', { $select: 'current_entity_name,initial_dos_filing_date,jurisdiction,entity_type,county', $where: `upper(current_entity_name) like '${pat}'`, $limit: '8' }),
    process.argv.includes('--no-fmcsa') ? undefined : getJSON('https://data.transportation.gov/resource/az4n-8mr2.json', { $select: 'legal_name,dba_name,phy_state,power_units,total_drivers,carrier_operation,add_date', $where: `upper(legal_name) like '${pat}' OR upper(dba_name) like '${pat}'`, $limit: '8' })
  ]);
  if(oath === undefined || dos === undefined) return undefined;   // transient — try again next run
  // FMCSA is the one that rate-limits: keep everything else, mark the fleet record pending, and retry just that company next run
  const fmPending = fm === undefined;
  const pick = (rows, f) => (rows || []).slice().sort((a, b) => String(a[f]).length - String(b[f]).length)[0] || null;
  const d = pick(dos, 'current_entity_name'), m = pick(fm, 'legal_name');
  const o = (oath && oath[0]) || {};
  const num = k => +o[k] || 0;
  return {
    oath: { i_n:num('i_n'), i_pen:num('i_pen'), i_paid:num('i_paid'), i_dism:num('i_dism'), i_dflt:num('i_dflt'), i_third:num('i_third'), i_second:num('i_second'), o_n:num('o_n'), o_paid:num('o_paid'), o_dism:num('o_dism'), o_dflt:num('o_dflt') },
    dos: d ? { n:dos.length, year:+String(d.initial_dos_filing_date).slice(0, 4) || null, ny:d.jurisdiction === 'New York', type:d.entity_type, county:d.county } : null,
    fmPending: fmPending || undefined,
    fm: m ? { n:fm.length, state:m.phy_state, pu:+m.power_units || 0, dr:+m.total_drivers || 0, op:m.carrier_operation } : null
  };
}

(async () => {
  const { sb, snap } = loadApp();
  const xwf = path.join(ROOT, 'company_crosswalk.json');   // idling.nyc's curated groups (tools/crosswalk.js → tools/build_crosswalk.js)
  if(fs.existsSync(xwf)) sb.ctSetCrosswalk(JSON.parse(fs.readFileSync(xwf, 'utf8')).groups);
  // ---- universe ----
  let universe = new Map();   // loose key -> { key, raw, filings }
  const add = (key, raw, f) => { const u = universe.get(key) || { key, raw, rawN:0, filings:0 }; u.filings += f || 0; if((f || 1) > u.rawN){ u.rawN = f || 1; u.raw = raw; } universe.set(key, u); };
  for(const [name, gid] of Object.entries(MASTERS)){
    const rows = sb.parseCSV(await getCSV(gid));
    const col = Object.keys(rows[0] || {}).find(x => /^company name$/i.test(x)) || Object.keys(rows[0]).find(x => /^company/i.test(x));
    for(const r of rows){ const raw = (r[col] || '').trim(); const d = sb.ctKey(raw); if(d) add(sb.ctLoose(d), raw, 1); }
  }
  for(const g of EXTRA_TABS) await getCSV(g);
  const alexN = universe.size;
  const rowsN = snap.rows.map(r => ({ name:r[0], n:r[1] }));
  const big = new Map();
  for(const r of rowsN){ const d = sb.ctKey(r.name); if(!d) continue; const k = sb.ctLoose(d); const o = big.get(k) || { n:0, topN:0, raw:r.name }; o.n += r.n; if(r.n > o.topN){ o.topN = r.n; o.raw = r.name; } big.set(k, o); }
  for(const [k, o] of big) if(o.n >= 30){ const u = universe.get(k); if(u) u.raw = o.raw; else add(k, o.raw, 0); }
  // stage 2 of name de-duplication (typos / truncations), shared with the app: cluster your keys AND NYC's together.
  // The key -> canonical-key map is saved for build_scores.js so lookups and scores always agree with each other.
  const wts = new Map([...universe].map(([k, u]) => [k, Math.max(u.filings, (big.get(k) || {}).n || 0, 1)]));
  const canon = sb.ctCluster(wts), merged = new Map();
  for(const [k, u] of universe){ const r = canon.get(k) || k; const m = merged.get(r) || { ...universe.get(r), key: r, filings: 0 }; m.filings += u.filings; merged.set(r, m); }
  fs.writeFileSync(path.join(CACHE, 'canon.json'), JSON.stringify(Object.fromEntries([...canon].filter(([k, r]) => k !== r))));
  console.log('name clustering merged', universe.size - merged.size, 'typo/truncation variants'); universe = merged;
  console.log('universe:', universe.size, 'companies (', alexN, 'you filed on before clustering; NYC training set adds the rest )');

  // ---- resume ----
  const f = path.join(ROOT, 'data', 'company_lookups.jsonl'); const done = new Map();
  if(fs.existsSync(f) && !process.argv.includes('--refresh')) for(const line of fs.readFileSync(f, 'utf8').split('\n')) if(line.trim()){ try{ const o = JSON.parse(line); done.set(o.key, o); }catch(e){} }
  // Idling record (i_*) is recomputed from the bulk download whenever it is there — no API calls, always current. dos / fm / o_* stay as looked up.
  const byFile = path.join(CACHE, 'oath_by_respondent.json');
  if(fs.existsSync(byFile)){
    const names = JSON.parse(fs.readFileSync(byFile, 'utf8')), idx = new Map();
    for(const r of names){ const c = r[0][0] || ''; (idx.get(c) || idx.set(c, []).get(c)).push(r); }
    const IK = ['i_n', 'i_pen', 'i_paid', 'i_dism', 'i_dflt', 'i_third', 'i_second'], pick = [1, 2, 3, 4, 5, 6, 7];
    let upd = 0;
    for(const o of done.values()){
      if(!o.pat || !o.oath) continue;
      const re = new RegExp('^' + o.pat.replace(/''/g, "'").replace(/[.*+?^${}()|[\]\\]/g, m => m === '%' ? m : '\\' + m).replace(/%/g, '.*'), 'i');
      const sums = new Array(7).fill(0), first = o.pat[0].toUpperCase();
      for(const r of (idx.get(first) || [])) if(re.test(r[0])) for(let k = 0; k < 7; k++) sums[k] += r[pick[k]];
      IK.forEach((k, j) => { if(o.oath[k] !== sums[j]){ o.oath[k] = sums[j]; } }); upd++;
    }
    fs.writeFileSync(f, [...done.values()].map(o => JSON.stringify(o)).join('\n') + '\n');
    console.log('idling records refreshed from the bulk download for', upd, 'companies');
  }
  // the join keys changed when the name rules did (11/27/2026); a cached lookup with the SAME NYC name pattern is the same lookup, so reuse it
  const byPat = new Map(); for(const o of done.values()) if(o.pat && !byPat.has(o.pat)) byPat.set(o.pat, o);
  const reuse = fs.createWriteStream(f, { flags:'a' }); let reused = 0;
  for(const u of universe.values()){ if(done.has(u.key)) continue; const pat = likePattern(u.raw); const hit = pat && byPat.get(pat); if(hit){ const o = { ...hit, key:u.key, raw:u.raw }; reuse.write(JSON.stringify(o) + '\n'); done.set(u.key, o); reused++; } }
  reuse.end(); if(reused) console.log('reused', reused, 'cached lookups under new keys');
  for(const [k, o] of [...done]) if(o.fmPending) done.delete(k);   // fleet record was throttled last time: look the company up again
  const todo = [...universe.values()].filter(u => !done.has(u.key)).sort((a, b) => b.filings - a.filings);
  console.log('cached:', done.size, '| to look up:', todo.length);
  const out = fs.createWriteStream(f, { flags: process.argv.includes('--refresh') ? 'w' : 'a' });
  let i = 0, ok = 0, skipped = 0, gaveUp = 0; const t0 = Date.now();
  async function worker(){
    while(i < todo.length){
      const u = todo[i++]; const pat = likePattern(u.raw);
      let res = null;
      if(pat){ res = await lookup(pat); if(res === undefined){ gaveUp++; continue; } } else skipped++;
      out.write(JSON.stringify({ key:u.key, raw:u.raw, pat, ...(res || { oath:null, dos:null, fm:null }) }) + '\n'); ok++;
      if(ok % 100 === 0) console.log(`  ${ok}/${todo.length} done · ${gaveUp} gave up · ${Math.round((Date.now() - t0) / 1000)}s`);
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  out.end();
  console.log(`finished: ${ok} looked up, ${skipped} had no usable name pattern, ${gaveUp} gave up (re-run to retry) in ${Math.round((Date.now() - t0) / 1000)}s`);
})();
