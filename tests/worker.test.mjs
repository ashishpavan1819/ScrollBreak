// Exercise the actual Worker routing and SQLite statements with an in-memory
// database and a small adapter for the Durable Object runtime.
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({resolve(id,ctx,next) {
  if(id==='cloudflare:workers') return {url:'data:text/javascript,export class DurableObject {}',shortCircuit:true};
  return next(id,ctx);
}});
const {default:worker,Ledger}=await import('../sync/worker.mjs');
const testKey=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join('');
async function callWorker(env,activity,key=testKey) {
  const packet=await ScrollBreakWire.seal(key,'request',{...activity,time:Date.now()});
  const response=await worker.fetch(new Request('https://test.invalid/v3/sync',{method:'POST',body:packet}),env);
  if (!response.ok) return response;
  const decoded=await ScrollBreakWire.open(key,'response',await response.text());
  assert.equal(decoded.ref,packet.slice(0,16));
  return Response.json(decoded.result);
}
test('two simultaneous clients share storage, auth, and separate service counts',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql={exec(q,...args) { const rows=db.prepare(q).all(...args);return {toArray:()=>rows}; }};
  const ledger=new Ledger({storage:{sql}},{});
  const env={PAIR_KEY:testKey,LEDGER:{idFromName:s=>s,get:()=>ledger}};
  const call=(action,service,key=testKey)=>callWorker(env,{action,service,client:crypto.randomUUID(),seq:1},key);
  assert.equal((await call('open','youtube','ff'.repeat(32))).status,401);
  assert.equal((await call('open','some-other-site')).status,400);
  const both=await Promise.all([call('open','youtube'),call('open','youtube')]);
  const [a,b]=await Promise.all(both.map(r=>r.json()));
  assert.equal(a.used,1);assert.equal(b.used,1);assert.ok(Math.abs(a.until-b.until)<1000);
  assert.equal((await (await call('status','instagram')).json()).used,0);
  assert.equal((await (await call('open','instagram')).json()).used,1);
  const rebooted=new Ledger({storage:{sql}},{});
  assert.equal(rebooted.update('youtube',false).used,a.used);
  const client='00000000-0000-4000-8000-000000000001';
  const signal=(action,seq)=>callWorker(env,{action,seq,client,service:'instagram'});
  assert.equal((await signal('open',0)).status,400);
  await signal('open',1);
  // The first Instagram client still holds an active lease.
  assert.equal((await (await signal('pause',2)).json()).mode,'active');
  db.close();
});

test('YouTube resumes the saved balance across devices after ten seconds closed', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {exec(query,...args) {
    const rows = db.prepare(query).all(...args);
    return {toArray: () => rows};
  }};
  const ledger = new Ledger({storage:{sql}}, {});
  const env = {PAIR_KEY:testKey, LEDGER:{idFromName:id=>id, get:()=>ledger}};
  let now = Date.UTC(2026,11,9,7);
  t.mock.method(Date,'now',()=>now);
  async function signal(action,client,seq) {
    const response=await callWorker(env,{action,client,seq,service:'youtube'});
    assert.equal(response.status,200);
    return response.json();
  }
  const mac = crypto.randomUUID();
  const phone = crypto.randomUUID();
  await signal('open',mac,1);
  now += 5000;
  const saved = await signal('open',mac,2);
  assert.equal(saved.left,1195000);
  now += 10000; // The Mac tab closed without delivering its pause.
  const reopened = await signal('open',phone,1);
  assert.equal(reopened.left,saved.left);
  assert.equal(reopened.used,1);
  now += 2000;
  const paused = await signal('pause',phone,2);
  assert.equal(paused.left,1193000);
  now += 10000;
  assert.equal((await signal('open',crypto.randomUUID(),1)).left,paused.left);
});

test('IST midnight preserves an active session and an existing break until their own resets', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {exec(query, ...args) {
    const rows = db.prepare(query).all(...args);
    return {toArray: () => rows};
  }};
  const ledger = new Ledger({storage: {sql}}, {TIME_ZONE: 'Asia/Kolkata'});
  const midnight = Date.parse('2026-12-12T00:00:00+05:30');
  const minute = 60_000;
  let now = midnight - 30 * minute;
  t.mock.method(Date, 'now', () => now);
  ledger.update('instagram', true); // A 20-minute session, then a one-hour break.
  now = midnight - 1000;
  const session = ledger.update('youtube', true, 'mac', 1);
  const rest = ledger.update('instagram', false);
  assert.equal(rest.until, midnight + 50 * minute);
  now = midnight - 1;
  assert.equal(ledger.update('instagram', false).used, 1);
  now = midnight;
  const continued = ledger.update('youtube', true, 'mac', 2);
  assert.equal(continued.remaining, 3);
  assert.equal(continued.left, 20 * minute - 1000);
  assert.equal(continued.mode, 'active');
  assert.equal(continued.until, session.until);
  const cooldown = ledger.update('instagram', false);
  assert.equal(cooldown.remaining, 3);
  assert.equal(cooldown.mode, 'cooldown');
  assert.equal(cooldown.until, rest.until);
  now = rest.until;
  const fresh = ledger.update('instagram', true, 'phone', 1);
  assert.equal(fresh.used, 1);
  assert.equal(fresh.left, 20 * minute);
});

