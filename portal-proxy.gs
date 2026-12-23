/*  TRUCKNARC portal proxy — lets ⚡ Really Good Refresh read the NYC ticket portal LIVE.

    Why: the portal (a820-ecbticketfinder.nyc.gov) sends no CORS headers, so a web page can't read it
    directly. This tiny proxy runs under YOUR Google account for free, fetches up to 40 summonses in
    parallel, and returns just the parsed status: { "0223137173": ["PAID IN FULL", 0, ""], ... }
    (null = the portal has no record / couldn't be read).

    Setup (once). If you already have a deployment whose URL is baked into the app, DON'T make a new one —
    open the project, replace the code with this file, then Deploy → Manage deployments → pencil (edit) →
    Version: "New version" → Deploy. The /exec URL stays the same. (It answered "Script function not
    found: doGet" twice because the deployment was older than the pasted code.)

    First-time setup: script.google.com → New project → paste this file → Deploy → New deployment → Web app,
    Execute as: Me, Who has access: Anyone → copy the /exec URL into TRUCKNARC → Settings → "Portal proxy".

    It only ever fetches ticket-finder pages for summons numbers (never any other site), so it can't be
    used as an open proxy. */

var PORTAL = 'https://a820-ecbticketfinder.nyc.gov/getViolationbyID.action'
           + '?searchViolationObject.searchType=violationNumber&searchViolationObject.violationNo=';

