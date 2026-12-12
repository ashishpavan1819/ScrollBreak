import '../browser/wire.js';
import { DurableObject } from 'cloudflare:workers';
import { usage, SERVICES, calendarFor } from './policy.mjs';

export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.calendar = calendarFor(env.TIME_ZONE);
    this.resetDate = env.RESET_ON_DATE;
    this.sql.exec('CREATE TABLE IF NOT EXISTS sessions (service TEXT PRIMARY KEY, day INTEGER, used INTEGER, end INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS usage_sessions (service TEXT PRIMARY KEY, data TEXT NOT NULL)');
  }
  update(service, action, client='legacy', seq, pause=false) {
    // Accept the previous positional RPC format during a rolling Worker update.
    if (typeof action === 'boolean') action = pause ? 'pause' : action ? 'open' : 'status';
    const now=Date.now();
    if (this.resetDate && new Date(this.calendar(now).day * 86_400_000).toISOString().slice(0,10)===this.resetDate) {
      const initial=JSON.stringify(usage(null,null,now,'status',undefined,undefined,this.calendar).state);
      // One statement records the reset and replaces both balances atomically.
      this.sql.exec(`WITH fresh(service,data) AS (VALUES ('youtube',?),('instagram',?),('_reset',?))
        INSERT OR REPLACE INTO usage_sessions (service,data)
        SELECT service,data FROM fresh WHERE NOT EXISTS
        (SELECT 1 FROM usage_sessions WHERE service='_reset' AND data=?)`,
        initial,initial,this.resetDate,this.resetDate);
    }
    const row=this.sql.exec('SELECT data FROM usage_sessions WHERE service=?',service).toArray()[0];
    const legacy=row ? null : this.sql.exec('SELECT day,used,end FROM sessions WHERE service=?',service).toArray()[0];
    const previous=row ? JSON.parse(row.data) : null;
    const sequence=seq ?? ((previous?.clients?.legacy?.seq ?? 0)+1);
    const {state,result}=usage(previous,legacy,now,action,client,sequence,this.calendar);
    this.sql.exec('INSERT OR REPLACE INTO usage_sessions VALUES (?,?)',service,JSON.stringify(state));
    return result;
  }
}

export default {
  async fetch(req, env) {
    const url=new URL(req.url);
    if (url.protocol!=='https:' || url.pathname!=='/v3/sync' || url.search || req.method!=='POST')
      return new Response(null,{status:404});
    const reader=req.body?.getReader();
    if (!reader) return new Response(null,{status:400});
    const buffer=new Uint8Array(720);
    let size=0;
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      if (size+value.length>buffer.length) {
        await reader.cancel();
        return new Response(null,{status:413});
      }
      buffer.set(value,size);
      size+=value.length;
    }
    const packet=new TextDecoder().decode(buffer.subarray(0,size));
    let activity;
    try { activity=await ScrollBreakWire.open(env.PAIR_KEY,'request',packet); }
    catch { return new Response(null,{status:401}); }
    const {action,service,client,seq,time}=activity || {};
    const tracking = action === 'open' || action === 'pause';
    if (!SERVICES.includes(service) || !['open','pause','status','start','stop'].includes(action) ||
        !Number.isSafeInteger(time) || Math.abs(Date.now()-time)>120000 ||
        (tracking && (!/^[a-f0-9-]{36}$/i.test(client || '') || !Number.isSafeInteger(seq) || seq<1)))
      return new Response(null,{status:400});
    const ledger=env.LEDGER.get(env.LEDGER.idFromName('personal'));
    const result=await ledger.update(service,action,client,seq);
    const reply=await ScrollBreakWire.seal(env.PAIR_KEY,'response',{ref:packet.slice(0,16),result});
    return new Response(reply,{headers:{'Cache-Control':'no-store','Content-Type':'text/plain'}});
  }
};
