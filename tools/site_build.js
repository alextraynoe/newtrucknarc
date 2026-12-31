#!/usr/bin/env node
/* Builds what the public repo holds from the private source on this Mac:
     site/app.html (git-ignored)  ->  site.enc            the whole page, gzipped and encrypted (AES-256-GCM)
     site/login.html              ->  index.html          the sign-in screen, which unlocks site.enc
     site/app.html                ->  tools/app_core.js   logic only (no page, no sheet address), for the weekly company-table job
   With --maps it also encrypts the map packs into data/map/x/ (a tile at a time, so the browser fetches only what is on screen).
   The key: tools/cache/site.key (git-ignored). Losing it only means making a new one and signing in once more on this Mac. */
const fs = require('fs'), path = require('path'), cr = require('crypto'), zlib = require('zlib');
const R = path.join(__dirname, '..'), KF = path.join(R, 'tools/cache/site.key');
if(!fs.existsSync(KF)) fs.writeFileSync(KF, cr.randomBytes(32).toString('base64'), { mode: 0o600 });
const key = Buffer.from(fs.readFileSync(KF, 'utf8').trim(), 'base64');
const enc = b => { const iv = cr.randomBytes(12), c = cr.createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(b), c.final(), c.getAuthTag()]); };
const html = fs.readFileSync(path.join(R, 'site/app.html'), 'utf8');
fs.writeFileSync(path.join(R, 'site.enc'), enc(zlib.gzipSync(html, { level: 9 })));
const build = cr.createHash('sha256').update(html).digest('hex').slice(0, 10);
fs.writeFileSync(path.join(R, 'index.html'), fs.readFileSync(path.join(R, 'site/login.html'), 'utf8').replace('__BUILD__', build));
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
fs.writeFileSync(path.join(R, 'tools/app_core.js'), js.slice(0, js.indexOf('/* ============================== RENDER: HOME')).replace(/pubId: '2PACX[^']*'/, "pubId: ''").replace(/\{ code:'[^']*', name:'[^']*',\s*address:'[^']*' \}/g, "{ code:'', name:'', address:'' }").replace(/(mapMid|portalProxy): '[^']*'.*/g, "$1: '',"));
console.log('page', build, (fs.statSync(path.join(R, 'site.enc')).size / 1e3 | 0) + ' KB');
if(process.argv.includes('--maps')){
  const A = path.join(R, '../TruckNarcAI/TruckNarcAI/Data'), X = path.join(R, 'data/map/x'), PART = 40e6;
  fs.rmSync(X, { recursive: true, force: true }); fs.mkdirSync(X, { recursive: true });
  for(const [name, file] of [['realm', A + '/realm.pack'], ['subway', A + '/subway.pack'], ['pace', path.join(R, 'data/map/pace.pack')]]){
    const b = fs.readFileSync(file), n = b.readUInt32LE(4), start = 8 + n * 20, idx = {}; let part = [], size = 0, p = 0;
    const flush = () => { if(part.length) fs.writeFileSync(path.join(X, name + '.' + p + '.bin'), Buffer.concat(part)); part = []; size = 0; p++; };
    for(let i = 0; i < n; i++){ const o = 8 + i * 20, [z, x, y, off, len] = [0, 4, 8, 12, 16].map(k => b.readUInt32LE(o + k)), e = enc(b.subarray(start + off, start + off + len));
      if(size + e.length > PART) flush(); idx[z + '/' + x + '/' + y] = [p, size, e.length]; part.push(e); size += e.length; }
    flush(); fs.writeFileSync(path.join(X, name + '.idx'), enc(zlib.gzipSync(JSON.stringify(idx)))); console.log(name, n, 'tiles in', p, 'files');
  }
  fs.writeFileSync(path.join(X, 'realm_labels.idx'), enc(zlib.gzipSync(fs.readFileSync(A + '/realm_labels.json'))));
}
