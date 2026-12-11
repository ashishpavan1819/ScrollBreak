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
test('two simultaneous clients share storage, auth, and separate service counts',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql={exec(q,...args) { const rows=db.prepare(q).all(...args);return {toArray:()=>rows}; }};
  const ledger=new Ledger({storage:{sql}},{});
  const env={PAIR_KEY:'test-only',LEDGER:{idFromName:s=>s,get:()=>ledger}};
  const call=(action,s,token='test-only')=>worker.fetch(new Request('https://test.invalid/v1/'+action+'/'+s,
    {method:action==='open'?'POST':'GET',headers:{authorization:'Bearer '+token}}),env);
  assert.equal((await call('open','youtube','incorrect')).status,401);
  assert.equal((await call('open','some-other-site')).status,404);
  const both=await Promise.all([call('open','youtube'),call('open','youtube')]);
  const [a,b]=await Promise.all(both.map(r=>r.json()));
  assert.equal(a.used,1);assert.equal(b.used,1);assert.equal(a.until,b.until);
  assert.equal((await (await call('status','instagram')).json()).used,0);
  assert.equal((await (await call('open','instagram')).json()).used,1);
  const rebooted=new Ledger({storage:{sql}},{});
  assert.equal(rebooted.update('youtube',false).until,a.until);
  const client='00000000-0000-4000-8000-000000000001';
  const signal=(action,seq)=>worker.fetch(new Request('https://test.invalid/v2/'+action+'/instagram',{
    method:'POST',headers:{authorization:'Bearer test-only','X-ScrollBreak-Client':client,'X-ScrollBreak-Seq':String(seq)}
  }),env);
  assert.equal((await signal('open',0)).status,400);
  await signal('open',1);
  // The older Instagram client still holds its fixed-duration session.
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
  const env = {PAIR_KEY:'test-only', LEDGER:{idFromName:id=>id, get:()=>ledger}};
  let now = Date.UTC(2026,11,9,7);
  t.mock.method(Date,'now',()=>now);
  async function signal(action,client,seq) {
    const response = await worker.fetch(new Request('https://test.invalid/v2/'+action+'/youtube',{
      method:'POST', headers:{authorization:'Bearer test-only','X-ScrollBreak-Client':client,'X-ScrollBreak-Seq':String(seq)}
    }),env);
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
