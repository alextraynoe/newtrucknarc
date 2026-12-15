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
