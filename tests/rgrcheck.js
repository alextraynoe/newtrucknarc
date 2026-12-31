// Refresh robustness + Really Good Refresh: drives the real page in jsdom.
//  - a hung / slow NYC bulk dataset must never leave the page stuck on "refreshing…" with the
//    Refresh button disabled (found 11/6/2026: no timeout, batches strictly sequential)
//  - Really Good Refresh through the Apps Script portal proxy, and a clear message when there is no
//    working bridge (corsproxy.io started requiring an API key; the other public proxies time out)
//  - every summons number shown in the app is a link to the ticket finder
const fs = require('fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync('site/app.html', 'utf8');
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

function makePage({ rows, socrata = 'ok', proxy = false, portalPaid = [], bridge = 'array', timerScale = 1, snapshot = null }){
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
      if(bridge === 'dead') return Promise.resolve({ ok: true, text: async () => '<html>Error Script function not found: doGet</html>' });
      const out = {};
      for(const sm of list){
        const paidNow = portalPaid.includes(sm);
        out[sm] = bridge === 'html' ? portalHTML(paidNow ? 'PAID IN FULL' : 'HEARING SCHEDULED', paidNow ? '0.00' : '350.00')
                                    : [paidNow ? 'PAID IN FULL' : 'HEARING SCHEDULED', paidNow ? 0 : 350, ''];
      }
      return Promise.resolve({ ok: true, text: async () => JSON.stringify(out) });
    }
    if(url.includes('a820-ecbticketfinder') || url.includes('corsproxy.io') || url.includes('codetabs') || url.includes('allorigins')){
      calls.publicProxy++;   // the app must never call these any more
      return Promise.resolve({ ok: false, status: 401, text: async () => '' });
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

  // ---- 4. Really Good Refresh with the bridge off and no snapshot: says so, touches nothing, button comes back ----
  {
    const p = makePage({ rows: 40 });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 40);
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    t('no bridge, no snapshot: says nothing could be checked', /Nothing could be checked/.test(p.calls.alerts[0] || ''), true);
    t('no bridge, no snapshot: points at Settings → Portal proxy', /Portal proxy/.test(p.calls.alerts[0] || ''), true);
    t('the dead public proxies are never called', p.calls.publicProxy, 0);
    t('no bridge: button is usable again', p.$('#btn-refresh').disabled, false);
  }

  // ---- 5. through the live bridge: batched (<=40), only white rows, finds the paid ones, updates everything ----
  {
    const paid = [sum(3), sum(17)];
    const p = makePage({ rows: 90, proxy: true, portalPaid: paid });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 90);
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    t('bridge: summary says live and how many', /Checked 90 of 90 summonses against the live NYC portal/.test(p.calls.alerts[0] || ''), true);
    t('bridge: reports the two paid rows', /2 rows were actually already resolved/.test(p.calls.alerts[0] || ''), true);
    const m = p.win.__get('appData').merged;
    t('bridge: paid rows now say PAID IN FULL', paid.map(s => m.find(r => r.summons === s).hearingStatus), ['PAID IN FULL', 'PAID IN FULL']);
    t('bridge: unpaid rows keep their status', m.find(r => r.summons === sum(1)).hearingStatus === 'PAID IN FULL', false);
    t('bridge: requests are batched at 40 (3 requests for 90 rows)', [p.calls.proxy.length, p.calls.proxy.every(l => l.length <= 40)], [3, true]);
    t('bridge: every row was asked about exactly once', [new Set(p.calls.proxy.flat()).size, p.calls.proxy.flat().length], [90, 90]);
    t('bridge: paid rows are in the sticky ledger as portal-confirmed', paid.map(s => (JSON.parse(p.win.localStorage.getItem('truckNarcPIFLedger') || '{}')[s] || {}).source), ['portal', 'portal']);
    t('bridge: the fixes are in the Changes log', p.win.__get('appData').changeLog.filter(c => c.type === 'hearing_status' && paid.includes(c.summons)).length, 2);
    t('bridge: no old resumable-progress key is written', p.win.localStorage.getItem('truckNarcRGRProgress'), null);
    t('bridge: button is usable again', p.$('#btn-refresh').disabled, false);
  }

  // ---- 5a. an old bridge deployment that still returns raw page HTML keeps working ----
  {
    const paid = [sum(2)];
    const p = makePage({ rows: 6, proxy: true, portalPaid: paid, bridge: 'html' });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 6);
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    t('old html bridge: paid row found', p.win.__get('appData').merged.find(r => r.summons === sum(2)).hearingStatus, 'PAID IN FULL');
  }

  // ---- 5b. the snapshot alone (bridge off): instant, applied before the page's own button even runs ----
  {
    const paid = [sum(3), sum(17)];
    const snapRows = {};
    for(let i = 1; i <= 20; i++) snapRows[String(sum(i)).padStart(10, '0')] = paid.includes(sum(i)) ? ['PAID IN FULL', 0, ''] : ['HEARING SCHEDULED', 350, ''];
    const snapshot = { generated: new Date(Date.now() - 12 * 60000).toISOString(), count: 20, ok: 20, rows: snapRows };
    const p = makePage({ rows: 25, snapshot });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 25);
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    t('snapshot: summary names the snapshot and its age', /Applied the snapshot from 12 min ago/.test(p.calls.alerts[0] || ''), true);
    t('snapshot: paid rows were fixed by the page load itself, before the button', /0 rows were actually already resolved/.test(p.calls.alerts[0] || ''), true);
    const m = p.win.__get('appData').merged;
    t('snapshot: paid rows now say PAID IN FULL', paid.map(s => m.find(r => r.summons === s).hearingStatus), ['PAID IN FULL', 'PAID IN FULL']);
    t('snapshot: portal-confirmed in the sticky ledger', paid.map(s => (JSON.parse(p.win.localStorage.getItem('truckNarcPIFLedger') || '{}')[s] || {}).source), ['portal', 'portal']);
    t('snapshot: button is usable again', p.$('#btn-refresh').disabled, false);
  }

  // ---- 5b2. the portal's hearing date reaches the row: a RESCHEDULED ticket's NEW date (NYC's bulk data and the sheet lag it) ----
  {
    const s5 = sum(5), s6 = sum(6);
    const snapshot = { generated: new Date().toISOString(), count: 2, ok: 2, rows: { [String(s5).padStart(10, '0')]: ['RESCHEDULED', null, '', '2027-02-09'], [String(s6).padStart(10, '0')]: ['HEARING SCHEDULED', null, '', ''] } };
    const p = makePage({ rows: 8, snapshot });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 8);
    const m = p.win.__get('appData').merged;
    const r5 = m.find(r => r.summons === s5), r6 = m.find(r => r.summons === s6);
    t('portal hearing date: a RESCHEDULED row shows the portal\'s new date', [r5.hearingStatus, r5.hearingDate], ['RESCHEDULED', '2/9/2027']);
    t('portal hearing date: a row whose portal answer has no date keeps the sheet\'s', r6.hearingDate !== '2/9/2027', true);
    // status already RESCHEDULED, portal moves the date again: the date alone updates (and is logged)
    const apply = (noLog) => p.win.__get('applyPortalDetail')(m.find(r => r.summons === s5), { status: 'RESCHEDULED', balanceDue: null, hearingResult: '', hearingDate: '2027-03-01' }, p.win.__get('loadPIFLedger')(), true, noLog);
    await apply(false);
    t('portal hearing date: a date-only move is applied', m.find(r => r.summons === s5).hearingDate, '3/1/2027');
    t('portal hearing date: and logged as a hearing_date change', p.win.__get('appData').changeLog.some(c => c.summons === s5 && c.type === 'hearing_date' && c.after === '3/1/2027'), true);
    t('portal hearing date: the same date again changes nothing', await apply(true), false);
  }

  // ---- 5c. the snapshot / live check also update the Self-Pursue tab's own status ----
  {
    const s1 = sum(40), s2 = sum(41);
    const snapshot = { generated: new Date().toISOString(), count: 2, ok: 2, rows: { [s1]: ['PAID IN FULL', 0, ''], [s2]: ['RESCHEDULED', 350, '', '2027-02-09'] } };
    const p = makePage({ rows: 5, snapshot });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 5);
    p.win.__get('appData').sp = { sheet: [{ 'Summons Number': s1, 'Company Name': 'SP ONE' }, { 'Summons Number': s2, 'Company Name': 'SP TWO' }], oath: { [s2]: { summons: s2, hearingStatus: 'DOCKETED', hearingResult: '', hearingDate: '', penalty: 350, paidAmount: 0, balanceDue: 350 } } };
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    const o = p.win.__get('appData').sp.oath;
    t('self-pursue snapshot: summary mentions the cases', /Self-pursue: 2 cases, 2 changed/.test(p.calls.alerts[0] || ''), true);
    t('self-pursue snapshot: a case not in OATH yet gets the portal status', o[s1].hearingStatus, 'PAID IN FULL');
    t('self-pursue snapshot: an existing OATH entry is updated, keeping its amounts', [o[s2].hearingStatus, o[s2].penalty], ['RESCHEDULED', 350]);
    t('self-pursue snapshot: a RESCHEDULED case takes the portal\'s new hearing date and drops the stale time', [o[s2].hearingDate, o[s2].hearingTime || ''], ['2027-02-09', '']);
    t('self-pursue snapshot: paid case is in the sticky ledger as portal-confirmed', (JSON.parse(p.win.localStorage.getItem('truckNarcPIFLedger') || '{}')[s1] || {}).source, 'portal');
  }
  {
    const s1 = sum(50);
    const p = makePage({ rows: 5, proxy: true, portalPaid: [s1] });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 5);
    p.win.__get('appData').sp = { sheet: [{ 'Summons Number': s1, 'Company Name': 'SP LIVE' }], oath: {} };
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    t('self-pursue live: bridge was asked about the case', p.calls.proxy.flat().includes(s1), true);
    t('self-pursue live: case now PAID IN FULL', p.win.__get('appData').sp.oath[s1].hearingStatus, 'PAID IN FULL');
  }

  // ---- 6. a dead / undeployed bridge is reported plainly, and the snapshot result is kept ----
  {
    const paid = [sum(3)];
    const snapRows = { [String(sum(3)).padStart(10, '0')]: ['PAID IN FULL', 0, ''] };
    const p = makePage({ rows: 5, proxy: true, bridge: 'dead', snapshot: { generated: new Date().toISOString(), count: 1, ok: 1, rows: snapRows } });
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === 5);
    p.win.eval('runReallyGoodRefresh()');
    await until(() => p.calls.alerts.length > 0, 10000);
    t('dead bridge: message says the live check is unavailable and how to fix it', /live portal check is not available/.test(p.calls.alerts[0] || '') && /New version/.test(p.calls.alerts[0] || ''), true);
    t('dead bridge: the snapshot result is still applied', p.win.__get('appData').merged.find(r => r.summons === sum(3)).hearingStatus, 'PAID IN FULL');
    t('dead bridge: button is usable again', p.$('#btn-refresh').disabled, false);
  }

  console.log(fails ? `\n${fails} FAILURES` : '\nRGRCHECK PASSED');
  process.exit(fails ? 1 : 0);
})();
