#!/usr/bin/env node
/* Local preview on http://localhost:8765 (this Mac only). Unlike python's server it answers partial reads, which the maps need.
   --setup also hands the site key to the sign-in screen, once, so it can be saved to the owner's account. */
const http = require('http'), fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const T = { html: 'text/html', js: 'text/javascript', json: 'application/json', png: 'image/png', css: 'text/css' };
http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if(!/^(localhost|127\.0\.0\.1):\d+$/.test(q.headers.host || '')){ s.writeHead(403); return s.end(); }
  if(u === '/__key'){ const ok = process.argv.includes('--setup') && q.headers['sec-fetch-site'] === 'same-origin'; s.writeHead(ok ? 200 : 404); return s.end(ok ? fs.readFileSync(path.join(R, 'tools/cache/site.key')) : ''); }
  const f = path.join(R, u.endsWith('/') ? u + 'index.html' : u);
  if(!f.startsWith(R + '/') || /\/(tools\/cache|\.git|site)(\/|$)/.test(f) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ s.writeHead(404); return s.end('not found'); }
  const n = fs.statSync(f).size, h = { 'Content-Type': T[f.split('.').pop()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || '');
  if(m){ const a = +m[1], b = Math.min(n - 1, m[2] ? +m[2] : n - 1); s.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(f, { start: a, end: b }).pipe(s); }
  s.writeHead(200, { ...h, 'Content-Length': n }); fs.createReadStream(f).pipe(s);
}).listen(8765, '127.0.0.1', () => console.log('http://localhost:8765'));
