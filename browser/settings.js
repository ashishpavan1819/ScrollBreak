const $ = id => document.getElementById(id);
async function status() {
  $('scores').replaceChildren();
  const {endpoint, key} = await chrome.storage.local.get(['endpoint','key']);
  if (!endpoint || !key) return;
  $('endpoint').value = endpoint;
  $('key').value = key;
  try {
    for (const [id, label] of [['youtube','YouTube'],['instagram','Instagram']]) {
      const res = await fetch(endpoint + '/v1/status/' + id, {headers:{Authorization:'Bearer ' + key}, redirect:'error', signal:AbortSignal.timeout(6500)});
      if (!res.ok) throw Error(res.status === 401 ? 'Check your pairing key.' : 'Sync unavailable.');
      const s = await res.json();
      const time = new Date(s.until).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
      const detail = s.mode === 'ready' ? 'Ready' : s.mode === 'paused' ? 'Paused · ' + Math.ceil(s.left/60000) + ' min left' : s.mode === 'active' ? 'Open until ' + time : 'Blocked until ' + time;
      const row = document.createElement('p');
      row.textContent = label + ' · ' + s.used + '/4 used · ' + detail;
      $('scores').append(row);
    }
    $('message').textContent = 'Connected to your shared limits.';
  } catch (err) { $('message').textContent = err.message; }
}
document.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  try {
    const url = new URL($('endpoint').value.trim());
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev') || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash)
      throw Error('Enter your HTTPS workers.dev address.');
    await chrome.storage.local.set({endpoint:url.origin, key:$('key').value.trim()});
    await status();
  } catch (err) { $('message').textContent = err.message; }
};
status();

$('mark').onclick = async () => {
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    const url = new URL(tab.url);
    if (url.hostname !== 'www.youtube.com' && url.hostname !== 'youtube.com') throw Error();
    const r = await chrome.tabs.sendMessage(tab.id, {type:'study-viewer'}, {frameId:0});
    if (!r?.id) throw Error();
    await chrome.storage.local.set({study:r.id});
    $('message').textContent = 'Current signed-in YouTube profile marked as Study.';
  } catch { $('message').textContent = 'Open youtube.com/account in your study channel, reload, and try again. If the identity is unavailable the limit stays on.'; }
};
$('clear').onclick = async () => {
  await chrome.storage.local.remove('study');
  $('message').textContent = 'Study exemption cleared.';
};
