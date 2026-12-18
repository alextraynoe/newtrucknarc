/* Service worker: keeps the settings, talks to the Apps Script (no CORS problem from here), and every 3 hours opens nycidling in a
   background tab so the content script can sync even if you haven't visited the site. If you're signed out, it says so on the icon. */
var HOME = 'https://nycidling.azurewebsites.net/home';
var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbxqGWEdBAjnjZTWJSrgWzXcvvK9jWnpCILUxJussc0-UWjhSeOxKvrnsqzC9zLt4WD-/exec';

chrome.runtime.onInstalled.addListener(function () { chrome.alarms.create('sync', { delayInMinutes: 1, periodInMinutes: 180 }); });
chrome.runtime.onStartup.addListener(function () { chrome.alarms.create('sync', { delayInMinutes: 2, periodInMinutes: 180 }); });

chrome.alarms.onAlarm.addListener(async function (a) {
  if (a.name !== 'sync') return;
  var c = await chrome.storage.local.get(['token', 'lastOk']);
  if (!c.token) return;
  var open = await chrome.tabs.query({ url: 'https://nycidling.azurewebsites.net/*' });
  if (open.length) { chrome.tabs.sendMessage(open[0].id, { type: 'sync-now' }).catch(function () {}); return; }   // already signed in somewhere: use that tab
  var tab = await chrome.tabs.create({ url: HOME, active: false });
  setTimeout(function () { chrome.tabs.remove(tab.id).catch(function () {}); }, 3 * 60 * 1000);
});

chrome.runtime.onMessage.addListener(function (m, sender, reply) {
  (async function () {
    if (m.type === 'config') { var c = await chrome.storage.local.get(['url', 'token', 'lastOk']); reply({ url: c.url || DEFAULT_URL, token: c.token || '', lastOk: c.lastOk || 0 }); return; }
    if (m.type === 'status') {
      var upd = { lastMsg: m.msg, lastAt: Date.now() }; if (m.ok) upd.lastOk = Date.now();
      await chrome.storage.local.set(upd);
      chrome.action.setBadgeText({ text: m.ok ? '' : '!' }); chrome.action.setBadgeBackgroundColor({ color: '#d9534f' });
      reply({ ok: true }); return;
    }
    if (m.type === 'post') {
      var cf = await chrome.storage.local.get(['url', 'token']);
      try {
        var r = await fetch(cf.url || DEFAULT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token: cf.token }, m.body)) });
        var t = await r.text(), j; try { j = JSON.parse(t); } catch (e) { j = { ok: false, error: 'the script did not answer with JSON (is the new version deployed?) ' + t.slice(0, 80) }; }
        reply(j);
      } catch (e) { reply({ ok: false, error: String(e) }); }
      return;
    }
    reply({ ok: false });
  })();
  return true;
});
