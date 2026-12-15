// Company Tiers tab (now company scores; the old S-D tiers were removed): drives the real page in jsdom with a faked NYC OATH open-data endpoint.
//  - nothing is pulled from NYC until the tab is opened (never on the load path)
//  - 3 grouped + 3 total queries (one per violation year), merged; a flaky request is retried once
//  - a hung / failing NYC leaves the page usable, says so, and the Refresh button comes back
//  - tiers, name rollups (30-char truncation, spellings), your-filings join, filters, sorting
const fs = require('fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync('index.html', 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

let fails = 0;
const t = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if(!ok){ fails++; console.log('FAIL', name, '| got:', JSON.stringify(got), '| want:', JSON.stringify(want)); } else console.log('ok  ', name); };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000){ const t0 = Date.now(); while(Date.now() - t0 < ms){ if(fn()) return true; await wait(25); } return false; }

// Your filings: (company, count)
const MINE = [['Amazon Logistics', 3], ['Consolidated Edison Co of NY', 2], ['Go New York Tours', 1], ['Tiny One-Off LLC', 1], ['Unknown', 1], ['Action Carting Environmental Services', 1]];
const header = 'Complaint Number,Company Name,Status,Date Submitted,Summons Number,Hearing Date,total_violation_amount,hearing_status';
function masterCSV(){
  const rows = [header]; let i = 0;
  for(const [name, n] of MINE) for(let k = 0; k < n; k++){ i++; rows.push(`2026-${String(i).padStart(6,'0')},${name},NOV Sent to OATH,7/20/2026 10:15,${String(100000000 + i).padStart(9,'0')}A,9/1/2026,350,HEARING SCHEDULED`); }
  return rows.join('\n');
}

// NYC fixture, split across the three years 30/40/30. Citywide: 10,000 tickets, $4M of paid penalties -> mean $100/summons.
const NYC = [
  { name:'AMAZON LOGISTICS INC', n:1000, pen:1200000, paid:990, dism:0, dflt:0, third:500, second:50 },           // $292 -> S
  { name:'CONSOLIDATED EDISON OF NEW YOR', n:300, pen:160000, paid:280, dism:0, dflt:5, third:100, second:20 },   // + CON EDISON -> $128 -> A
  { name:'CON EDISON', n:200, pen:100000, paid:190, dism:2, dflt:3, third:60, second:20 },
  { name:'MIDDLE CO LLC', n:400, pen:160000, paid:260, dism:10, dflt:40, third:0, second:0 },                   // $100 -> B
  { name:'WEAK TRUCKING', n:200, pen:40000, paid:30, dism:50, dflt:90, third:0, second:0 },                      // $58 -> C
  { name:'GO NEW YORK TOURS INC', n:300, pen:0, paid:0, dism:100, dflt:50, third:0, second:0 },                  // $12 -> D
  { name:'SMALL CO', n:30, pen:300000, paid:30, dism:0, dflt:0, third:0, second:0 },                            // unrated
  { name:'ACTION CARTING ENVIRONMENTAL S', n:414, pen:206000, paid:400, dism:0, dflt:1, third:100, second:20 }   // NYC's 30-char truncation
];
const SPLIT = { 2022: 0.3, 2023: 0.4, 2024: 0.3 };

