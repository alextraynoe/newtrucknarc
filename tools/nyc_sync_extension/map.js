/* Pure mapping + planning for the nycidling -> master sheet sync. No browser or Chrome APIs in here, so Node can test it
   (tests/synccheck.js). Loaded by content.js in the page and by the tests via vm. */
(function (root) {
  var TZ = 'America/New_York';
  var STATUS = { 753720003: 'Submitted', 753720008: 'NOV Sent to OATH', 753720014: 'Accepted', 753720013: 'Disqualified', 753720015: 'Citizen to Pursue', 2: 'Voided' };
  var BOROUGH = { 753720000: 'Manhattan', 753720001: 'Bronx', 753720002: 'Brooklyn', 753720003: 'Queens', 753720004: 'Staten Island' };
  var IDLING_LOCATION = { 753720000: 'Adjacent to school', 753720001: 'Bus terminal point', 753720002: 'Inside of park', 753720003: '', 753720004: 'Adjacent to park' };   // 003 = none: the export leaves it blank

  /* The sheet's own display: "2026-12-17, 3:58:06 PM" in New York time. */
  var fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  function local(iso) {
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d)) return '';
    var p = {}; fmt.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day + ', ' + p.hour + ':' + p.minute + ':' + p.second + ' ' + String(p.dayPeriod).toUpperCase();
  }
  function statusText(code) { return STATUS[code] || ('Status ' + code); }
  function t(s) { return s == null ? '' : String(s).trim(); }

  /* One complaint (the idling-forms/{id} response) -> the sheet's nycidling columns, keyed by the sheet's header text. */
  function toRow(d) {
    var addr = (t(d.associatedHouseNo) + ' ' + t(d.associatedStreet) + ' ' + t(d.associatedStreet2)).replace(/\s+/g, ' ').trim();
    return {
      'Complaint Number': t(d.name),
      'Company Name': t(d.associatedLastName),
      'Status': statusText(d.statusCode),
      'Date Submitted': local(d.dateSubmitted),
      'Summons Number': t(d.violationNumber),
      'Hearing Date': local(d.hearingDate),
      'License Plate': t(d.licensePlate),
      'License State': t(d.licenseState),
      'Description': t(d.associatedDescription),
      'From': local(d.occurrenceTimeFrom),
      'To': local(d.occurrenceTimeTo),
      'Latitude': t(d.occurrenceLatitude),
      'Longitude': t(d.occurrenceLongitude),
      'Company Address': addr,
      'Company City': t(d.associatedCity),
      'Company State': t(d.associatedState),
      'Company Zip': t(d.associatedZip),
      'Idling Location': d.idlingLocation == null ? '' : (d.idlingLocation in IDLING_LOCATION ? IDLING_LOCATION[d.idlingLocation] : ('Location ' + d.idlingLocation)),
      'School or Park Name': t(d.schoolName),
      'Place of Occurrence': t(d.occurrencePlace),
      'Borough of Occurrence': BOROUGH[d.occurrenceBorough] || '',
      'Direct Link': 'https://nycidling.azurewebsites.net/citizen-complaint/' + d.id,
      'Complaint Type': d.complaintType === 753720000 ? 'Idling' : 'Other Air',
      'Section Code': t(d.occurrenceSectionCode)
    };
  }

  /* What needs a detail fetch, given the list (cheap, every complaint) and the sheet's state ({complaint: [status, summons, hearing]}).
     - not in the sheet yet -> new
     - sheet still says Draft / Submitted / NOV Sent to OATH, and DEP's list now says something later -> status moved
     - sheet says NOV Sent to OATH but has no summons -> summons arrived
     A status Alex set by hand in the sheet (Disqualified, Voided, Citizen to Pursue...) is never touched. */
  var OPEN = { 'Submitted': 1, 'Accepted': 1, 'NOV Sent to OATH': 1, 'Draft': 1 };
  function plan(list, state) {
    var fetch = [];
    list.forEach(function (it) {
      var s = state[it.name];
      if (!s) { fetch.push({ id: it.id, name: it.name, isNew: true }); return; }
      var cur = s[0], summons = s[1];
      if (!OPEN[cur]) return;
      var now = statusText(it.statusCode);
      if (now !== cur || (cur === 'NOV Sent to OATH' && !summons)) fetch.push({ id: it.id, name: it.name, isNew: false });
    });
    return fetch;
  }

  /* Changes to an EXISTING row: fill the summons, move the status forward, and track the hearing date. Nothing else is edited. */
  function updateFor(d, s) {
    var r = toRow(d), u = {};
    // A row exported while still a Draft is missing most of its fields (no submit date, no place): refresh all of them.
    if (s[0] === 'Draft' && r['Status'] !== 'Draft') { delete r['Complaint Number']; return r; }
    // A status code this extension doesn't know yet ('Status 753720014') is never written over a real status.
    if (OPEN[s[0]] && r['Status'] !== s[0] && !/^Status /.test(r['Status'])) u['Status'] = r['Status'];
    if (r['Summons Number'] && !s[1]) u['Summons Number'] = r['Summons Number'];
    if (r['Hearing Date'] && r['Hearing Date'] !== s[2]) u['Hearing Date'] = r['Hearing Date'];
    return Object.keys(u).length ? u : null;
  }

  root.NYCSYNC = { toRow: toRow, plan: plan, updateFor: updateFor, local: local, statusText: statusText };
  if (typeof module !== 'undefined') module.exports = root.NYCSYNC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
