# TRUCKNARC Sync (Chrome extension)

Replaces the daily "Nick export → paste into the sheet" step for the AT NYC account.

While you're signed in to nycidling, it reads your complaints from the site's own API, asks the Apps Script what the ATNYC tab already
holds, and sends back only: **new complaints** (appended at the bottom, `ID` continues the count) and **small fixes to existing rows**
(Status moving Draft/Submitted → NOV Sent to OATH, the Summons Number arriving, the Hearing Date; a row exported as Draft is filled in
completely). It never edits anything else, and never touches a Status you set by hand (Disqualified, Citizen to Pursue, Voided…).
The OATH columns (hearing_status … :updated_at) are not nycidling data — the app refreshes those from NYC itself.

## Setup (once)
1. **Apps Script** (script.google.com → your portal-proxy project): replace the code with `portal-proxy.gs` from this repo →
   Project Settings → Script properties → `DRAFT_TOKEN` = any long random string (skip if already set) →
   Deploy → Manage deployments → pencil → Version: **New version** → Deploy. The first run asks you to approve Sheets access.
2. **Chrome**: `chrome://extensions` → Developer mode → **Load unpacked** → choose this folder (`tools/nyc_sync_extension`).
3. Click the extension icon → paste the Apps Script `/exec` URL (prefilled if you use the same one as the portal bridge) and the same
   token → Save.
4. Open nycidling.azurewebsites.net, sign in. It syncs by itself (at most once an hour per visit, plus every 3 hours in a background
   tab while Chrome is open). **Sync now** in the popup forces one. A red **!** on the icon means the last attempt failed (usually
   "signed out"); the popup says why.

## Notes
- The login token never leaves the nycidling page; only complaint rows go to your Apps Script, authenticated by your token.
- The extension is for the AT NYC account only. Other accounts would need their own tab mapping.
- Tests: `node tests/synccheck.js` (mapping, what is fetched, what an existing row may change) and `node tests/synccheck_glue.js`
  (paging, chunking, safety stops) — both run in `npm test`.
