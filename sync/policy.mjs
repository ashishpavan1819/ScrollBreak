export const SERVICES = ['youtube', 'instagram'];
export const WINDOW = 20 * 60_000;
export const REST = 60 * 60_000;
export const LIMIT = 4;
const DAY = 86_400_000;
// Cache the local day's boundaries for the five-second activity checks.
export function calendarFor(timeZone = 'UTC') {
  const format = new Intl.DateTimeFormat('en-US', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'});
  function dayAt(time) {
    const parts = Object.fromEntries(format.formatToParts(time).map(p => [p.type, p.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day) / DAY;
  }
  let cached;
  return now => {
    if (cached && now >= cached.from && now < cached.midnight) return cached;
    const day = dayAt(now);
    let low = now, high = now + 2 * DAY;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (dayAt(mid) === day) low = mid;
      else high = mid;
    }
    cached = {day, from:now, midnight:high};
    return cached;
  };
}
const utcCalendar = calendarFor();
export const LEASE_MS = 12000;

// Retain just enough history to deduplicate overlapping confirmations from
// multiple devices. Each new interval ends at the server's current time.
function confirm(state, from, now) {
  if (!state.left || from >= now) return;
  let cursor = from;
  function charge(end) {
    if (end <= cursor || !state.left) return;
    const spent = Math.min(state.left, end - cursor);
    state.left -= spent;
    if (!state.left) state.finished = cursor + spent;
  }
  const separate = [];
  let mergedStart = from;
  for (const [start, end] of state.confirmed) {
    if (end < from) { separate.push([start,end]); continue; }
    charge(start);
    cursor = Math.max(cursor,end);
    mergedStart = Math.min(mergedStart,start);
  }
  charge(now);
  separate.push([mergedStart,now]);
  state.confirmed = separate;
}

export function usage(previous, legacy, now, action, client, seq, calendar = utcCalendar) {
  const {day, midnight} = calendar(now);
  const state = previous || {
    day: legacy?.day ?? day, used: legacy?.used ?? 0,
    left: Math.max(0,(legacy?.end || 0)-now), at: now,
    finished: legacy?.end <= now ? legacy.end : 0,
    clients: legacy?.end > now ? {migration:{seq:0,until:legacy.end,seen:now}} : {}
  };
  if (!state.confirmed) {
    state.confirmed = [];
    // Version 1.7 already charged every client through state.at.
    for (const c of Object.values(state.clients)) c.seen=Math.max(c.seen,state.at);
  }
  // Pre-1.7 apps have no activity signals and keep their wall-clock deadline.
  const legacyUntil=Math.max(state.clients.legacy?.until || 0,state.clients.migration?.until || 0);
  if (legacyUntil>state.at) confirm(state,state.at,Math.min(now,legacyUntil));
  const newDay = state.day !== day;
  if (newDay) {
    // Look at the first midnight after the previous signal, even if the next
    // request arrives much later. An explicit pause has already ended its lease.
    const lastDay = calendar(state.at);
    const boundary = lastDay.day === day ? state.at : lastDay.midnight;
    const crossedActive = state.left > 0 && Object.values(state.clients).some(c => c.until > boundary);
    state.day = day;
    if (!crossedActive && !state.resetPending) state.left = 0;
    state.resetPending = true;
  }
  state.at=now;
  state.confirmed=state.confirmed.filter(([,end])=>end>=now-LEASE_MS);

  const last=state.clients[client];
  const fresh=(action==='open' || action==='pause') && seq>(last?.seq ?? -1);
  if (action === 'stop' && !state.stopped) {
    let from = now;
    for (const lease of Object.values(state.clients)) {
      if (lease.until > now) from = Math.min(from, lease.seen);
      lease.until = 0;
    }
    confirm(state, from, now);
    state.stopped = true;
  } else if (action === 'start') {
    delete state.stopped;
  }
  // A first open, status read, expired lease or missing sequence cannot prove
  // that a page stayed open. Only consecutive signals for the same visit can.
  if (fresh && client!=='legacy' && last && seq===last.seq+1 && last.until>=now && last.until>0) {
    confirm(state,last.seen,now);
  }
  if (state.resetPending && !state.left && (!state.finished || now >= state.finished + REST)) {
    state.used = 0;
    state.finished = 0;
    state.confirmed = [];
    delete state.resetPending;
  }
  for (const [id,c] of Object.entries(state.clients)) {
    if (!state.left) c.until=0;
    if (now-c.seen>DAY && c.until<=now) delete state.clients[id];
  }
  const dailyLimit = state.used >= LIMIT && !state.resetPending;
  const blockedUntil=Math.max(state.finished ? state.finished+REST : 0, dailyLimit ? midnight : 0);
  if (fresh) {
    const current={seq,until:0,seen:now};
    state.clients[client]=current;
    if (action==='open' && !state.stopped) {
      delete state.clients.migration;
      if (!state.left && now>=blockedUntil) {
        state.used++;
        state.left=WINDOW;
        state.confirmed=[];
      }
      if (state.left) current.until=now+(client==='legacy' ? state.left : LEASE_MS);
    }
  }
  const active=state.left>0 && Object.values(state.clients).some(c=>c.until>now);
  const mode=state.left ? (active ? 'active':'paused') :
    now<blockedUntil ? (dailyLimit ? 'daily-limit':'cooldown') : 'ready';
  const until = active ? now+state.left : now<blockedUntil && !state.left ? blockedUntil : 0;
  return {state,result:{mode:state.stopped ? 'stopped' : mode,used:state.used,remaining:LIMIT-state.used,left:state.left,
    until:state.stopped ? 0 : until, now}};
}
