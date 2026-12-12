(() => {
  const page = crypto.randomUUID();
  let busy = false, closing = false, deadline = 0, expiry, cover;
  let retryAt = 0, badge, repaint;
  function hideTimer() {
    clearTimeout(repaint);
    badge?.remove();
  }
  function paintTimer() {
    clearTimeout(repaint);
    const seconds = Math.ceil((deadline - Date.now()) / 1000);
    if (!deadline || seconds <= 0 || closing || document.hidden) { hideTimer(); return; }
    if (!badge) {
      badge = document.createElement('div');
      badge.style.cssText = 'position:fixed!important;top:12px!important;right:12px!important;z-index:2147483646!important;background:#173d32!important;color:white!important;border-radius:18px!important;padding:6px 12px!important;font:600 14px/1.4 system-ui!important;font-variant-numeric:tabular-nums!important;pointer-events:none!important';
    }
    badge.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0') + ' left';
    const parent = document.fullscreenElement || document.documentElement;
    if (badge.parentNode !== parent) parent.append(badge);
    repaint = setTimeout(paintTimer, Math.max(1, (deadline - Date.now()) - (seconds - 1) * 1000));
  }
  document.addEventListener('fullscreenchange', paintTimer);
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!msg.confirm) return false;
    const before = revision;
    canLimit().then(ok => reply({same: ok && before === revision && closing && msg.confirm === page}), () => reply({same:false}));
    return true;
  });
  const youtube = location.hostname === 'youtube.com' || location.hostname.endsWith('.youtube.com');
  const accountPage = () => youtube && ['/channel_switcher','/account'].includes(location.pathname.replace(/\/$/, ''));
  const identity = () => viewerDigest(document.querySelectorAll('script:not([src])'));
  let revision = 0, navigating = false, curtain;
  let sequence = 0, tracking = false, heartbeat, nextRenewal = 0;
  function pauseUsage() {
    clearTimeout(heartbeat);
    nextRenewal = 0;
    if (!tracking) return;
    tracking = false;
    chrome.runtime.sendMessage({type:'pause',page,seq:++sequence}).catch(() => {});
  }
  let suspended = false;
  function leave() { suspended = true; resetPage(); }
  function enter() { suspended = false; recheck(); }
  function resetPage() {
    pauseUsage();
    revision++;
    clearTimeout(expiry);
    deadline = 0;
    hideTimer();
    cover?.remove();
    curtain?.remove();
  }
  async function canLimit() {
    if (navigating || location.hostname === 'youtu.be' || accountPage()) return false;
    if (!youtube) return true;
    try {
      const {study} = await chrome.storage.local.get('study');
      if (!study) return true;
      if (document.readyState === 'loading') return false;
      const viewer = await identity();
      return Boolean(viewer && viewer !== study);
    } catch { return false; }
  }
  function recheck() { resetPage(); tick(); }
  chrome.storage.onChanged.addListener(changes => { if (changes.study) recheck(); });
  document.addEventListener('yt-navigate-start', () => { navigating = true; resetPage(); });
  document.addEventListener('yt-navigate-finish', () => { navigating = false; recheck(); });
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.type !== 'study-viewer') return false;
    identity().then(id => reply({id}), () => reply({id:''}));
    return true;
  });
  function shield(message) {
    if (!document.documentElement) return;
    if (!cover) {
      cover = document.createElement('div');
      cover.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;background:#152e2a!important;color:white!important;display:grid!important;place-items:center!important;font:500 20px/1.6 system-ui!important;text-align:center!important;padding:32px!important';
    }
    cover.textContent = message;
    if (!cover.isConnected) document.documentElement.append(cover);
    for (const video of document.querySelectorAll('video,audio')) video.pause();
  }
  async function closeTarget(message = "Your 20-minute session is over.") {
    if (closing) return;
    const before = revision;
    closing = true;
    try {
      hideTimer();
      cover?.remove();
      if (document.fullscreenElement) {
        try { await document.exitFullscreen(); } catch {}
      }
      let actor;
      try { actor = (await chrome.runtime.sendMessage({type:'actor'}))?.actor; } catch {}
      const names = Object.keys(ACTORS);
      if (!names.includes(actor)) actor = names[Math.floor(Math.random()*names.length)];
      if (!(await canLimit()) || before !== revision) return;
      curtain = playCurtain(message, actor);
      for (const media of document.querySelectorAll('video,audio')) media.pause();
      await curtain.finished;
      if (!(await canLimit()) || before !== revision) return;
      try { await chrome.runtime.sendMessage({type:'close',page}); } catch {}
      if (before !== revision || accountPage()) return;
      shield('Time for a break.');
      setTimeout(tick, 1500);
    } finally { curtain?.remove(); curtain = null; closing = false; }
  }
  async function tick() {
    if (busy || closing || navigating || suspended) return;
    busy = true;
    const before = revision;
    try {
      const allowed = await canLimit();
      if (before !== revision) return;
      if (!allowed || document.hidden || !document.hasFocus()) {
        pauseUsage();
        clearTimeout(expiry); deadline = 0; hideTimer(); cover?.remove(); return;
      }
      if (deadline && Date.now() < deadline && Date.now() < nextRenewal) {
        paintTimer();
        return;
      }
      if (document.hidden || !document.hasFocus() || Date.now() < retryAt) return;
      tracking = true;
      const started = Date.now();
      const r = await chrome.runtime.sendMessage({type:'open',page,seq:++sequence});
      if (before !== revision) return;
      if (r?.idle) { retryAt = Date.now() + 500; retry(); return; }
      if (r?.mode === 'active') {
        nextRenewal = started + 5000;
        clearTimeout(heartbeat);
        heartbeat = setTimeout(tick,Math.max(1,nextRenewal-Date.now()));
        deadline = started + Math.max(0, r.until - r.now);
        cover?.remove();
        clearTimeout(expiry);
        paintTimer();
        expiry = setTimeout(tick, Math.max(0, deadline - Date.now()));
      } else if (r?.mode === 'stopped') {
        clearTimeout(expiry);
        clearTimeout(heartbeat);
        deadline = 0;
        hideTimer();
        cover?.remove();
        heartbeat = setTimeout(tick,5000);
      } else if (r?.mode === 'cooldown' || r?.mode === 'daily-limit') {
        pauseUsage();
        await closeTarget(r.mode === 'daily-limit' ? 'All four sessions used today.' : 'Your one-hour break is still on.');
      } else throw Error(r?.error || 'Cannot reach shared limits.');
    } catch (error) {
      if (before !== revision) return;
      resetPage();
      shield(error.message + ' Retrying in five seconds.');
      retryAt = Date.now() + 5000; retry();
    } finally { busy = false; if (before !== revision) queueMicrotask(tick); }
  }
  window.addEventListener('focus', enter);
  window.addEventListener('blur', leave);
  window.addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => document.hidden ? leave() : enter());
  window.addEventListener('pageshow', enter);
  document.addEventListener('DOMContentLoaded', tick);
  function retry() { setTimeout(tick, Math.max(60, retryAt - Date.now() + 30)); }
  tick();
})();
