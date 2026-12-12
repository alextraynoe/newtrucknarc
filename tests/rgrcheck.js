// Refresh robustness + Really Good Refresh: drives the real page in jsdom.
//  - a hung / slow NYC bulk dataset must never leave the page stuck on "refreshing…" with the
//    Refresh button disabled (found 11/6/2026: no timeout, batches strictly sequential)
//  - Really Good Refresh through the Apps Script portal proxy, and a clear message when there is no
//    working bridge (corsproxy.io started requiring an API key; the other public proxies time out)
//  - every summons number shown in the app is a link to the ticket finder
const fs = require('fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync('index.html', 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const PROXY = 'https://script.google.com/macros/s/TESTID/exec';

let fails = 0;
const t = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if(!ok){ fails++; console.log('FAIL', name, '| got:', JSON.stringify(got), '| want:', JSON.stringify(want)); } else console.log('ok  ', name); };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000){ const t0 = Date.now(); while(Date.now() - t0 < ms){ if(fn()) return true; await wait(25); } return false; }

const sum = n => String(100000000 + n).padStart(9, '0') + 'A';
const header = 'Complaint Number,Company Name,Status,Date Submitted,Summons Number,Hearing Date,total_violation_amount,hearing_status';
function masterCSV(n){
  const rows = [header];
  for(let i = 1; i <= n; i++) rows.push(`2026-${String(i).padStart(6,'0')},COMPANY ${i} LLC,NOV Sent to OATH,7/20/2026 10:15,${sum(i)},9/1/2026,350,HEARING SCHEDULED`);
  return rows.join('\n');
}
const portalHTML = (status, bal) => `<html><body><table><tr><td>Status of Summons/Notice:</td><td>${status}</td></tr><tr><td>Balance Due:</td><td>${bal}</td></tr></table></body></html>`;

