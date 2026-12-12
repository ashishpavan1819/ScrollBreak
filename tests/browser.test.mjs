import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const read=name=>fs.readFileSync(new URL('../browser/'+name,import.meta.url),'utf8');
test('viewer identity distinguishes two channels under the same Google account', async () => {
  const box=vm.createContext({crypto:webcrypto,TextEncoder});
  vm.runInContext(read('identity.js'),box);
  const sample=(id,logged=true)=>[{textContent:'ytcfg.set('+JSON.stringify({LOGGED_IN:logged,DATASYNC_ID:id})+');'}];
  const study=await box.viewerDigest(sample('123||456'));
  assert.equal(study.length,64);
  assert.equal(await box.viewerDigest([...sample('123||456'),...sample('987||456')]),'');
  assert.notEqual(study,await box.viewerDigest(sample('987||456')));
  assert.equal(await box.viewerDigest(sample('123||456',false)),'');
  assert.equal(await box.viewerDigest([{textContent:'{"ownerChannelId":"123||456"}'}]),'');
});
test('closing rechecks tab host and originating document', async () => {
  let url='https://www.youtube.com/watch?v=x',same=true;
  const removed=[];
  const chrome={runtime:{onMessage:{addListener(){}}},tabs:{get:async()=>({url,id:4}),sendMessage:async()=>({same}),remove:async id=>removed.push(id)}};
  const box=vm.createContext({chrome,URL});
  vm.runInContext(read('background.js'),box);
  const sender={frameId:0,tab:{id:4},url};
  const close=()=>box.handle({type:'close',page:'doc'},sender);
  url='https://example.org/video'; await close();
  url='https://youtube.com.example.org'; await close();
  url=sender.url; same=false; await close();
  assert.deepEqual(removed,[]);
  same=true; await close();
  assert.deepEqual(removed,[4]);
});
async function simulateContent({host='www.youtube.com',path='/watch',study='',viewer='',mode='active'}={}) {
  const handlers={}, messages=[], elements=[], timers=[];
  const document={hidden:false,readyState:'complete',hasFocus:()=>true,querySelectorAll:()=>[],
    documentElement:{append(el){el.isConnected=true;}},addEventListener(name,fn){handlers[name]=fn;},
    createElement(){const el={style:{},remove(){this.isConnected=false;}};elements.push(el);return el;}};
  let now=1000;
  const box=vm.createContext({document,location:{hostname:host,pathname:path},window:{addEventListener(name,fn){handlers[name]=fn;}},
    ACTORS:{Naruto:""},crypto:webcrypto,chrome:{storage:{local:{get:async()=>({study})},onChanged:{addListener(){}}},
      runtime:{onMessage:{addListener(){}},sendMessage:async m=>{if(m.type==="actor")return {actor:"Naruto"};messages.push(m);return {mode:now>=1201000 ? "cooldown" : mode,now:now-950,until:1200050};}}},
    Date:{now:()=>now},clearTimeout(){},setTimeout(fn,delay){if(delay===820)queueMicrotask(fn);else timers.push({fn,delay});},
    matchMedia:()=>({matches:false}),playCurtain:()=>{messages.push({type:'animation'});return {finished:Promise.resolve(),remove(){}};},
    viewerDigest:async()=>viewer,queueMicrotask});
  vm.runInContext(read('content.js'),box);
  await new Promise(setImmediate);
  return {messages,timers,elements,handlers,setMode(next){mode=next;},async switchViewer(next) {
    handlers['yt-navigate-start'](); viewer=next; handlers['yt-navigate-finish']();
    await new Promise(setImmediate);
  },advance(ms){now+=ms;},async expire(){now+=1200000;await timers.find(t=>t.delay===1200000).fn();}};
}
test('active pages paint shared time remaining and exempt or blocked pages have no countdown',async()=>{
  const live=await simulateContent();
  const badge=live.elements.find(el=>el.textContent==='20:00 left');
  assert.ok(badge?.isConnected);
  live.advance(65000);
  live.timers.find(timer=>timer.delay===1000).fn();
  assert.equal(badge.textContent,'18:55 left');
  await live.expire();
  assert.equal(badge.isConnected,false);
  for (const options of [{study:'abc',viewer:'abc'},{mode:'cooldown'},{mode:'daily-limit'}]) {
    const state=await simulateContent(options);
    assert.ok(!state.elements.some(el=>el.textContent?.endsWith(' left')));
  }
});
test('stopped viewing leaves playback open and picks up Start on the next heartbeat', async()=>{
  const live=await simulateContent({mode:'stopped'});
  assert.deepEqual(live.messages.map(m=>m.type),['open']);
  assert.ok(!live.elements.some(el=>el.isConnected));
  live.setMode('active');
  await live.timers.find(t=>t.delay===5000).fn();
  assert.ok(live.elements.some(el=>el.textContent==='20:00 left' && el.isConnected));
});

