/* Runs on nycidling pages. Uses the page's own login (angular-oauth2-oidc keeps the access token in sessionStorage) to read the
   complaint list + details from idlingapi, then hands the sheet work to the background script. The token never leaves the page. */
(function () {
  if (window.__tnSync) return; window.__tnSync = true;
  var API = 'https://idlingapi.azurewebsites.net/api/v1/idling-forms';
  var MIN_GAP_MS = 60 * 60 * 1000;            // visiting the site syncs at most once an hour
  var send = function (m) { return new Promise(function (res) { chrome.runtime.sendMessage(m, function (r) { res(r || { ok: false, error: chrome.runtime.lastError && chrome.runtime.lastError.message }); }); }); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  async function token() {
    for (var i = 0; i < 60; i++) {                         // the app signs itself in after load; give it up to a minute
      var t = sessionStorage.getItem('access_token');
      if (t) return t;
      await sleep(1000);
    }
    return null;
  }
  async function pool(items, n, fn) {
    var q = items.slice(), out = [];
    await Promise.all(Array.from({ length: n }, async function () { while (q.length) { var x = q.shift(); out.push(await fn(x)); } }));
    return out;
  }
  async function getJSON(url, tok) {
    for (var a = 0; a < 3; a++) {
      try { var r = await fetch(url, { headers: { Authorization: 'Bearer ' + tok } }); if (r.ok) return r.json(); if (r.status === 401) throw new Error('signed out'); } catch (e) { if (String(e).indexOf('signed out') >= 0) throw e; }
      await sleep(800 * (a + 1));
    }
    throw new Error('nycidling did not answer: ' + url.slice(0, 80));
  }

  var busy = false;
  async function run(force) {
    if (busy) return; busy = true;
    try { await runOnce(force); } finally { busy = false; }
  }
  async function runOnce(force) {
    var cfg = await send({ type: 'config' });
    if (!cfg.url || !cfg.token) { await send({ type: 'status', ok: false, msg: 'Open the extension and enter the Apps Script URL and token first.' }); return; }
    if (!force && cfg.lastOk && Date.now() - cfg.lastOk < MIN_GAP_MS) return;
    var tok = await token();
    if (!tok) { await send({ type: 'status', ok: false, msg: 'Not signed in to nycidling — sign in and it will sync.' }); return; }

    // 1. the whole list (cheap: 50 per page)
    var first = await getJSON(API + '?pageNumber=1&pageSize=50&sortBy=createdOn&sortDirection=asc', tok);
    var pages = []; for (var p = 2; p <= first.totalPages; p++) pages.push(p);
    var rest = await pool(pages, 5, function (p) { return getJSON(API + '?pageNumber=' + p + '&pageSize=50&sortBy=createdOn&sortDirection=asc', tok); });
    var list = first.items.concat([].concat.apply([], rest.map(function (x) { return x.items; })));
    if (list.length < first.totalCount * 0.98) throw new Error('only got ' + list.length + ' of ' + first.totalCount + ' complaints');

    // 2. what the sheet already has
    var st = await send({ type: 'post', body: { action: 'sync-state' } });
    if (!st.ok) throw new Error('sheet: ' + st.error);
    if (st.rows < 1000) throw new Error('the sheet looks empty (' + st.rows + ' rows) — not adding anything');

    // 3. details only for what is new or moved on
    var todo = NYCSYNC.plan(list, st.state);
    var created = {}; list.forEach(function (i) { created[i.name] = i.createdOn; });
    var details = await pool(todo, 5, async function (t) { return { t: t, d: await getJSON(API + '/' + t.id, tok) }; });
    var adds = [], updates = [];
    details.forEach(function (x) {
      if (x.t.isNew) adds.push(x.d);
      else { var u = NYCSYNC.updateFor(x.d, st.state[x.t.name]); if (u) updates.push({ complaint: x.t.name, fields: u }); }
    });
    adds.sort(function (a, b) { return String(created[a.name]).localeCompare(String(created[b.name])); });
    var addRows = adds.map(NYCSYNC.toRow);

    // 4. write (new complaints in chunks of 100)
    var added = 0, updated = 0;
    var chunks = []; for (var i = 0; i < addRows.length || (i === 0 && updates.length); i += 100) chunks.push(addRows.slice(i, i + 100));
    for (var c = 0; c < chunks.length; c++) {
      var res = await send({ type: 'post', body: { action: 'sync-apply', adds: chunks[c], updates: c === 0 ? updates : [] } });
      if (!res.ok) throw new Error('sheet: ' + res.error);
      added += res.added; updated += res.updated;
    }
    var unknown = details.filter(function (x) { return /^Status /.test(NYCSYNC.statusText(x.d.statusCode)); }).map(function (x) { return x.d.name + ' (' + x.d.statusCode + ')'; });
    var msg = 'Synced ' + new Date().toLocaleString() + ': ' + added + ' new, ' + updated + ' updated (checked ' + list.length + ').'
      + (unknown.length ? '\nUnrecognized status, left as it was: ' + unknown.join(', ') : '');
    await send({ type: 'status', ok: true, msg: msg });
  }

  chrome.runtime.onMessage.addListener(function (m, s, reply) { if (m && m.type === 'sync-now') { run(true).then(function () { reply({ ok: true }); }, function (e) { send({ type: 'status', ok: false, msg: String(e.message || e) }).then(function () { reply({ ok: false }); }); }); return true; } });
  run(false).catch(function (e) { send({ type: 'status', ok: false, msg: String(e.message || e) }); });
})();
