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
  return [st[1].replace(/\s+$/, ''), bal ? parseFloat(bal[1].replace(/,/g, '')) : null, res ? res[1].replace(/^\s+|\s+$/g, '') : ''];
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