test('study channel and account switcher leave the counter untouched', async()=>{
  for(const opts of [{study:'abc',viewer:'abc'},{study:'abc',viewer:'',mode:'cooldown'},{path:'/channel_switcher'},{path:'/account/'}]) {
    const {messages}=await simulateContent(opts);assert.deepEqual(messages,[]);
  }
});
test('a confirmed regular channel counts, animates at expiry, and requests closure in order', async()=>{
  const state=await simulateContent({study:'abc',viewer:'regular'});await state.expire();
  assert.deepEqual(state.messages.map(m=>m.type),['open','open','pause','animation','close']);
});
test('switching away from a regular channel cancels its active cutoff',async()=>{
  for (const viewer of ['study','']) {
    const state=await simulateContent({study:'study',viewer:'regular'});
    await state.switchViewer(viewer);
    await state.expire();
    assert.deepEqual(state.messages.map(m=>m.type),['open','pause']);
    assert.ok(!state.elements.some(el=>el.isConnected));
  }
});
test('closing or backgrounding a tab releases its lease once; foregrounding resumes', async()=>{
  const {handlers,messages}=await simulateContent();
  handlers.blur();
  handlers.pagehide();
  handlers.pageshow();
  await new Promise(setImmediate);
  assert.deepEqual(messages.map(m=>[m.type,m.seq]),[['open',1],['pause',2],['open',3]]);
});
test('Instagram still closes during cooldown when a study channel is configured',async()=>{
  const {messages}=await simulateContent({host:'www.instagram.com',study:'abc',viewer:'abc',mode:'cooldown'});
  assert.deepEqual(messages.map(m=>m.type),['open','pause','animation','close']);
});
test('close waits for the warning and the final button press', async () => {
  const animations = [];
  let finishPress;
  const lastFrame = new Promise(done => { finishPress = done; });
  function sprite() {
    return {offsetLeft:560, clientWidth:1000, querySelector:sprite,
      animate(frames,timing) {animations.push({frames,timing});return {finished:lastFrame};}};
  }
  const shadow={querySelector:sprite,querySelectorAll:()=>[sprite(),sprite()]};
  const host={style:{},attachShadow:()=>shadow};
  const box=vm.createContext({document:{createElement:()=>host,documentElement:{append(){}}},
    matchMedia:()=>({matches:false})});
  vm.runInContext(read('actors.js'),box);
  vm.runInContext(read('curtain.js'),box);
  const sequence=box.playCurtain('Your session is over.','Naruto');
  const walk=animations[0], warning=animations.at(-3), press=animations.at(-1);
  assert.equal(walk.frames[0].transform,'translateX(444px)');
  assert.equal(warning.timing.delay,walk.timing.duration);
  assert.ok(press.timing.delay-warning.timing.delay>=2400);
  let closed=false;
  sequence.finished.then(()=>{closed=true;});
  await Promise.resolve();assert.equal(closed,false);
  finishPress();await sequence.finished;assert.equal(closed,true);
});
test('overlapping popups draw five unique actors per round across worker restarts',async()=>{
  let data={};
  function worker(){
    const chrome={storage:{local:{get:async()=>data,set:async update=>{data=update;}}},
      runtime:{onMessage:{addListener(){}}}};
    const box=vm.createContext({chrome});
    vm.runInContext(read('background.js'),box);
    return box;
  }
  let previous;
  for(let round=0;round<12;round++){
    const box=worker();
    const draws=await Promise.all(Array.from({length:5},()=>box.nextActor()));
    const names=draws.map(draw=>draw.actor);
    assert.deepEqual(names.toSorted(),['Asta','Deku','Ichigo','Luffy','Naruto']);
    assert.notEqual(names[0],previous);
    previous=names[4];
  }
});

test('viewer configuration may follow other calls or span lines', () => {
  const box = vm.createContext({});
  vm.runInContext(read('identity.js'), box);
  const config = id => 'ytcfg.set(' + JSON.stringify({LOGGED_IN:true,DATASYNC_ID:id}, null, 2) + ');';
  const viewer = textContent => box.viewerContext([{textContent}]);
  assert.equal(viewer('ytcfg.set({});' + config('123||456')), '123||456');
  assert.equal(viewer(config('123||456') + config('789||456')), '');
});

test('opening another YouTube video rechecks the limit without a checking overlay', async () => {
  const live = await simulateContent();
  await live.switchViewer('regular');
  assert.equal(live.messages.filter(m => m.type === 'open').length, 2);
  assert.ok(live.elements.every(el => !el.textContent?.includes('Checking')));
});