test('a dated reset clears both timers once and expires at midnight in the configured zone', t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const sql={exec(q,...args){const rows=db.prepare(q).all(...args);return {toArray:()=>rows};}};
  const ctx={storage:{sql}};
  let now=Date.parse('2026-12-09T13:00:00+05:30');
  t.mock.method(Date,'now',()=>now);
  const old=new Ledger(ctx,{TIME_ZONE:'Asia/Kolkata'});
  for (const name of ['youtube','instagram']) old.update(name,true);
  const reset=new Ledger(ctx,{TIME_ZONE:'Asia/Kolkata',RESET_ON_DATE:'2026-12-09'});
  for (const name of ['youtube','instagram']) {
    const status=reset.update(name,false);
    assert.equal(status.used,0);
    assert.equal(status.mode,'ready');
    assert.equal(status.until,0);
  }
  assert.equal(reset.update('youtube',true).used,1);
  assert.equal(new Ledger(ctx,{TIME_ZONE:'Asia/Kolkata',RESET_ON_DATE:'2026-12-09'}).update('youtube',false).used,1);
  now=Date.parse('2026-12-10T00:00:00+05:30');
  db.prepare("DELETE FROM usage_sessions WHERE service='_reset'").run();
  old.update('instagram',true);
  assert.equal(reset.update('instagram',false).used,1);
});

test('sync only accepts authenticated, current, fixed-size packets',async()=>{
  const env={PAIR_KEY:testKey};
  const packet=await ScrollBreakWire.seal(testKey,'request',{action:'status',service:'youtube',time:0});
  const send=(path,body)=>worker.fetch(new Request('https://test.invalid'+path,{method:'POST',body}),env);
  assert.equal(packet.length,720);
  assert.equal((await send('/v3/sync',packet)).status,400);
  assert.equal((await send('/v3/sync',packet.slice(0,40)+(packet[40]==='A'?'B':'A')+packet.slice(41))).status,401);
  assert.equal((await send('/v3/sync','x'.repeat(721))).status,413);
  assert.equal((await send('/v2/open/youtube',packet)).status,404);
  await assert.rejects(ScrollBreakWire.open(testKey,'response',packet));
});

test('browser exchange omits page data, uses one path and authenticates the response', async () => {
  const endpoint='https://unit.workers.dev';
  const activity={action:'status',service:'youtube',url:'private-page',handle:'private-account'};
  const result=await ScrollBreakWire.exchange(endpoint,testKey,activity,async (url,packet)=>{
    assert.equal(url,endpoint+'/v3/sync');
    const fields=await ScrollBreakWire.open(testKey,'request',packet);
    assert.deepEqual(Object.keys(fields).sort(),['action','service','time']);
    return ScrollBreakWire.seal(testKey,'response',{ref:packet.slice(0,16),result:{mode:'paused'}});
  });
  assert.equal(result.mode,'paused');
  await assert.rejects(ScrollBreakWire.exchange(endpoint,testKey,activity,async ()=>
    ScrollBreakWire.seal(testKey,'response',{ref:'unrelated',result:{mode:'active'}})));
  assert.equal((await ScrollBreakWire.cipher(testKey)).extractable,false);
});

test('both browser transports allow a slow Worker and distinguish rejected credentials', async t=>{
  let timeout;
  t.mock.method(AbortSignal,'timeout',ms=>{timeout=ms; return new AbortController().signal;});
  t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:401}));
  await assert.rejects(ScrollBreakWire.exchange('https://unit.workers.dev',testKey,
    {action:'status',service:'youtube'}),/Worker rejected the key/);
  assert.equal(timeout,ScrollBreakWire.timeoutMs);
  assert.ok(timeout>=20000);
  const {readFileSync}=await import('node:fs');
  const userscript=readFileSync(new URL('../userscripts/ScrollBreak.user.js',import.meta.url),'utf8');
  assert.ok(userscript.includes(readFileSync(new URL('../browser/wire.js',import.meta.url),'utf8')));
  assert.ok(userscript.includes('timeout:ScrollBreakWire.timeoutMs'));
});

test('Stop and Start share one service override across clients and preserve its balance', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const ctx = {storage:{sql:{exec(query,...args) {
    const rows = db.prepare(query).all(...args);
    return {toArray:() => rows};
  }}}};
  let ledger = new Ledger(ctx,{});
  const env = {PAIR_KEY:testKey,LEDGER:{idFromName:id=>id,get:()=>ledger}};
  let now = Date.UTC(2026,11,12,12);
  t.mock.method(Date,'now',()=>now);
  const signal = async (action,client,seq,service='youtube') => {
    const response = await callWorker(env,{action,service,client,seq});
    assert.equal(response.status,200);
    return response.json();
  };
  const phone=crypto.randomUUID(), mac=crypto.randomUUID();
  await signal('open',phone,1);
  now+=4000;
  const stopped=await signal('stop');
  assert.equal(stopped.mode,'stopped');
  assert.equal(stopped.left,1196000);
  now+=1800000;
  ledger=new Ledger(ctx,{});
  for (const result of [await signal('open',mac,1),await signal('stop'),await signal('status')]) {
    assert.deepEqual([result.mode,result.left,result.used,result.until],['stopped',stopped.left,1,0]);
  }
  assert.equal((await signal('open',mac,1,'instagram')).mode,'active');
  assert.equal((await signal('start')).mode,'paused');
  assert.equal((await signal('start')).used,1);
  assert.equal((await signal('open',mac,2)).left,stopped.left);
  now+=3000;
  assert.equal((await signal('open',mac,3)).left,stopped.left-3000);
  now+=86400000;
  await signal('stop');
  now+=86400000;
  assert.equal((await signal('open',mac,4)).mode,'stopped');
  assert.equal((await signal('start')).used,0);
});