const SCORES = { generated: '2026-11-26', bands: [20, 35, 55, 75, 95, 120, 150, 190, 240], noRecordEV: 100, dqBase: 0.063, companies: {
  AMAZON: [10, 300, 'high', 4, 'trucking logistics · NYC idling: 1,000 tickets', 329, 113.6, 1000, 0.99],
  CONEDISON: [7, 128, 'high', 3, 'utility gov · NYC idling: 500 tickets', 140, 110, 500, 0.98],
  GOTOUR: [1, 10, 'high', 5, 'bus limo · NYC idling: 300 tickets', 12, 100, 300, 0.07],
  ACTIONCARTINGENVIRONMENTAL: [6, 121, 'medium', 3, 'waste env', 130, 100, 414, 0.97]
} };
let NYCFILE = null;
function makePage({ nyc = 'ok', failTimes = 0, timerScale = 1, snapshot = false, snapshotAgeDays = 0, scores = false } = {}){
  const calls = { grouped: 0, total: 0, other: 0, years: [], inFlight: 0, maxInFlight: 0 };
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost:8765/index.html', pretendToBeVisual: true });
  const win = dom.window;
  const realSetTimeout = setTimeout;
  if(timerScale !== 1) win.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, Math.max(1, Math.round((ms || 0) * timerScale)), ...a);
  const failed = new Map();
  win.fetch = (url, opts) => {
    url = String(url);
    if(url.includes('data.cityofnewyork.us')){
      const dec = decodeURIComponent(url);
      const isGrouped = dec.includes('$group=respondent_last_name');
      const isTotal = dec.includes('$select=count(*) as n,sum(case') && !isGrouped;
      if(!isGrouped && !isTotal){ calls.other++; return Promise.resolve({ ok: true, json: async () => [] }); }   // the ticket_number enrichment lookups
      if(isGrouped) calls.grouped++; else calls.total++;
      const year = +(dec.match(/violation_date between '(\d{4})-/) || [])[1];
      calls.years.push(year);
      if(nyc === 'hang') return new Promise((_, rej) => { if(opts && opts.signal) opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
      if(nyc === '503') return Promise.resolve({ ok: false, status: 503, json: async () => ({}) });
      if(failTimes && (failed.get(dec) || 0) < failTimes){ failed.set(dec, (failed.get(dec) || 0) + 1); return Promise.resolve({ ok: false, status: 503, json: async () => ({}) }); }
      calls.inFlight++; calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
      const w = SPLIT[year];
      const body = isGrouped
        ? NYC.map(r => ({ respondent_last_name: r.name, n: String(Math.round(r.n * w)), pen: String(Math.round(r.pen * w)), paid: String(Math.round(r.paid * w)), dism: String(Math.round(r.dism * w)), dflt: String(Math.round(r.dflt * w)), third: String(Math.round(r.third * w)), second: String(Math.round(r.second * w)) })).concat([{ respondent_last_name: '', n: '10', pen: '0', paid: '0', dism: '0', dflt: '0', third: '0', second: '0' }])
        : [{ n: String(Math.round(10000 * w)), pen: String(Math.round(4000000 * w)) }];
      return new Promise(res => realSetTimeout(() => { calls.inFlight--; res({ ok: true, json: async () => body }); }, 20));
    }
    if(url.includes('company_nyc.json')) return NYCFILE ? Promise.resolve({ ok: true, json: async () => NYCFILE }) : Promise.resolve({ ok: false, status: 404 });
    if(url.includes('company_scores.json')) return scores ? Promise.resolve({ ok: true, json: async () => SCORES }) : Promise.resolve({ ok: false, status: 404 });
    let b = '';
    if(url.includes('gid=161715193')) b = masterCSV();
    else if(url.includes('gid=1809279047') || url.includes('gid=1576428771')) b = header;
    else if(url.includes('gid=476493654')) b = 'Complaint Number,Disqualification Reason';
    else if(url.includes('gid=879915234')) b = 'Summons Number,Payment Request Email,Dataset:\n';
    else if(url.includes('gid=1900607470')) b = 'Summons #,Paid To Me,Payment Received,Dataset\n';
    else if(url.includes('gid=1766977092')) b = 'Summons Number,Company Name,Hearing Date';
    return Promise.resolve({ ok: true, text: async () => b });
  };
  win.alert = () => {};
  win.scrollTo = () => {};
  win.document.execCommand = () => true;
  win.localStorage.setItem('truckNarcSettings', JSON.stringify({ portalProxy: 'off' }));
  win.eval(script + '\n;window.__get = (n)=>eval(n);');
  // the shipped snapshot would mask the live path, so most tests run without it
  // (top-level `let`s live inside the script's own eval closure, so they're reached through __get)
  if(!snapshot) win.__get('CT_SNAPSHOT = null');
  else if(snapshotAgeDays) win.__get('CT_SNAPSHOT.fetchedAt = Date.now() - ' + snapshotAgeDays + ' * 86400000');
  return { win, calls, $: s => win.document.querySelector(s), $$: s => [...win.document.querySelectorAll(s)] };
}
const total = MINE.reduce((s, [, n]) => s + n, 0);
const ready = p => until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === total);
const rowsOf = p => p.$$('#ct-table tbody tr').map(tr => [...tr.children].map(td => td.textContent.trim()));
const openTab = p => p.$('[data-tab=tiers]').click();

(async function(){
  // ---- 1. nothing is requested until the tab is opened; then 3 grouped + 3 totals, in parallel ----
  {
    const p = makePage();
    await ready(p);
    t('boot: no NYC aggregate query before the tab is opened', [p.calls.grouped, p.calls.total], [0, 0]);
    t('boot: tab shows a nudge, not an error', /No NYC data yet/.test(p.$('#ct-status').textContent) || p.$('#ct-status').textContent === '', true);
    openTab(p);
    await until(() => p.$$('#ct-table tbody tr').length > 0);
    t('open: one grouped + one total query per violation year', [p.calls.grouped, p.calls.total, [...new Set(p.calls.years)].sort()], [3, 3, [2022, 2023, 2024]]);
    t('open: queries run in parallel', p.calls.maxInFlight >= 4, true);
    t('open: status reports the citywide total', /10,000 NYC idling summonses/.test(p.$('#ct-status').textContent), true);
    const rows = rowsOf(p);
    t('table: default view is the 6 rated companies (unrated hidden)', rows.length, 6);
    t('table: ranked best-first — Amazon #1 at the shrunk $292.31', [rows[0][0], rows[0][1], rows[0][2]], ['1', 'AMAZON', '$292.31']);
    t('table: Con Ed spellings merged into one row (500 summonses)', rows.filter(r => r[1] === 'CON EDISON').map(r => r[3]), ['500']);
    t('table: Go New York Tours is worth almost nothing per summons', (rows.find(r => r[1].startsWith('GO NEW YORK')) || [])[2], '$11.76');
    t('table: never-pays company shows 0% paid, high dismissal', (rows.find(r => r[1].startsWith('GO NEW YORK')) || []).slice(4, 7), ['0%', '33%', '17%']);
    t('table: your filings joined by rolled-up name', [(rows.find(r => r[1] === 'AMAZON') || [])[8], (rows.find(r => r[1] === 'CON EDISON') || [])[8]], ['3', '2']);
    t('table: Amazon NYC summonses', (rows.find(r => r[1] === 'AMAZON') || [])[3], '1,000');
    t('table: a full spelling of a 30-char-truncated NYC name joins', (rows.find(r => r[1].startsWith('ACTION CARTING')) || [])[8], '1');
    t('table: companies you never filed on show a dash', (rows.find(r => r[1] === 'WEAK TRUCKING') || [])[8], '—');
    t('table: ...and no payout estimate', (rows.find(r => r[1] === 'WEAK TRUCKING') || [])[10], '—');
    t('no tier cards or tier column any more', [p.$('#ct-stats'), p.$$('#ct-table th').some(th => /^Tier/.test(th.textContent))], [null, false]);

    // fresh cache: re-opening the tab does not hit NYC again
    openTab(p); await wait(150);
    t('cache: re-opening the tab does not refetch', p.calls.grouped, 3);

    // ---- filters ----
    p.$('#ct-mine').checked = true; p.$('#ct-mine').dispatchEvent(new p.win.Event('change'));
    const mineRows = rowsOf(p);
    t('filter: "only companies I\'ve filed on" shows your rated ones plus your unrated one-offs', mineRows.map(r => r[1]).sort(), ['ACTION CARTING ENVIRONMENTAL S', 'AMAZON', 'CON EDISON', 'GO NEW YORK TOURS', 'TINY ONE-OFF']);
    t('filter: the Unknown placeholder is never a company', mineRows.some(r => /UNKNOWN/.test(r[1])), false);
    t('filter: an unrated company shows dashes for NYC columns', (mineRows.find(r => r[1] === 'TINY ONE-OFF') || [])[2], '—');
    p.$('#ct-mine').checked = false; p.$('#ct-mine').dispatchEvent(new p.win.Event('change'));
    p.$('#ct-unrated').checked = true; p.$('#ct-unrated').dispatchEvent(new p.win.Event('change'));
    t('filter: "include unrated" adds NYC\'s small respondents', rowsOf(p).some(r => r[1] === 'SMALL'), true);
    p.$('#ct-unrated').checked = false; p.$('#ct-unrated').dispatchEvent(new p.win.Event('change'));
    p.$('#ct-filter-tier').value = 'b1'; p.$('#ct-filter-tier').dispatchEvent(new p.win.Event('change'));
    t('filter: without a scores file a score filter matches nothing', /Nothing matches/.test(p.$('#ct-table tbody').textContent), true);
    p.$('#ct-filter-tier').value = ''; p.$('#ct-filter-tier').dispatchEvent(new p.win.Event('change'));
    p.$('#ct-search').value = 'edison'; p.$('#ct-search').dispatchEvent(new p.win.Event('input'));
    await wait(300);
    t('filter: search matches company names', rowsOf(p).map(r => r[1]), ['CON EDISON']);
    p.$('#ct-search').value = ''; p.$('#ct-search').dispatchEvent(new p.win.Event('input'));
    await wait(300);

    // ---- sorting ----
    p.$('#ct-table th[data-ct="n"]').click();
    t('sort: by NYC summonses, biggest first', rowsOf(p)[0][1], 'AMAZON');
    p.$('#ct-table th[data-ct="n"]').click();
    t('sort: click again reverses it', rowsOf(p)[0][1], 'WEAK TRUCKING');
    p.$('#ct-table th[data-ct="name"]').click();
    t('sort: by company name A→Z', rowsOf(p).map(r => r[1])[0], 'ACTION CARTING ENVIRONMENTAL S');

    // ---- manual refresh forces a refetch ----
    p.$('#ct-refresh').click();
    await until(() => p.calls.grouped === 6 && !p.$('#ct-refresh').disabled);
    t('refresh: the button re-pulls from NYC', [p.calls.grouped, p.calls.total], [6, 6]);
  }

  // ---- 2. NYC's random 503s: every request is retried, and the tab still loads ----
  {
    const p = makePage({ failTimes: 1, timerScale: 1 / 20 });
    await ready(p);
    openTab(p);
    await until(() => p.$$('#ct-table tbody tr').length > 0);
    t('flaky NYC: each request fails once then succeeds — tab loads', [p.$$('#ct-table tbody tr').length, p.calls.grouped, p.calls.total], [6, 6, 6]);
    t('flaky NYC: no error shown', /Couldn't reach NYC/.test(p.$('#ct-status').textContent), false);
  }
  {
    const p = makePage({ failTimes: 3, timerScale: 1 / 20 });
    await ready(p);
    openTab(p);
    await until(() => p.$$('#ct-table tbody tr').length > 0, 8000);
    t('very flaky NYC: three 503s in a row on every request still loads (4 attempts)', [p.$$('#ct-table tbody tr').length, p.calls.grouped, p.calls.total], [6, 12, 12]);
  }
  {
    const p = makePage({ failTimes: 4, timerScale: 1 / 20 });
    await ready(p);
    openTab(p);
    await until(() => /Couldn't reach NYC/.test(p.$('#ct-status').textContent), 8000);
    t('NYC fails 4 times: gives up after exactly 4 attempts per request', [p.calls.grouped, p.calls.total], [12, 12]);
  }

  // ---- 3. NYC down: a clear message, nothing stuck ----
  {
    const p = makePage({ nyc: '503', timerScale: 1 / 20 });
    await ready(p);
    openTab(p);
    await until(() => /Couldn't reach NYC/.test(p.$('#ct-status').textContent), 8000);
    t('NYC down: message says so (and why)', /Couldn't reach NYC \(HTTP 503\)/.test(p.$('#ct-status').textContent), true);
    t('NYC down: Refresh button is usable again', p.$('#ct-refresh').disabled, false);
    t('NYC down: the rest of the app is untouched', p.win.__get('appData').merged.length, total);
    t('NYC down: opening the tab again does not hammer NYC', (openTab(p), await wait(100), p.calls.grouped), 12);   // 3 years x 4 tries, once
  }

  // ---- 4. NYC hangs: timeout, not forever ----
  {
    const p = makePage({ nyc: 'hang', timerScale: 1 / 300 });
    await ready(p);
    openTab(p);
    const ok = await until(() => /Couldn't reach NYC/.test(p.$('#ct-status').textContent), 8000);
    t('hung NYC: gives up with a message', ok, true);
    t('hung NYC: says it took too long', /too long/.test(p.$('#ct-status').textContent), true);
    t('hung NYC: Refresh button is usable again', p.$('#ct-refresh').disabled, false);
  }

  // ---- 4a. duplicate spellings of one company collapse into a single row ----
  {
    const extra = [['Donnelly Mechanical Corp', 2], ['DONELLY MECHANICAL', 1], ['Donnelly Mechanical Services', 1], ['Amazon Logistics', 1]];
    MINE.push(...extra);
    const n = MINE.reduce((s, [, k]) => s + k, 0);
    const p = makePage();
    await until(() => !p.$('#btn-refresh').disabled && p.win.__get('appData').merged.length === n);
    openTab(p);
    await until(() => p.$$('#ct-table tbody tr').length > 0);
    p.$('#ct-mine').checked = true; p.$('#ct-mine').dispatchEvent(new p.win.Event('change'));
    const rows = rowsOf(p);
    t('dedupe: typo + suffix variants of your company become ONE row', rows.filter(r => /DONNELLY|DONELLY/.test(r[1])).map(r => [r[1], r[8]]), [['DONNELLY MECHANICAL', '4']]);
    t('dedupe: the spelling you use most is the one shown', rows.some(r => r[1] === 'DONELLY MECHANICAL'), false);
    t('dedupe: a variant of a NYC company merges into it (Amazon 3 + 1)', (rows.find(r => r[1] === 'AMAZON') || [])[8], '4');
    MINE.length -= extra.length;
  }

  // ---- 4b. company scores (1-10) for EVERY company you've filed on, including ones with no data ----
  {
    const none = makePage();
    await ready(none); openTab(none);
    await until(() => none.$$('#ct-table tbody tr').length > 0);
    t('scores: without company_scores.json there is no Score column and no score cards', [none.$$('#ct-table th').some(th => /^Score/.test(th.textContent)), none.$$('#ct-score-stats .stat-card').length], [false, 0]);

    const p = makePage({ scores: true });
    await ready(p); openTab(p);
    await until(() => p.$$('#ct-score-stats .stat-card').length === 6);
    const heads = p.$$('#ct-table th').map(th => th.textContent.replace(/[▼▲]/g, '').trim());
    t('scores: Score, Est $/filing and Conf. columns appear after Company', heads.slice(0, 5), ['#', 'Company', 'Score', 'Est $ / filing', 'Conf.']);
    const rows = rowsOf(p);
    t('scores: every company you filed on is listed, not just rated ones (Tiny one-off included, Unknown not)', rows.some(r => r[1] === 'TINY ONE-OFF') && !rows.some(r => /UNKNOWN/.test(r[1])), true);
    t('scores: default sort is est. $ per filing, best first (Amazon 10)', [rows[0][1], rows[0][2]], ['AMAZON', '10']);
    t('scores: file values shown as given', [(rows.find(r => r[1] === 'CON EDISON') || [])[2], (rows.find(r => r[1] === 'CON EDISON') || [])[3]], ['7', '$128.00']);
    const tiny = rows.find(r => r[1] === 'TINY ONE-OFF') || [];
    t('scores: a company with no records still gets an estimate (no-data $100 x (1 - 6.3% DQ)) and says so', [tiny[2], tiny[3], tiny[4]], ['5', '$93.70', 'no records']);
    t('scores: a rated NYC company you never filed on is scored from its NYC record alone', (rows.find(r => r[1] === 'WEAK TRUCKING') || [])[2] > 0, true);
    const cards = p.$$('#ct-score-stats .stat-card').map(c => c.textContent.replace(/\s+/g, ' ').trim());
    t('scores: cards split your filings by score band (8–10: Amazon 3; 6–7: Con Ed 2 + Action Carting 1; 4–5: Tiny 1; 1–3: Go NY 1)', cards.slice(0, 4).map(c => +c.match(/score(\d+)filings/)[1]), [3, 3, 1, 1]);
    t('scores: a "no records found" card counts the unknown-data company', +cards[4].match(/found(\d+)filings/)[1], 1);
    p.$('#ct-filter-tier').value = 'b6'; p.$('#ct-filter-tier').dispatchEvent(new p.win.Event('change'));
    t('scores: filter 6–7 keeps Con Ed and Action Carting only', rowsOf(p).map(r => r[1]).sort(), ['ACTION CARTING ENVIRONMENTAL S', 'CON EDISON']);
    p.$('#ct-filter-tier').value = 'none'; p.$('#ct-filter-tier').dispatchEvent(new p.win.Event('change'));
    t('scores: filter "no records found" keeps your unknown-data company', rowsOf(p).map(r => r[1]), ['TINY ONE-OFF']);
    p.$('#ct-filter-tier').value = ''; p.$('#ct-filter-tier').dispatchEvent(new p.win.Event('change'));
    p.$('#ct-table th[data-ct="name"]').click();
    t('scores: clicking a column header overrides the default score sort', rowsOf(p)[0][1], 'ACTION CARTING ENVIRONMENTAL S');
  }

  // ---- 4c. Calendar: average company score in each day cell (lower right) and per-filing scores in the day popup ----
  {
    const none = makePage();
    await ready(none);
    none.win.__get('calCursor').setFullYear(2026, 6, 15); none.win.__get('renderCalendar')();
    t('calendar: no scores file → no day-value badge', none.$$('#cal-grid .cal-score').length, 0);

    const p = makePage({ scores: true });
    await ready(p);
    await until(() => p.win.__get('ctScores') !== null);   // loaded at boot, not just with the Company Tiers tab
    t('calendar: scores load at boot without opening Company Tiers', p.win.__get('ctScores') !== null, true);
    p.win.__get('calCursor').setFullYear(2026, 6, 15); p.win.__get('renderCalendar')();
    const ev = ps => (1 - 0.063) * ps * 136;                       // 1st offense: 25% of the $544 average paid penalty
    const vals = [[3, 0.99], [2, 0.98], [1, 0.07], [1, 0.97], [2, 0.67]];   // Amazon, Con Ed, Go NY Tours, Action Carting, Tiny + Unknown (no record -> 67%)
    const dayAvg = vals.reduce((a, [n, ps]) => a + n * ev(ps), 0) / vals.reduce((a, [n]) => a + n, 0);
    const cell = p.$('#cal-grid .cal-cell[data-date="2026-07-20"]');
    t('calendar: day cell shows the day value = average expected $ per filing (lower right)', (cell.querySelector('.cal-score') || {}).textContent, '$' + Math.round(dayAvg));
    cell.click();
    const drill = p.$('#cal-drill');
    const dtxt = drill.textContent.replace(/\s+/g, '');
    t('calendar: day popup has a Day Value card', dtxt.includes('DayValue$' + dayAvg.toFixed(2)), true);
    t('calendar: day popup has a Day Mix card (0% repeat, 56% big cos, 22% small/unknown)', dtxt.includes('DayMix0%repeat') && dtxt.includes('56%bigcos') && dtxt.includes('22%small/unknown'), true);
    const badges = [...drill.querySelectorAll('.chg-item .tier')].map(e => e.textContent).sort();
    const fmt = v => '$' + v.toFixed(2);
    t("calendar: day popup shows each filing's own expected $ (company pay share x tier payout)", badges, [fmt(ev(0.99)), fmt(ev(0.99)), fmt(ev(0.99)), fmt(ev(0.98)), fmt(ev(0.98)), fmt(ev(0.07)), fmt(ev(0.97)), fmt(ev(0.67))].sort());
    t('calendar: Place Value panel renders with its tables', /Expected \$ \/ filing/.test(p.$('#cal-place-body').textContent) && /Filings \/ hour/.test(p.$('#cal-place-body').textContent), true);
    t('calendar: the YTD panel is still the very last thing on the tab', p.$$('#tab-calendar .panel').pop().id, 'cal-ytd-panel');
  }

  // ---- 5. built-in snapshot: the tab works instantly with no NYC call at all ----
  {
    const p = makePage({ snapshot: true, snapshotAgeDays: 1 });
    await ready(p);
    openTab(p);
    await until(() => p.$$('#ct-table tbody tr').length > 0);
    t('snapshot: tab populates from the built-in copy without calling NYC', [p.$$('#ct-table tbody tr').length > 100, p.calls.grouped, p.calls.total], [true, 0, 0]);
    t('snapshot: status says it is the built-in copy', /built-in copy from/.test(p.$('#ct-status').textContent), true);
    const rows = rowsOf(p);
    t('snapshot: Amazon is the top-ranked company in the real data', (rows[0] || [])[1], 'AMAZON');
    t('snapshot: Con Ed spellings merged into one row', rows.filter(r => r[1] === 'CON EDISON').length, 1);
    t('snapshot: your filings joined to it', (rows.find(r => r[1] === 'AMAZON') || [])[8], '3');
    t('snapshot: rated companies only by default (every row has a NYC $ figure)', rows.every(r => r[2] !== '—'), true);
  }
  // ---- 5b. the weekly-built file (data/company_nyc.json) wins over a stale built-in copy, and needs no live NYC call ----
  {
    NYCFILE = { fetchedAt: Date.now() - 86400000, years: [2022, 2023, 2024], total: { n: 1000000, pen: 40000000 }, rows: [['ZZFILE TRUCKING CORP', 900, 900000, 800, 10, 20, 30, 40], ['ZZSECOND HAULING CORP', 500, 100000, 300, 10, 20, 0, 0]] };
    const p = makePage({ snapshot: true, snapshotAgeDays: 30 });
    await ready(p);
    openTab(p);
    await until(() => /ZZFILE/.test(p.$('#ct-table').textContent), 5000);
    t('file: the tab shows the data from company_nyc.json', /ZZFILE/.test(p.$('#ct-table').textContent), true);
    t('file: a fresh file means no live NYC requests at all', [p.calls.grouped, p.calls.total], [0, 0]);
    NYCFILE = null;
  }
  // ---- 6. snapshot gone stale + NYC down: still shows the snapshot, with a note ----
  {
    const p = makePage({ snapshot: true, snapshotAgeDays: 30, nyc: '503', timerScale: 1 / 20 });
    await ready(p);
    openTab(p);
    await until(() => /Couldn't reach NYC/.test(p.$('#ct-status').textContent), 8000);
    t('stale snapshot + NYC down: table still shows data', p.$$('#ct-table tbody tr').length > 100, true);
    t('stale snapshot + NYC down: error note names the built-in copy', /showing the built-in copy instead/.test(p.$('#ct-status').textContent), true);
  }
  // ---- 7. stale snapshot + NYC up: refreshed to live data automatically ----
  {
    const p = makePage({ snapshot: true, snapshotAgeDays: 30 });
    await ready(p);
    openTab(p);
    await until(() => p.calls.grouped === 3 && !/built-in/.test(p.$('#ct-status').textContent) && /10,000/.test(p.$('#ct-status').textContent));
    t('stale snapshot + NYC up: live data replaces it', [/10,000 NYC idling summonses/.test(p.$('#ct-status').textContent), /built-in/.test(p.$('#ct-status').textContent)], [true, false]);
  }

  console.log(fails ? `\n${fails} FAILURES` : '\nTIERCHECK PASSED');
  process.exit(fails ? 1 : 0);
})();