function makePage({ rows, socrata = 'ok', proxy = false, portalPaid = [], publicProxiesWork = false, timerScale = 1, snapshot = null }){
  const calls = { socrata: 0, maxInFlight: 0, inFlight: 0, proxy: [], publicProxy: 0, alerts: [] };
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost:8765/index.html', pretendToBeVisual: true });
  const win = dom.window;
  const realSetTimeout = setTimeout;
  if(timerScale !== 1) win.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, Math.max(1, Math.round((ms || 0) * timerScale)), ...a);
  win.fetch = (url, opts) => {
    url = String(url);
    if(url.includes('data.cityofnewyork.us')){
      calls.socrata++;
      // a stalled connection: never settles unless the caller gave it an abort signal
      if(socrata === 'hang') return new Promise((_, rej) => {
        if(opts && opts.signal) opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
      calls.inFlight++; calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
      return new Promise(res => realSetTimeout(() => { calls.inFlight--; res({ ok: true, json: async () => [] }); }, 30));
    }
    if(url.includes('raw.githubusercontent.com') && url.includes('portal-data')){
      calls.snapshot = (calls.snapshot || 0) + 1;
      return snapshot ? Promise.resolve({ ok: true, text: async () => JSON.stringify(snapshot) }) : Promise.resolve({ ok: false, status: 404, text: async () => '' });
    }
    if(url.startsWith(PROXY)){
      const list = decodeURIComponent(url.split('s=')[1]).split(',');
      calls.proxy.push(list);
      const out = {};
      for(const sm of list) out[sm] = portalHTML(portalPaid.includes(sm) ? 'PAID IN FULL' : 'HEARING SCHEDULED', portalPaid.includes(sm) ? '0.00' : '350.00');
      return Promise.resolve({ ok: true, text: async () => JSON.stringify(out) });
    }
    if(url.includes('a820-ecbticketfinder') || url.includes('corsproxy.io') || url.includes('codetabs') || url.includes('allorigins')){
      calls.publicProxy++;
      return publicProxiesWork ? Promise.resolve({ ok: true, text: async () => portalHTML('HEARING SCHEDULED', '350.00') })
                               : Promise.resolve({ ok: false, status: 401, text: async () => '{"error":"A valid API key is required"}' });
    }
    let body = '';
    if(url.includes('gid=161715193')) body = masterCSV(rows);
    else if(url.includes('gid=1809279047') || url.includes('gid=1576428771')) body = header;
    else if(url.includes('gid=476493654')) body = 'Complaint Number,Disqualification Reason';
    else if(url.includes('gid=879915234')) body = 'Summons Number,Payment Request Email,Dataset:\n';
    else if(url.includes('gid=1900607470')) body = 'Summons #,Paid To Me,Payment Received,Dataset\n';
    else if(url.includes('gid=1766977092')) body = 'Summons Number,Company Name,Hearing Date';
    return Promise.resolve({ ok: true, text: async () => body });
  };
  win.alert = m => calls.alerts.push(String(m));
  win.scrollTo = () => {};
  win.document.execCommand = () => true;
  // PROXY is a test double; the app's built-in default proxy must never be hit by tests, so "no proxy" is explicit
  win.localStorage.setItem('truckNarcSettings', JSON.stringify({ portalProxy: proxy ? PROXY : 'off' }));
  win.eval(script + '\n;window.__get = (n)=>eval(n);');
  return { win, calls, $: s => win.document.querySelector(s), $$: s => [...win.document.querySelectorAll(s)] };
}

(async function(){
  // ---- 1. NYC dataset hangs on every request: the refresh still finishes and the button comes back ----
  {
    const p = makePage({ rows: 120, socrata: 'hang', timerScale: 1 / 300 });
    const done = await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 120, 8000);
    t('hung NYC dataset: refresh finishes (timeouts, not forever)', done, true);
    t('hung NYC dataset: Refresh button is enabled again', p.$('#btn-refresh').disabled, false);
    t('hung NYC dataset: sheet rows still render', p.win.__get('appData').merged.length, 120);
    t('hung NYC dataset: stale rows are counted, not silent', p.win.__get('getEnrichStaleCount()'), 120);
    t('hung NYC dataset: batches retried once each (3 batches x 2 tries)', p.calls.socrata, 6);
  }

  // ---- 2. NYC dataset is merely slow: batches run in parallel (4 in flight), all get checked ----
  {
    const p = makePage({ rows: 400 });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 400);
    t('slow NYC dataset: 8 batches all fetched', p.calls.socrata, 8);
    t('slow NYC dataset: 4 requests in flight at once', p.calls.maxInFlight, 4);
    t('slow NYC dataset: nothing marked stale', p.win.__get('getEnrichStaleCount()'), 0);
    t('slow NYC dataset: status is Up to date', /Up to date/.test(p.$('#status-text').textContent), true);
  }

  // ---- 3. every summons is a link to the ticket finder ----
  {
    const p = makePage({ rows: 3 });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 3);
    const links = p.$$('#tab-home a.sum-link, #tab-newmoney a.sum-link').map(a => a.getAttribute('href'));
    t('summons links exist in the Data table', links.length >= 3, true);
    t('summons link goes to the ticket finder for that summons', links.every(h => h.startsWith('https://a820-ecbticketfinder.nyc.gov/getViolationbyID.action?searchViolationObject.violationNo=')) && links.some(h => h.includes(sum(1))), true);
    const a = p.$('#tab-home a.sum-link');
    t('summons link opens in a new tab, safely', a && a.target === '_blank' && /noopener/.test(a.rel), true);
    t('summons link text is the summons', a && /^\d{9}A$/.test(a.textContent), true);
    t('blank summons is not linked', p.win.__get("summonsLink('', 'Complaint 2026-000001')"), 'Complaint 2026-000001');
    t('summons link escapes its input', /<script>/.test(p.win.__get("summonsLink('<script>x')")), false);
  }

  // ---- 4. Really Good Refresh with no working bridge: says so immediately, doesn't grind through every row ----
  {
    const p = makePage({ rows: 40 });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 40);
    p.$('#btn-really-good-refresh').click();
    await until(() => p.calls.alerts.length > 0, 10000);
    t('no bridge: Really Good Refresh explains what to do', /portal proxy/i.test(p.calls.alerts[0] || '') && /portal-proxy\.gs/.test(p.calls.alerts[0] || ''), true);
    t('no bridge: only a preflight probe was attempted (3 public proxies, 1 row)', p.calls.publicProxy, 3);
    t('no bridge: button is usable again', p.$('#btn-really-good-refresh').disabled, false);
    t('no bridge: nothing marked checked', p.win.localStorage.getItem('truckNarcRGRProgress'), null);
  }

  // ---- 5. Really Good Refresh through the Apps Script proxy: batched, finds the paid ones, updates everything ----
  {
    const paid = [sum(3), sum(17)];
    const p = makePage({ rows: 25, proxy: true, portalPaid: paid });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 25);
    p.$('#btn-really-good-refresh').click();
    await until(() => p.calls.alerts.length > 0, 10000);
    t('proxy: run completes with a summary', /Checked 25 rows/.test(p.calls.alerts[0] || ''), true);
    t('proxy: reports the two paid rows', /2 were actually already resolved/.test(p.calls.alerts[0] || ''), true);
    const m = p.win.__get('appData').merged;
    t('proxy: paid rows now say PAID IN FULL', paid.map(s => m.find(r => r.summons === s).hearingStatus), ['PAID IN FULL', 'PAID IN FULL']);
    t('proxy: unpaid rows keep their status', m.find(r => r.summons === sum(1)).hearingStatus === 'PAID IN FULL', false);
    t('proxy: requests are batched (<= 10 per request, ~1 probe + 3 chunks)', p.calls.proxy.every(l => l.length <= 10) && p.calls.proxy.length <= 5, true);
    t('proxy: every row was asked about', new Set(p.calls.proxy.flat()).size, 25);
    t('proxy: the paid rows are in the sticky ledger as portal-confirmed', paid.map(s => (JSON.parse(p.win.localStorage.getItem('truckNarcPIFLedger') || '{}')[s] || {}).source), ['portal', 'portal']);
    t('proxy: the fixes are in the Changes log', p.win.__get('appData').changeLog.filter(c => c.type === 'hearing_status' && paid.includes(c.summons)).length, 2);
    t('proxy: progress cleared after a full pass', p.win.localStorage.getItem('truckNarcRGRProgress'), '[]');
    t('proxy: button is usable again', p.$('#btn-really-good-refresh').disabled, false);
  }

  // ---- 5b. Really Good Refresh from the scheduled portal snapshot: instant, no bridge needed ----
  {
    const paid = [sum(3), sum(17)];
    const rows = {};
    for(let i = 1; i <= 20; i++) rows[sum(i).replace(/A$/, '').padStart(10, '0') + (paid.includes(sum(i)) ? '' : '')] = null;
    const snapRows = {};
    for(let i = 1; i <= 20; i++) snapRows[String(sum(i)).padStart(10, '0')] = paid.includes(sum(i)) ? ['PAID IN FULL', 0, ''] : ['HEARING SCHEDULED', 350, ''];
    const snapshot = { generated: new Date(Date.now() - 12 * 60000).toISOString(), count: 20, ok: 20, rows: snapRows };
    const p = makePage({ rows: 25, snapshot });   // 25 rows, snapshot knows 20, no bridge
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 25);
    p.$('#btn-really-good-refresh').click();
    await until(() => p.calls.alerts.length > 0, 10000);
    t('snapshot: summary names the snapshot and its age', /Checked 20 rows against the NYC portal snapshot \(taken 12 min ago\)/.test(p.calls.alerts[0] || ''), true);
    t('snapshot: reports the two paid rows', /2 were actually already resolved/.test(p.calls.alerts[0] || ''), true);
    t('snapshot: rows missing from it are said to wait for the next run', /5 rows aren't in the snapshot yet/.test(p.calls.alerts[0] || ''), true);
    const m = p.win.__get('appData').merged;
    t('snapshot: paid rows now say PAID IN FULL', paid.map(s => m.find(r => r.summons === s).hearingStatus), ['PAID IN FULL', 'PAID IN FULL']);
    t('snapshot: portal-confirmed in the sticky ledger', paid.map(s => (JSON.parse(p.win.localStorage.getItem('truckNarcPIFLedger') || '{}')[s] || {}).source), ['portal', 'portal']);
    t('snapshot: fixes are in the Changes log', m && p.win.__get('appData').changeLog.filter(c => c.type === 'hearing_status' && paid.includes(c.summons)).length, 2);
    t('snapshot: no public proxy or bridge was touched', [p.calls.publicProxy, p.calls.proxy.length], [0, 0]);
    t('snapshot: button is usable again', p.$('#btn-really-good-refresh').disabled, false);
  }

  // ---- 5c. snapshot also updates the Self-Pursue tab's own status ----
  {
    const s1 = sum(40), s2 = sum(41);
    const snapRows = { [s1]: ['PAID IN FULL', 0, ''], [s2]: ['RESCHEDULED', 350, ''] };
    const snapshot = { generated: new Date().toISOString(), count: 2, ok: 2, rows: snapRows };
    const p = makePage({ rows: 5, snapshot });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 5);
    p.win.__get('appData').sp = { sheet: [{ 'Summons Number': s1, 'Company Name': 'SP ONE' }, { 'Summons Number': s2, 'Company Name': 'SP TWO' }], oath: { [s2]: { summons: s2, hearingStatus: 'DOCKETED', hearingResult: '', hearingDate: '', penalty: 350, paidAmount: 0, balanceDue: 350 } } };
    p.$('#btn-really-good-refresh').click();
    await until(() => p.calls.alerts.length > 0, 10000);
    const o = p.win.__get('appData').sp.oath;
    t('self-pursue snapshot: summary mentions the cases', /Self-pursue: 2 cases checked, 2 changed/.test(p.calls.alerts[0] || ''), true);
    t('self-pursue snapshot: a case not in OATH yet gets the portal status', o[s1].hearingStatus, 'PAID IN FULL');
    t('self-pursue snapshot: an existing OATH entry is updated, keeping its amounts', [o[s2].hearingStatus, o[s2].penalty], ['RESCHEDULED', 350]);
    t('self-pursue snapshot: paid case is in the sticky ledger as portal-confirmed', (JSON.parse(p.win.localStorage.getItem('truckNarcPIFLedger') || '{}')[s1] || {}).source, 'portal');
  }

  // ---- 6. a mistyped proxy URL is reported as such ----
  {
    const p = makePage({ rows: 5, proxy: true });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 5);
    p.win.fetch = () => Promise.reject(new Error('Failed to fetch'));
    p.$('#btn-really-good-refresh').click();
    await until(() => p.calls.alerts.length > 0, 10000);
    t('bad proxy URL: message points at the Settings field', /Settings/.test(p.calls.alerts[0] || '') && /\/exec/.test(p.calls.alerts[0] || ''), true);
  }

  console.log(fails ? `\n${fails} FAILURES` : '\nRGRCHECK PASSED');
  process.exit(fails ? 1 : 0);
})();
