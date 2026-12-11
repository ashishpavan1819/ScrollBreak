const ext = chrome;
function serviceOf(raw) {
  try {
    const u = new URL(raw);
    if (!['https:', 'http:'].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'instagram';
  } catch {}
  return null;
}
const names = ['Naruto','Luffy','Ichigo','Deku','Asta'];
let queue = Promise.resolve();
function nextActor() {
  // Serialize simultaneous cutoffs across tabs, and persist across worker restarts.
  const draw = queue.then(async () => {
    const {roster = {}} = await ext.storage.local.get('roster');
    let bag = roster.bag || [];
    if (!bag.length) bag = names.slice();
    const eligible = bag.filter(name => name !== roster.last || bag.length === 1);
    const actor = eligible[Math.floor(Math.random()*eligible.length)];
    await ext.storage.local.set({roster:{last:actor,bag:bag.filter(name => name !== actor)}});
    return {actor};
  });
  queue = draw.catch(() => {});
  return draw;
}
async function handle(message, sender) {
  if (sender.frameId !== 0 || !sender.tab) return {};
  const service = serviceOf(sender.url);
  if (!service) return {};
  // A closing document may release its own lease after its tab has disappeared.
  const tab = message.type === 'pause' ? null : await ext.tabs.get(sender.tab.id);
  if (tab && serviceOf(tab.url) !== service) return {};
  if (message.type === 'actor') return nextActor();
  if (message.type === 'close') {
    // Check the currently loaded content document again after the async lookup.
    const reply = await ext.tabs.sendMessage(tab.id, {confirm:message.page}, {frameId:0});
    if (reply?.same && serviceOf((await ext.tabs.get(tab.id)).url) === service)
      await ext.tabs.remove(tab.id);
    return {};
  }
  if (message.type !== 'open' && message.type !== 'pause') return {};
  if (message.type === 'open' && (!tab.active || !(await ext.windows.get(tab.windowId)).focused)) return {idle:true};
  const {endpoint, key} = await ext.storage.local.get(['endpoint','key']);
  if (!endpoint || !key) return {error:'Pair ScrollBreak using its toolbar button.'};
  const response = await fetch(endpoint + '/v2/' + message.type + '/' + service, {
    method:'POST', headers:{Authorization:'Bearer ' + key,'X-ScrollBreak-Client':message.page,'X-ScrollBreak-Seq':String(message.seq)}, keepalive:true, redirect:'error', signal:AbortSignal.timeout(6500)
  });
  if (!response.ok) return {error:response.status === 401 ? 'Check your pairing key.' : 'Sync is unavailable.'};
  return response.json();
}
ext.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!sender.tab) return false;
  handle(msg, sender).then(reply, () => reply({error:'Cannot reach shared limits.'}));
  return true;
});
