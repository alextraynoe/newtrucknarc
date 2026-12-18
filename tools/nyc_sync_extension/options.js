var $ = function (id) { return document.getElementById(id); };
function show() { chrome.storage.local.get(['url', 'token', 'lastMsg', 'lastAt'], function (c) { $('url').value = c.url || ''; $('token').value = c.token || ''; $('msg').textContent = c.lastMsg || 'Not synced yet.'; }); }
$('save').onclick = function () { chrome.storage.local.set({ url: $('url').value.trim(), token: $('token').value.trim() }, function () { $('msg').textContent = 'Saved.'; }); };
$('now').onclick = async function () {
  await chrome.storage.local.set({ url: $('url').value.trim(), token: $('token').value.trim() });
  var tabs = await chrome.tabs.query({ url: 'https://nycidling.azurewebsites.net/*' });
  if (!tabs.length) { $('msg').textContent = 'Open nycidling.azurewebsites.net and sign in first (or wait for the next automatic run).'; return; }
  $('msg').textContent = 'Syncing…';
  chrome.tabs.sendMessage(tabs[0].id, { type: 'sync-now' }, function () { setTimeout(show, 500); });
};
show();
