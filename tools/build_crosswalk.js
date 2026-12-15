/* tools/cache/crosswalk.jsonl (idling.nyc groups, from tools/crosswalk.js) -> company_crosswalk.json: [[name, name, ...], ...]
   Only multi-name groups matter (a one-name group says nothing the heuristics don't), but a single-name group is kept when it is
   the only evidence that two keys must NOT merge — so they are all kept; the file is small. */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), IN = path.join(__dirname, 'cache', 'crosswalk.jsonl');
const groups = new Map();
for (const line of fs.readFileSync(IN, 'utf8').split('\n')) { if (!line.trim()) continue; const g = JSON.parse(line); groups.set(g.parent || g.id, [...new Set([g.canonical, ...(g.names || [])].filter(Boolean))]); }
const out = [...groups.values()];
// hand-confirmed same-company groups (Alex 11/27/2026) go in as extra groups; a name already in an idling.nyc group joins that group instead
const mf = path.join(__dirname, 'manual_groups.json');
if (fs.existsSync(mf)) for (const g of JSON.parse(fs.readFileSync(mf, 'utf8'))) {
  const hit = out.find(o => o.some(n => g.includes(n)));
  if (hit) for (const n of g) { if (!hit.includes(n)) hit.push(n); } else out.push(g.slice());
}
fs.writeFileSync(path.join(ROOT, 'company_crosswalk.json'), JSON.stringify({ source: 'idling.nyc crosswalk', generated: new Date().toISOString().slice(0, 10), groups: out }));
console.log('company_crosswalk.json:', out.length, 'groups,', out.reduce((a, g) => a + g.length, 0), 'names,', (fs.statSync(path.join(ROOT, 'company_crosswalk.json')).size / 1024).toFixed(0) + ' KB');