function parse_(html){
  if(/No Record Available/i.test(html)) return null;
  var st = html.match(/Status of Summons\/Notice:[\s\S]{0,40}?<td>\s*([A-Z][A-Z \/]*)/i);
  if(!st) return null;
  var bal = html.match(/Balance Due:[\s\S]{0,60}?<td>\s*([\d,.]+)/i);
  var res = html.match(/Hearing Result:[\s\S]{0,40}?<td[^>]*>\s*([^<]*)<\/td>/i);
  // 4th value: the portal's current Hearing Date as YYYY-MM-DD ('' if none). A RESCHEDULED case shows its NEW date here.
  var hd = html.match(/Hearing Date:\s*<\/td>\s*<td[^>]*>\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  return [st[1].replace(/\s+$/, ''), bal ? parseFloat(bal[1].replace(/,/g, '')) : null, res ? res[1].replace(/^\s+|\s+$/g, '') : '', hd ? hd[3] + '-' + hd[1] + '-' + hd[2] : ''];
}

function doGet(e){
  var raw = String((e && e.parameter && e.parameter.s) || '');
  var list = raw.split(',').map(function(x){ return x.trim().toUpperCase(); })
                .filter(function(x){ return /^[0-9A-Z]{9,10}$/.test(x); })   // 000975331M, 0223137173, 223137173
                .slice(0, 40);
  var out = {};
  if(list.length){
    var resps = UrlFetchApp.fetchAll(list.map(function(sm){
      return { url: PORTAL + encodeURIComponent(sm), muteHttpExceptions: true };
    }));
    resps.forEach(function(r, i){
      out[list[i]] = r.getResponseCode() === 200 ? parse_(r.getContentText()) : null;
    });
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}


/*  ───── GMAIL DRAFTS (added 12/15/2026) — the Export-for-Email "Create the Gmail drafts" button ─────
    Builds ONE draft per call in the Gmail account this script runs as, with each summons' DEP email
    ("NOV Generated - <complaint #>") attached as a PDF (or, for self-pursued, the summons image PDF).
    DRAFTS ONLY — it never sends anything. The PDF is a re-render of the email (Gmail-style header + the real
    message body), not Chrome's print of the Gmail page.

    One-time setup: Project Settings (gear) → Script properties → add DRAFT_TOKEN = any long random string, then
    paste the same string into TRUCKNARC → Settings → "Draft token". Then Deploy → Manage deployments → pencil →
    Version: New version → Deploy (the first run asks you to approve Gmail access). Without the token the script
    refuses, since the /exec URL is public. */

function gmailPdf_(msg, complaint){
  var esc = function(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var me = Session.getActiveUser().getEmail();
  var when = Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), 'EEE, MMM d, yyyy \'at\' h:mm a');
  var subj = msg.getSubject();
  var html = '<html><body style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#222;margin:30px;">'
    + '<table width="100%"><tr><td style="font-size:26px;color:#5f6368;"><b style="color:#ea4335;">M</b> Gmail</td>'
    + '<td align="right"><b>' + esc(me) + '</b></td></tr></table><hr style="border:0;border-top:1px solid #ccc;">'
    + '<h2 style="margin:8px 0 2px;">' + esc(subj) + '</h2><div>1 message</div><hr style="border:0;border-top:1px solid #ccc;">'
    + '<table width="100%"><tr><td><b>' + esc(msg.getFrom().replace(/<.*/, '')) + '</b> &lt;' + esc((msg.getFrom().match(/<([^>]*)>/) || [0, msg.getFrom()])[1]) + '&gt;</td>'
    + '<td align="right">' + esc(when) + '</td></tr></table><div>To: ' + esc(msg.getTo()) + '</div>'
    + '<div style="margin:18px 0 0 14px;">' + msg.getBody() + '</div></body></html>';
  return Utilities.newBlob(html, 'text/html', 'x.html').getAs('application/pdf').setName('NOV Generated - ' + complaint + '.pdf');
}

function findNov_(complaint, summons){
  var qs = [];
  if(complaint) qs.push('subject:"NOV Generated - ' + complaint + '"');
  if(summons) qs.push('from:DEPCRMSender "' + summons + '"');
  for(var i = 0; i < qs.length; i++){
    var th = GmailApp.search(qs[i], 0, 1);
    if(th.length){ var ms = th[0].getMessages(); return ms[0]; }
  }
  return null;
}

function doPost(e){
  var out = function(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };
  try{
    var req = JSON.parse(e.postData.contents);
    var tok = PropertiesService.getScriptProperties().getProperty('DRAFT_TOKEN');
    if(!tok || req.token !== tok) return out({ ok: false, error: 'bad or missing token (set DRAFT_TOKEN in Script properties and in TRUCKNARC Settings)' });
    if(req.action === 'sync-state') return out(syncState_());
    if(req.action === 'sync-apply') return out(syncApply_(req));
    var d = req.draft, files = [], missing = [];
    (d.items || []).forEach(function(it){
      try{
        if(it.image){
          var r = UrlFetchApp.fetch(it.image, { muteHttpExceptions: true });
          var ct = String(r.getHeaders()['Content-Type'] || '');
          if(r.getResponseCode() === 200 && /pdf/i.test(ct)) files.push(r.getBlob().setName(it.summons + '.pdf'));
          else missing.push(it.summons + ' (summons image not available)');
        } else {
          var m = findNov_(it.complaint, it.summons);
          if(m) files.push(gmailPdf_(m, it.complaint || it.summons)); else missing.push(it.summons + ' (no DEP email found)');
        }
      }catch(err){ missing.push(it.summons + ' (' + err + ')'); }
    });
    GmailApp.createDraft(d.to, d.subject, d.body, { attachments: files });
    return out({ ok: true, attached: files.length, missing: missing });
  }catch(err){ return out({ ok: false, error: String(err) }); }
}


/* ---------- nycidling -> ATNYC tab sync (called by the TRUCKNARC Sync Chrome extension, same DRAFT_TOKEN) ----------
   The extension reads your complaints from nycidling while you're signed in, asks 'sync-state' what the sheet already has,
   and sends back only new complaints ('adds') and small fixes to existing rows ('updates': status moving forward, the summons number
   arriving, the hearing date; a row exported as Draft is filled in completely). Nothing else on an existing row is ever edited, and
   a Status you set by hand (Disqualified, Citizen to Pursue, Voided...) is left alone — the extension only moves Draft / Submitted /
   NOV Sent to OATH forward. Columns are found by header text, so reordering them is fine. */
var MASTER_ID = '1lNBkLryU_rbgADz3sy-UErU5eodamRgD4NnytiIQges';
var ATNYC_GID = 161715193;
var SYNC_DATE_COLS = { 'Date Submitted': 1, 'Hearing Date': 1, 'From': 1, 'To': 1 };
var SYNC_TEXT_COLS = { 'Summons Number': 1, 'License Plate': 1, 'Company Zip': 1, 'Complaint Number': 1 };
var SYNC_NUM_COLS = { 'Latitude': 1, 'Longitude': 1 };
var SYNC_FMT = 'yyyy-MM-dd, h:mm:ss a';

function syncSheet_(){
  var sh = SpreadsheetApp.openById(MASTER_ID).getSheets().filter(function(x){ return x.getSheetId() === ATNYC_GID; })[0];
  if(!sh) throw new Error('ATNYC tab (gid ' + ATNYC_GID + ') not found');
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function(h){ return String(h).replace(/^\s+|\s+$/g, ''); });
  var col = {}; head.forEach(function(h, i){ col[h] = i + 1; });
  ['Complaint Number', 'Status', 'Summons Number', 'Hearing Date'].forEach(function(h){ if(!col[h]) throw new Error('column "' + h + '" missing on the ATNYC tab'); });
  return { sh: sh, head: head, col: col };
}
function syncLocal_(v){ return v instanceof Date ? Utilities.formatDate(v, 'America/New_York', SYNC_FMT) : String(v == null ? '' : v); }
function syncParse_(str){ return Utilities.parseDate(str, 'America/New_York', SYNC_FMT); }

