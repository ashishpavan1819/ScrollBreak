import test from 'node:test';
import assert from 'node:assert/strict';
import {usage,LEASE_MS,WINDOW,REST} from '../sync/policy.mjs';
// Installed pre-1.7 clients still use the legacy open/status protocol.
function decide(previous,now,open) {
  return usage(previous && structuredClone(previous),null,now,open?'open':'status','legacy',now);
}
const start = Date.parse('2026-12-09T08:00:00Z');
test('phone and both browsers reuse the same fixed deadline', () => {
  const first=decide(null,start,true);
  for (const offset of [0, 100, WINDOW/2, WINDOW-1]) {
    const next=decide(first.state,start+offset,true);
    assert.equal(next.result.until,first.result.until);
    assert.equal(next.result.mode,'active');
  }
});
test('first denied millisecond, last denied millisecond and next entire session', () => {
  const first=decide(null,start,true);
  for(const offset of [WINDOW, WINDOW+REST-1]) {
    const next=decide(first.state,start+offset,true);
    assert.equal(next.result.mode,'cooldown');
    assert.equal(next.result.until,start+WINDOW+REST);
    assert.equal(next.state.used,1);
  }
  assert.equal(decide(first.state,start+WINDOW+REST,true).state.used,2);
});
test('4 sessions total, and status never consumes a session', () => {
  let state;
  for(let i=0;i<4;i++) state=decide(state,start+i*(WINDOW+REST),true).state;
  assert.equal(state.used,4);
  const blocked=decide(state,start+4*(WINDOW+REST),true);
  assert.equal(blocked.result.mode,'daily-limit');
  assert.equal(new Date(blocked.result.until).toISOString(),'2026-12-10T00:00:00.000Z');
  assert.equal(decide(state,blocked.result.until,false).result.remaining,4);
});
test('the daily reset waits for a carried session and its full cooldown', () => {
  const late=Date.parse('2026-12-09T23:55:00Z');
  const state=decide(null,late,true).state;
  assert.equal(decide(state,late+WINDOW/2,true).result.used,1);
  assert.equal(decide(state,late+WINDOW,true).result.mode,'cooldown');
  assert.equal(decide(state,late+WINDOW+REST,true).result.used,1);
});


test('pause, switch devices and overlap without charging the gap or charging twice',()=>{
  let state;
  function step(ms,action,client,seq) {
    const r=usage(state,null,start+ms,action,client,seq);
    state=r.state; return r.result;
  }
  step(0,'open','mac',1);
  step(3000,'open','phone',1);
  step(6000,'pause','mac',2);
  const paused=step(9000,'pause','phone',2);
  assert.equal(paused.mode,'paused'); assert.equal(paused.left,WINDOW-9000);
  assert.equal(step(3600000,'status').left,paused.left);
  const resume=step(3600000,'open','phone',3);
  assert.equal(resume.used,1); assert.equal(resume.left,paused.left);
  assert.equal(step(3601000,'pause','phone',2).mode,'active');
  assert.equal(step(7200000,'status').left,paused.left);
});
test('partial fourth session can resume until all 20 active minutes are used',()=>{
  const legacy={day:Math.floor(start/86400000),used:4,end:start+6000};
  let {state}=usage(null,legacy,start,'open','mac',1);
  usage(state,null,start+2000,'pause','mac',2);
  const end=start+100000;
  const resumed=usage(state,null,end,'open','phone',1);
  assert.equal(resumed.result.left,4000); assert.equal(resumed.result.used,4);
  assert.equal(usage(state,null,end+4000,'open','phone',2).result.mode,'daily-limit');
  assert.equal(state.finished,end+4000);
});
test('pause arriving before its open and paused sessions crossing midnight',()=>{
  const late=Date.parse('2026-12-09T23:59:58Z');
  const {state}=usage(null,null,late,'pause','mac',2);
  assert.equal(usage(state,null,late,'open','mac',1).result.used,0);
  usage(state,null,late,'open','mac',3);
  usage(state,null,late+1000,'pause','mac',4);
  const resumed=usage(state,null,late+10000,'open','phone',1).result;
  assert.equal(resumed.used,1); assert.equal(resumed.left,WINDOW);
});

