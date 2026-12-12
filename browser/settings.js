const $ = id => document.getElementById(id);
async function status() {
  $('scores').replaceChildren();
  const {endpoint, key} = await pairingStore.load();
  if (!endpoint || !key) return;
  $('endpoint').value = endpoint;
  $('key').placeholder = 'Paired · enter a new key to replace';
  try {
    for (const [id, label] of [['youtube','YouTube'],['instagram','Instagram']]) {
      const s=await ScrollBreakWire.exchange(endpoint,key,{action:'status',service:id});
      const time = new Date(s.until).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
      const detail = s.mode === 'stopped' ? 'Timer stopped' : s.mode === 'ready' ? 'Ready' : s.mode === 'paused' ? 'Paused · ' + Math.ceil(s.left/60000) + ' min left' : s.mode === 'active' ? 'Open until ' + time : 'Blocked until ' + time;
      const row = document.createElement('p');
      row.textContent = label + ' · ' + s.used + '/4 used · ' + detail;
      const button = document.createElement('button');
      const stopped = s.mode === 'stopped';
      button.type = 'button';
      button.textContent = stopped ? 'Start timer' : 'Stop timer';
      button.setAttribute('aria-label', button.textContent + ' for ' + label);
      button.onclick = async () => {
        button.disabled = true;
        try {
          await ScrollBreakWire.exchange(endpoint,key,{action:stopped ? 'start' : 'stop',service:id});
          await status();
        } catch (err) {
          $('message').textContent = err.message;
          button.disabled = false;
        }
      };
      row.append(button);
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
    $('message').textContent='Checking the Worker and pairing key…';
    const result=await chrome.runtime.sendMessage({type:'pair',endpoint:url.origin,key:$('key').value.trim()});
    if (!result?.paired) throw Error(result?.error || 'Reload the extension and retry pairing.');
    $('message').textContent='Pairing saved. Loading shared limits…';
    $('key').value='';
    await status();
  } catch (err) { $('message').textContent = err.message; }
};
status().catch(() => { $('message').textContent='Enter your Worker address and 64-character hex pairing key.'; });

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
