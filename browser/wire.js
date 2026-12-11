// Shared with the sync Worker and the standalone Safari userscript.
globalThis.ScrollBreakWire = (() => {
  const utf8 = new TextEncoder();
  const size = 512;
  async function cipher(secret) {
    if (typeof secret==='object' && secret?.type==='secret') return secret;
    if (!/^[0-9a-f]{64}$/i.test(secret)) throw Error('Enter a random 64-character hex pairing key.');
    const bytes = Uint8Array.from(secret.match(/../g), pair => parseInt(pair,16));
    return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
  }
  async function seal(secret, direction, object) {
    const json = utf8.encode(JSON.stringify(object));
    if (json.length > size) throw Error('Sync packet too large.');
    const plain = new Uint8Array(size).fill(32);
    plain.set(json);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const options = {name:'AES-GCM',iv,additionalData:utf8.encode('scrollbreak-v3-'+direction)};
    const encrypted = await crypto.subtle.encrypt(options,await cipher(secret),plain);
    return btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)));
  }
  async function open(secret,direction,packet) {
    if (typeof packet !== 'string' || packet.length !== 720) throw Error('Invalid sync packet.');
    const bytes = Uint8Array.from(atob(packet), c=>c.charCodeAt(0));
    const options = {name:'AES-GCM',iv:bytes.slice(0,12),additionalData:utf8.encode('scrollbreak-v3-'+direction)};
    const plain = await crypto.subtle.decrypt(options,await cipher(secret),bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  const timeoutMs=25000;
  function httpError(status) {
    if (status===401) return Error('The Worker rejected the key. Use the same 64-character PAIR_KEY configured on this Worker.');
    if (status===404) return Error('Sync endpoint missing (404). Check the Worker address and deploy ScrollBreak 1.12 or later.');
    if (status===400) return Error('Worker rejected the request (400). Check automatic date and time on this device.');
    if (!status) return Error('No response from the Worker. Check connectivity and permission to access its address.');
    return Error('Worker returned HTTP '+status+'.');
  }
  async function exchange(endpoint,key,activity,send) {
    const origin = new URL(endpoint);
    if (origin.protocol!=='https:' || !origin.hostname.endsWith('.workers.dev') ||
        origin.origin!==endpoint) throw Error('Invalid Worker address.');
    const {action,service,client,seq}=activity;
    const data={action,service,time:Date.now()};
    if (action!=='status') Object.assign(data,{client,seq});
    const request=await seal(key,'request',data);
    const url=endpoint+'/v3/sync';
    const packet=send ? await send(url,request) : await (async () => {
      const r=await fetch(url,{method:'POST',body:request,credentials:'omit',redirect:'error',
        referrerPolicy:'no-referrer',cache:'no-store',keepalive:true,signal:AbortSignal.timeout(timeoutMs)});
      if (!r.ok) throw httpError(r.status);
      return r.text();
    })();
    const response=await open(key,'response',packet);
    if (response.ref!==request.slice(0,16)) throw Error('Sync response mismatch.');
    return response.result;
  }
  return {cipher,seal,open,exchange,httpError,timeoutMs};
})();