test('fourth session carried through midnight can pause, resume and reset exactly at the end of its break', () => {
  const midnight = Date.parse('2026-12-10T00:00Z');
  const opened = midnight - 2000;
  const legacy = {day: Math.floor(opened / 86400000), used: 4, end: opened + 5000};
  const {state} = usage(null, legacy, opened, 'open', 'mac', 1);
  const paused = usage(state, null, midnight, 'pause', 'mac', 2).result;
  assert.equal(paused.left, 3000);
  assert.equal(paused.used, 4);
  const resume = midnight + 60_000;
  assert.equal(usage(state, null, resume, 'open', 'phone', 1).result.left, 3000);
  const finished = resume + 3000;
  const rest = usage(state, null, finished, 'open', 'phone', 2).result;
  assert.equal(rest.mode, 'cooldown');
  assert.equal(rest.until, finished + REST);
  assert.equal(usage(state, null, rest.until - 1, 'open', 'mac', 3).result.used, 4);
  const ready = usage(state, null, rest.until, 'status').result;
  assert.equal(ready.remaining, 4);
  assert.equal(ready.left, 0);
  assert.equal(ready.until, 0);
  assert.equal(usage(state, null, rest.until, 'open', 'mac', 3).result.mode, 'ready');
  const first = usage(state, null, rest.until, 'open', 'mac', 4).result;
  assert.equal(first.used, 1);
  assert.equal(first.left, WINDOW);
});

test('closing Instagram repeatedly and reopening after ten seconds never charges the closed gap',()=>{
  let state;
  for (let i=0;i<6;i++) {
    const time=start+i*11000;
    const opened=usage(state,null,time,'open','tab'+i,1);
    state=opened.state;
    assert.equal(opened.result.left,WINDOW-Math.floor((i+1)/2)*1000);
    assert.equal(opened.result.used,1);
    // Every other tab delivers its final second; the others vanish silently.
    if (i%2===0) usage(state,null,time+1000,'pause','tab'+i,2);
    usage(state,null,time+7000,'status');
  }
});
test('returning to a cached tab after its pause was lost starts a fresh interval',()=>{
  const {state}=usage(null,null,start,'open','tab',1);
  usage(state,null,start+5000,'open','tab',2);
  const resumed=usage(state,null,start+15000,'open','tab',4);
  assert.equal(resumed.result.left,WINDOW-5000);
  assert.equal(usage(state,null,start+16000,'pause','tab',5).result.left,WINDOW-6000);
});
test('a persisted 1.7 balance survives upgrading and reopening on another device',()=>{
  const previous={day:0,used:1,at:start+4000,left:WINDOW-4000,finished:0,
    clients:{mac:{seq:1,seen:start,until:start+12000}}};
  const {result}=usage(previous,null,start+14000,'open','phone',1);
  assert.equal(result.left,WINDOW-4000);
});

test('local midnight follows daylight saving changes', async () => {
  const {calendarFor} = await import('../sync/policy.mjs');
  const calendar = calendarFor('America/New_York');
  for (const [start, next] of [
    ['2026-03-08T05:00Z', '2026-03-09T04:00Z'],
    ['2026-11-01T04:00Z', '2026-11-02T05:00Z']
  ]) {
    const end = Date.parse(next);
    assert.equal(calendar(Date.parse(start)).midnight, end);
    assert.equal(calendar(end - 1).midnight, end);
    assert.equal(calendar(end).day, calendar(end - 1).day + 1);
  }
});

test('turning limits off during a break allows viewing, then Start restores its original deadline',()=>{
  const {state}=decide(null,start,true);
  const end=start+WINDOW;
  const step=(time,action)=>usage(state,null,time,action).result;
  assert.equal(step(end,'status').mode,'cooldown');
  assert.equal(step(end+100,'stop').mode,'stopped');
  assert.equal(step(end+200,'start').until,end+REST);
  step(end+300,'stop');
  assert.equal(step(end+REST,'start').mode,'ready');
});