function syncState_(){
  var S = syncSheet_(), n = S.sh.getLastRow();
  if(n < 2) return { ok: true, state: {}, rows: 0, nextId: 1 };
  var w = S.sh.getLastColumn(), vals = S.sh.getRange(2, 1, n - 1, w).getValues();
  var cC = S.col['Complaint Number'] - 1, cS = S.col['Status'] - 1, cU = S.col['Summons Number'] - 1, cH = S.col['Hearing Date'] - 1, cI = S.col['ID'] ? S.col['ID'] - 1 : -1;
  var state = {}, maxId = 0;
  vals.forEach(function(r){
    var k = String(r[cC]).replace(/^\s+|\s+$/g, ''); if(!k) return;
    state[k] = [String(r[cS]), String(r[cU]), syncLocal_(r[cH])];
    if(cI >= 0 && typeof r[cI] === 'number' && r[cI] > maxId) maxId = r[cI];
  });
  return { ok: true, state: state, rows: n - 1, nextId: maxId + 1 };
}

function syncApply_(req){
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try{
    var S = syncSheet_(), sh = S.sh, added = 0, updated = 0, skipped = 0;
    var cur = syncState_(), have = cur.state, nextId = cur.nextId;
    // updates first (rows keep their positions)
    var rowOf = {}; var ids = sh.getRange(2, S.col['Complaint Number'], Math.max(sh.getLastRow() - 1, 1), 1).getValues();
    ids.forEach(function(r, i){ rowOf[String(r[0]).replace(/^\s+|\s+$/g, '')] = i + 2; });
    (req.updates || []).forEach(function(u){
      var row = rowOf[u.complaint]; if(!row){ skipped++; return; }
      Object.keys(u.fields).forEach(function(h){
        var c = S.col[h]; if(!c) return; var v = u.fields[h], cell = sh.getRange(row, c);
        if(SYNC_DATE_COLS[h]) { if(v) cell.setValue(syncParse_(v)); }
        else if(SYNC_NUM_COLS[h]) { if(v !== '') cell.setValue(parseFloat(v)); }
        else { if(SYNC_TEXT_COLS[h]) cell.setNumberFormat('@'); cell.setValue(v); }
      });
      updated++;
    });
    // new complaints, appended in the order given (oldest first)
    var fresh = (req.adds || []).filter(function(a){ if(have[a['Complaint Number']] || rowOf[a['Complaint Number']]){ skipped++; return false; } return true; });
    if(fresh.length){
      var start = sh.getLastRow() + 1, w = S.head.length;
      var grid = fresh.map(function(a, i){
        return S.head.map(function(h){
          if(h === 'ID') return nextId + i;
          var v = a[h]; if(v == null || v === '') return '';
          if(SYNC_DATE_COLS[h]) return syncParse_(v);
          if(SYNC_NUM_COLS[h]) return parseFloat(v);
          return v;
        });
      });
      S.head.forEach(function(h, i){ if(SYNC_TEXT_COLS[h]) sh.getRange(start, i + 1, fresh.length, 1).setNumberFormat('@'); });
      sh.getRange(start, 1, fresh.length, w).setValues(grid);
      added = fresh.length;
    }
    SpreadsheetApp.flush();
    return { ok: true, added: added, updated: updated, skipped: skipped };
  } finally { lock.releaseLock(); }
}

