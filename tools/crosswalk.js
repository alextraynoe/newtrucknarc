/* Pulls idling.nyc's hand-curated respondent "crosswalk" (the groups that site uses to roll name variants into one company)
   for every company you've filed on plus every NYC respondent in the built-in snapshot, so the app can use THEIR grouping.
   Resumable (tools/cache/crosswalk.jsonl). Polite: 3 requests in flight, small gaps. Usage: node tools/crosswalk.js
   Output: tools/cache/crosswalk.jsonl  → then `node tools/build_crosswalk.js` writes company_crosswalk.json */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), CACHE = path.join(__dirname, 'cache');
const OUT = path.join(CACHE, 'crosswalk.jsonl'), LIST = path.join(CACHE, 'idling_list.json');
const compact = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function post(mode, extra) {
  const body = new URLSearchParams({ app: 'IdlingUpdates', sk: ' ', mode, ...extra });
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch('https://idling.nyc/crosswalk.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(60000) });
      if (res.ok) return await res.text();
    } catch (e) { /* retry */ }
    await new Promise(r => setTimeout(r, 1000 * (i + 1)));
  }
  throw new Error('failed ' + mode);
}

(async () => {
  fs.mkdirSync(CACHE, { recursive: true });
  let list;
  if (fs.existsSync(LIST)) list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  else { list = JSON.parse(await post('all', {})); fs.writeFileSync(LIST, JSON.stringify(list)); }
  console.log('idling.nyc respondent names:', list.length);

  // my names: every company spelling on the three master sheets + the snapshot's NYC respondent names
  const names = new Set();
  for (const gid of ['161715193', '1809279047', '1576428771']) {
    const csv = fs.readFileSync(path.join(CACHE, 'sheet_' + gid + '.csv'), 'utf8');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const src = html.match(/<script>([\s\S]*)<\/script>/)[1];
    const sb = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { protocol: 'https:' }, document: { getElementById: () => ({ textContent: '', className: '', insertAdjacentElement() {} }) }, console, structuredClone: o => JSON.parse(JSON.stringify(o)), fetch() {}, AbortController: class { constructor() { this.signal = null } abort() {} }, setTimeout, clearTimeout };
    vm.createContext(sb); vm.runInContext(src.slice(0, src.indexOf('/* ============================== RENDER: HOME')), sb);
    const rows = sb.parseCSV(csv); const col = Object.keys(rows[0]).find(k => /^company name$/i.test(k));
    for (const r of rows) { const n = (r[col] || '').trim(); if (n) names.add(n); }
    if (gid === '161715193') {   // snapshot respondent names (already NYC-spelled)
      const snap = JSON.parse(src.match(/let CT_SNAPSHOT = (\{[\s\S]*?\});\nfunction ctSnapshotData/)[1]);
      for (const r of snap.rows) names.add(r[0]);
    }
  }
  console.log('distinct names to place:', names.size);

  // place each of my names on an idling.nyc id: exact compact match, else their (30-char-truncated) name is a prefix of mine
  const byCompact = new Map(); for (const r of list) { const c = compact(r.respondent_fullname); if (c && !byCompact.has(c)) byCompact.set(c, r); }
  const long = list.map(r => ({ r, c: compact(r.respondent_fullname) })).filter(x => x.c.length >= 26);
  const want = new Map();   // id -> a name that led there
  let exact = 0, prefix = 0, none = 0; const unmatched = [];
  for (const n of names) {
    const c = compact(n); const hit = byCompact.get(c);
    if (hit) { want.set(hit.id, n); exact++; continue; }
    const p = long.find(x => c.startsWith(x.c)); if (p) { want.set(p.r.id, n); prefix++; continue; }
    none++; unmatched.push(n);
  }
  fs.writeFileSync(path.join(CACHE, 'crosswalk_unmatched.txt'), unmatched.join('\n'));
  console.log(`matched: ${exact} exact, ${prefix} by truncation, ${none} not on idling.nyc → ${want.size} ids to look at`);

  const have = new Map(); const covered = new Set();
  if (fs.existsSync(OUT)) for (const line of fs.readFileSync(OUT, 'utf8').split('\n')) if (line.trim()) { try { const o = JSON.parse(line); have.set(o.id, o); } catch (e) {} }
  // names already inside a fetched group don't need their own request (compare by id → group membership)
  const idByName = new Map(list.map(r => [r.respondent_fullname, r.id]));
  for (const g of have.values()) { covered.add(g.id); for (const nm of g.names) { const id = idByName.get(nm); if (id != null) covered.add(id); } }
  const todo = [...want.keys()].filter(id => !covered.has(id));
  console.log('already have', have.size, 'groups; to fetch', todo.length);

  const out = fs.createWriteStream(OUT, { flags: 'a' });
  let i = 0, done = 0, bad = 0; const t0 = Date.now();
  async function worker() {
    while (i < todo.length) {
      const id = todo[i++];
      if (covered.has(id)) continue;
      try {
        const o = JSON.parse(await post('getResultsFromId', { id }));
        const rec = { id, parent: o.effective_parent_id, canonical: o.respondent_canonical_name, names: o.respondent_fullnames || [], tickets: (o.ticket_summary || {}).total_tickets || 0 };
        out.write(JSON.stringify(rec) + '\n'); covered.add(id);
        for (const nm of rec.names) { const j = idByName.get(nm); if (j != null) covered.add(j); }
      } catch (e) { bad++; }
      if (++done % 100 === 0) console.log(`  ${done}/${todo.length}  (${((Date.now() - t0) / 1000).toFixed(0)}s, ${bad} failed)`);
      await new Promise(r => setTimeout(r, 120));
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  out.end();
  console.log('finished', done, 'requests,', bad, 'failed in', ((Date.now() - t0) / 1000).toFixed(0) + 's');
})();
