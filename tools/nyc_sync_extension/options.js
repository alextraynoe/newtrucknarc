var $ = function (id) { return document.getElementById(id); };
function show() { chrome.storage.local.get(['url', 'token', 'lastMsg', 'lastAt'], function (c) { $('url').value = c.url || ''; $('token').value = c.token || ''; $('msg').textContent = c.lastMsg || 'Not synced yet.'; }); }
$('save').onclick = function () { chrome.storage.local.set({ url: $('url').value.trim(), token: $('token').value.trim() }, function () { $('msg').textContent = 'Saved.'; }); };
$('now').onclick = async function () {
  await chrome.storage.local.set({ url: $('url').value.trim(), token: $('token').value.trim() });
  var tabs = await chrome.tabs.query({ url: 'https://nycidling.azurewebsites.net/*' });
  if (!tabs.length) { $('msg').textContent = 'Open nycidling.azurewebsites.net and sign in first (or wait for the next automatic run).'; return; }
  $('msg').textContent = 'Syncing… (a minute or two the first time)';
  var tabId = tabs[0].id;
  var ask = function () { return new Promise(function (res) { chrome.tabs.sendMessage(tabId, { type: 'sync-now' }, function (r) { res(chrome.runtime.lastError ? null : r); }); }); };
  var r = await ask();
  if (!r) {   // a tab opened before the extension was installed has no content script yet: add it, then ask again
    try { await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['map.js', 'content.js'] }); } catch (e) { $('msg').textContent = 'Could not reach the nycidling tab: ' + e.message + '\nReload that tab (Cmd+R) and press Sync now again.'; return; }
    await new Promise(function (r2) { setTimeout(r2, 800); });
    r = await ask();
  }
  setTimeout(show, 300);
  if (!r) $('msg').textContent = 'The sync did not respond. Reload the nycidling tab (Cmd+R), then press Sync now again.';
};
show();