/* ---------- keep the portal snapshot current (a real timer instead of GitHub's unreliable cron) ----------
   GitHub's own every-30-minutes schedule has been running every 3-10 hours. Google's timers are punctual, so this asks GitHub to run the
   "portal-snapshot" workflow (.github/workflows/portal.yml, which reads every unresolved summons off the portal and publishes
   portal.json) every 15 minutes. GitHub still does the reading (2,000+ fetches would blow Apps Script's daily quota).

   One-time setup:
   1. github.com → Settings → Developer settings → Fine-grained tokens → Generate new token. Repository access: ONLY
      alextraynoe/newtrucknarc. Permissions → Repository → Actions: Read and write (nothing else). Expiry: up to a year.
   2. This project → Project Settings (gear) → Script properties → add GH_TOKEN = that token. (Never paste it into code or the repo.)
   3. Pick `installSnapshotTrigger` in the function dropdown above the editor → Run (approve the permissions once).
   To stop it: run `removeSnapshotTrigger`. To test without waiting: run `triggerSnapshot` and check the repo's Actions tab.
   Run `snapshotStatus` any time to see the token works and how old the published snapshot is. */
var SNAP_REPO = 'alextraynoe/newtrucknarc';
var SNAP_WORKFLOW = 'portal.yml';
var SNAP_EVERY_MIN = 15;   // Apps Script allows 1, 5, 10, 15 or 30

function triggerSnapshot(){
  var tok = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  if(!tok){ console.error('GH_TOKEN is not set in Script properties'); return 'no token'; }
  var r = UrlFetchApp.fetch('https://api.github.com/repos/' + SNAP_REPO + '/actions/workflows/' + SNAP_WORKFLOW + '/dispatches', {
    method: 'post', muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    payload: JSON.stringify({ ref: 'main' })
  });
  var code = r.getResponseCode();   // 204 = started
  if(code !== 204) console.error('GitHub answered ' + code + ': ' + r.getContentText().slice(0, 300));
  return code;
}

function installSnapshotTrigger(){
  removeSnapshotTrigger();
  ScriptApp.newTrigger('triggerSnapshot').timeBased().everyMinutes(SNAP_EVERY_MIN).create();
  console.log('Installed: portal snapshot requested every ' + SNAP_EVERY_MIN + ' minutes. Testing once now → ' + triggerSnapshot());
}

function removeSnapshotTrigger(){
  ScriptApp.getProjectTriggers().forEach(function(t){ if(t.getHandlerFunction() === 'triggerSnapshot') ScriptApp.deleteTrigger(t); });
}

function snapshotStatus(){
  var r = UrlFetchApp.fetch('https://raw.githubusercontent.com/' + SNAP_REPO + '/portal-data/portal.json?t=' + Date.now(), { muteHttpExceptions: true });
  var j = JSON.parse(r.getContentText());
  var ageMin = Math.round((Date.now() - new Date(j.generated).getTime()) / 60000);
  var triggers = ScriptApp.getProjectTriggers().filter(function(t){ return t.getHandlerFunction() === 'triggerSnapshot'; }).length;
  var msg = 'Snapshot generated ' + j.generated + ' (' + ageMin + ' min ago), ' + j.ok + '/' + j.count + ' summonses; timers installed: ' + triggers +
            '; GH_TOKEN set: ' + !!PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  console.log(msg); return msg;
}
