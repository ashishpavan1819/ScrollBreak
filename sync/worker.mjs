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
  update(service, open, client='legacy', seq, pause=false) {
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
    const {state,result}=usage(previous,legacy,now,pause?'pause':open?'open':'status',client,sequence,this.calendar);
    this.sql.exec('INSERT OR REPLACE INTO usage_sessions VALUES (?,?)',service,JSON.stringify(state));
    return result;
  }
}

export default {
  async fetch(req, env) {
    if (!env.PAIR_KEY || req.headers.get('authorization') !== 'Bearer ' + env.PAIR_KEY)
      return new Response('Pairing key required', {status:401});
    const [empty, api, action, service, ...extra] = new URL(req.url).pathname.split('/');
    if (empty || extra.length || !['v1','v2'].includes(api) || !SERVICES.includes(service) ||
        !((action === 'open' || (api === 'v2' && action === 'pause')) && req.method === 'POST' || action === 'status' && req.method === 'GET'))
      return new Response('Unknown route', {status:404});
    let id,seq;
    if (api==='v2' && action!=='status') {
      id=req.headers.get('x-scrollbreak-client');
      const raw=req.headers.get('x-scrollbreak-seq');
      seq=Number(raw);
      if (!/^[a-f0-9-]{36}$/i.test(id || '') || !raw || !Number.isSafeInteger(seq) || seq<1)
        return new Response('Invalid activity identifier',{status:400});
    }
    const ledger = env.LEDGER.get(env.LEDGER.idFromName('personal'));
    return Response.json(await ledger.update(service, action === 'open', id,seq,action==='pause'), {headers:{'Cache-Control':'no-store'}});
  }
};