test('only the extension popup can ask the background worker to verify and save pairing', async () => {
  let listener;
  const url='chrome-extension://test/settings.html';
  const calls=[];
  const box=vm.createContext({
    chrome:{runtime:{getURL:()=>url,onMessage:{addListener:fn=>{listener=fn;}}}},
    pairingStore:{save:async()=>calls.push('save')},
    ScrollBreakWire:{exchange:async()=>calls.push('verify')}
  });
  vm.runInContext(read('background.js'),box);
  const message={type:'pair',endpoint:'https://unit.workers.dev',key:'fixture'};
  assert.equal(listener(message,{url:'https://www.youtube.com'},()=>{}),false);
  const response=await new Promise(resolve=>assert.equal(listener(message,{url},resolve),true));
  assert.equal(response.paired,true);
  assert.deepEqual(calls,['verify','save']);
  box.ScrollBreakWire.exchange=async()=>{throw Error('Worker rejected the key');};
  const rejected=await new Promise(resolve=>listener(message,{url},resolve));
  assert.match(rejected.error,/rejected/);
  assert.deepEqual(calls,['verify','save']);
});

test('Safari account navigation displays setup before asking for a key and saves a verified pairing',async()=>{
  const file=fs.readFileSync(new URL('../userscripts/ScrollBreak.user.js',import.meta.url),'utf8');
  const location={pathname:'/'}, events={}, fields={}, writes=[];
  const panel={attachShadow:()=>({querySelector:k=>fields[k]??={}}),remove(){this.isConnected=false;},style:{}};
  let prompts=0;
  const box={service:'youtube',location,document:{
    createElement:()=>panel,documentElement:{append:p=>{p.isConnected=true;}},
    addEventListener:(k,f)=>{events[k]=f;}
  },window:{addEventListener:(k,f)=>{events[k]=f;},prompt:()=>{prompts++;return 'fixture';}},
    GM:{getValue:async()=>null,setValue:async(k,v)=>writes.push(k)},
    workerOrigin:x=>x,userscriptSync:async()=>({mode:'ready'})};
  vm.runInNewContext(file.slice(file.indexOf('const setupUrl ='),file.indexOf('const chrome =')),box);
  location.pathname='/account/';
  events['yt-navigate-finish']();
  assert.equal(panel.isConnected,true);
  assert.equal(prompts,0);
  fields.input.value='https://unit.workers.dev';
  await fields['.pair'].onclick({isTrusted:true});
  assert.deepEqual(writes,['pairing','key']);
  assert.match(fields.p.textContent,/Connected/);
  box.userscriptSync=async()=>{throw Error('No response');};
  await fields['.check'].onclick({isTrusted:true});
  assert.match(fields.p.textContent,/still saved/);
  assert.deepEqual(writes,['pairing','key']);
  assert.equal(prompts,1);
  box.userscriptSync=async()=>({mode:'ready'});
  await fields['.check'].onclick({isTrusted:true});
  assert.match(fields.p.textContent,/Connected/);
  fields.select={value:'instagram',options:[{text:'Instagram'}],selectedIndex:0};
  const commands=[];
  box.userscriptSync=async(_endpoint,_key,activity)=>{
    commands.push([activity.action,activity.service]);
    return {mode:activity.action==='stop' ? 'stopped' : 'ready'};
  };
  await fields['.stop'].onclick({isTrusted:false});
  await fields['.stop'].onclick({isTrusted:true});
  await fields['.start'].onclick({isTrusted:true});
  assert.deepEqual(commands,[['stop','instagram'],['start','instagram']]);
  location.pathname='/shorts/video';
  events['yt-navigate-finish']();
  assert.equal(panel.isConnected,false);
});

test('toolbar timer controls switch between Stop and Start for the selected service',async()=>{
  function element() {
    return {children:[],setAttribute(){},append(node){this.children.push(node);},
      replaceChildren(){this.children=[];}};
  }
  const fields={};
  const get=id=>fields[id]??=element();
  const commands=[];
  const stopped=new Set();
  const box=vm.createContext({
    document:{getElementById:get,createElement:element,querySelector:get},
    pairingStore:{load:async()=>({endpoint:'fixture',key:'fixture'})},
    ScrollBreakWire:{async exchange(_endpoint,_key,{action,service}) {
      if (action!=='status') commands.push([action,service]);
      if (action==='stop') stopped.add(service);
      if (action==='start') stopped.delete(service);
      return {mode:stopped.has(service) ? 'stopped':'ready',used:0,until:0};
    }}
  });
  vm.runInContext(read('settings.js'),box);
  await new Promise(setImmediate);
  const button=index=>fields.scores.children[index].children[0];
  assert.equal(button(1).textContent,'Stop timer');
  await button(1).onclick();
  assert.equal(button(1).textContent,'Start timer');
  assert.equal(button(0).textContent,'Stop timer');
  await button(1).onclick();
  assert.deepEqual(commands,[['stop','instagram'],['start','instagram']]);
});
