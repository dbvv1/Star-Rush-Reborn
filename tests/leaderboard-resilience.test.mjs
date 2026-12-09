import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {clientSource} from '../build.mjs';

const hooks=`window.boardQA={showBoard,loadBoard,chooseTrack,chooseMode,get boardRequest(){return boardRequest},get boardLocal(){return boardLocal},get boardMode(){return boardMode},get boardTrack(){return boardTrack}};`;
const compiled=new Map();

async function createClient(model,{runs=[],fetchImpl}={}){
 if(!compiled.has(model))compiled.set(model,(await build({stdin:{contents:clientSource(hooks,model),resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022',logLevel:'silent'})).outputFiles[0].text);
 const w=new Window({url:'https://board.test/'+(model==='road'?'':'legacy'),settings:{disableIframePageLoading:true,handleDisabledFileLoadingAsSuccess:true}});
 const data=new Map(),errors=[],fetches=[];
 const runsKey=model==='road'?'star-rush-runs-road-v2':'star-rush-runs-reborn';
 if(runs.length)data.set(runsKey,JSON.stringify(runs));
 let failRead=false;
 Object.defineProperty(w,'localStorage',{configurable:true,get:()=>({
  getItem:k=>{if(failRead&&k===runsKey)throw new Error('read blocked');return data.get(k)??null},
  setItem:(k,v)=>data.set(k,String(v))
 })});
 w.console.error=(...a)=>errors.push(a.join(' '));
 w.requestAnimationFrame=()=>1;
 let handler=fetchImpl||(async()=>new Response(JSON.stringify({runs:[]}),{status:200,headers:{'content-type':'application/json'}}));
 w.fetch=async(url,init)=>{fetches.push(String(url));return handler(String(url),init)};
 const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:()=>({width:10})},{get:(o,k)=>k in o?o[k]:()=>{}});
 w.HTMLCanvasElement.prototype.getContext=t=>t==='2d'?ctx:null;
 Object.defineProperties(w.HTMLElement.prototype,{clientWidth:{get(){return 1280}},clientHeight:{get(){return 720}}});
 w.document.write(readFileSync('game-shell.html','utf8').replace('<!--GAME_SCRIPT-->','').replace(/<iframe[^>]*id="spotifyPlayer"[^>]*><\/iframe>/g,'<div id="spotifyPlayer"></div>'));
 w.eval(compiled.get(model));
 assert.deepEqual(errors,[]);
 const $=id=>w.document.getElementById(id);
 return {w,q:w.boardQA,$,fetches,errors,setFetch(fn){handler=fn},setFailRead(v){failRead=v}};
}

function createWorkerHarness(worker){
 const db=new DatabaseSync(':memory:');
 for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+f,'utf8'));
 class Statement{
  constructor(sql,args=[]){this.sql=sql;this.args=args}
  bind(...a){return new Statement(this.sql,a)}
  async first(){return db.prepare(this.sql).get(...this.args)||null}
  async all(){return {results:db.prepare(this.sql).all(...this.args)}}
  async run(){db.prepare(this.sql).run(...this.args);return {success:true}}
 }
 const DB={prepare:s=>new Statement(s)};
 const raw=(path,{method='GET',body,headers={}}={},env={DB})=>worker.fetch(new Request('https://race.test'+path,{method,headers,body}),env);
 const json=async(path,opts,env)=>{const res=await raw(path,opts,env);return {status:res.status,data:await res.json()}};
 return {db,DB,raw,json};
}

test('road leaderboard clearly states saved local results only and never issues online requests',async t=>{
 const localRun={id:'r1',mode:'circuit',track:'coast-reborn',seed:73121,distance:4800,timeMs:84500,score:0,name:'Road Ace'};
 const env=await createClient('road',{runs:[localRun],fetchImpl:async()=>{throw new Error('must not fetch')}});
 t.after(()=>env.w.happyDOM.close());
 env.q.showBoard();
 await Promise.resolve();
 assert.equal(env.$('rankPanel').querySelector('.board-note').textContent,'当前赛道独立排名 · 仅显示本机已保存的成绩');
 assert.equal(env.fetches.length,0);
 assert.equal(env.$('rankRows').children.length,1);
 assert.match(env.$('rankRows').textContent,/Road Ace/);
 assert.equal(env.$('retryBoard').hidden,true);
 assert.deepEqual(env.errors,[]);
});

test('online leaderboard degrades safely across offline, timeout, 5xx and malformed JSON, with one-click retry and local switch',async t=>{
 const localRun={id:'l1',mode:'circuit',track:'coast-reborn',seed:73121,distance:4800,timeMs:91200,score:3200,name:'Local Backup'};
 const env=await createClient('legacy',{runs:[localRun]});
 t.after(()=>env.w.happyDOM.close());

 const badScenarios=[
  ['offline',async()=>{throw new Error('Failed to fetch')},/在线榜暂时未能加载/],
  ['timeout',async()=>{throw Object.assign(new Error('timed out'),{name:'TimeoutError'})},/在线榜加载超时/],
  ['http-503',async()=>new Response(JSON.stringify({error:'unavailable'}),{status:503}),/在线榜暂时未能加载/],
  ['broken-json',async()=>new Response('{corrupt-json',{status:200}),/在线榜暂时未能加载/],
  ['missing-runs',async()=>new Response(JSON.stringify({ok:true}),{status:200}),/在线榜暂时未能加载/],
  ['string-runs',async()=>new Response(JSON.stringify({runs:'not-an-array'}),{status:200}),/在线榜暂时未能加载/],
  ['null-entry',async()=>new Response(JSON.stringify({runs:[{name:'Good',mode:'circuit',distance:4800,timeMs:80000,score:100},null]}),{status:200}),/在线榜暂时未能加载/],
  ['nan-metric',async()=>new Response(JSON.stringify({runs:[{name:'BadNum',mode:'circuit',distance:4800,timeMs:'fast',score:100}]}),{status:200}),/在线榜暂时未能加载/],
 ];

 for(const [label,fn,pattern] of badScenarios){
  env.setFetch(fn);
  await env.q.loadBoard();
  assert.equal(env.$('rankRows').children.length,0,label+' must not leave partial DOM rows');
  assert.match(env.$('rankStatus').textContent,pattern,label+' status message');
  assert.equal(env.$('retryBoard').hidden,false,label+' exposes one-click retry');
 }

 // One-click retry recovers online results cleanly:
 env.setFetch(async()=>new Response(JSON.stringify({runs:[{name:'  Online\u0000Star  ',mode:'circuit',distance:4800,timeMs:78500,score:5400}]}),{status:200}));
 env.$('retryBoard').click();
 await new Promise(r=>setTimeout(r,10));
 assert.equal(env.$('retryBoard').hidden,true);
 assert.equal(env.$('rankRows').children.length,1);
 assert.match(env.$('rankRows').textContent,/OnlineStar/);
 assert.match(env.$('rankStatus').textContent,/在线 · 汐见海岸/);

 // Offline again -> seamless switch to local records hides retry and renders local rows:
 env.setFetch(async()=>{throw new Error('offline again')});
 await env.q.loadBoard();
 assert.equal(env.$('retryBoard').hidden,false);
 env.$('boardLocal').onclick();
 await new Promise(r=>setTimeout(r,10));
 assert.equal(env.$('retryBoard').hidden,true);
 assert.equal(env.$('rankRows').children.length,1);
 assert.match(env.$('rankRows').textContent,/Local Backup/);

 // Transient local read error also supports retry recovery without overwriting data:
 env.setFailRead(true);
 await env.q.loadBoard();
 assert.match(env.$('rankStatus').textContent,/暂时无法读取/);
 assert.equal(env.$('retryBoard').hidden,false);
 env.setFailRead(false);
 env.$('retryBoard').click();
 await new Promise(r=>setTimeout(r,10));
 assert.equal(env.$('retryBoard').hidden,true);
 assert.equal(env.$('rankRows').children.length,1);
 assert.deepEqual(env.errors,[]);
});

test('slow out-of-order online responses and late rejections never overwrite newer board views',async t=>{
 const localRun={id:'l2',mode:'circuit',track:'coast-reborn',seed:73121,distance:4800,timeMs:88000,score:2100,name:'Fresh Local'};
 const env=await createClient('legacy',{runs:[localRun]});
 t.after(()=>env.w.happyDOM.close());

 let resolveSlowCoast,rejectSlowEndless;
 env.setFetch(url=>{
  if(url.includes('mode=circuit&track=coast-reborn')){
   return new Promise(resolve=>{resolveSlowCoast=resolve});
  }
  if(url.includes('mode=endless')){
   return new Promise((_r,reject)=>{rejectSlowEndless=reject});
  }
  return Promise.resolve(new Response(JSON.stringify({runs:[{name:'Sakura Fast',mode:'circuit',distance:6400,timeMs:72000,score:8000}]}),{status:200}));
 });

 // 1) Start slow coast request, then switch to sakura track which finishes immediately:
 const firstPending=env.q.loadBoard();
 env.$('rankTrack').value='sakura-reborn';
 env.$('rankTrack').onchange();
 await new Promise(r=>setTimeout(r,10));
 assert.equal(env.$('rankRows').children.length,1);
 assert.match(env.$('rankRows').textContent,/Sakura Fast/);

 // Late resolution of older coast request must be ignored:
 resolveSlowCoast(new Response(JSON.stringify({runs:[{name:'Stale Coast',mode:'circuit',distance:4800,timeMs:99000,score:100}]}),{status:200}));
 await firstPending;
 await new Promise(r=>setTimeout(r,10));
 assert.equal(env.$('rankRows').children.length,1);
 assert.match(env.$('rankRows').textContent,/Sakura Fast/);
 assert.doesNotMatch(env.$('rankRows').textContent,/Stale Coast/);

 // 2) Start slow endless request, then switch to local board before endless rejects:
 env.$('boardEndless').onclick();
 env.$('boardLocal').onclick();
 await new Promise(r=>setTimeout(r,10));
 env.$('rankTrack').value='coast-reborn';
 env.$('rankTrack').onchange();
 await new Promise(r=>setTimeout(r,10));
 assert.match(env.$('rankRows').textContent,/Fresh Local/);
 assert.equal(env.$('retryBoard').hidden,true);

 rejectSlowEndless(new Error('late network failure'));
 await new Promise(r=>setTimeout(r,10));
 assert.match(env.$('rankRows').textContent,/Fresh Local/);
 assert.equal(env.$('retryBoard').hidden,true);
 assert.doesNotMatch(env.$('rankStatus').textContent,/未能加载/);
});

test('Worker /api/leaderboard rejects malformed/out-of-bounds/road payloads with 400 and clips nicknames safely',async()=>{
 const {default:worker}=await import('../dist/server/index.js');
 const h=createWorkerHarness(worker);
 try{
  // Missing DB returns 503, unsupported method returns 405:
  assert.equal((await h.json('/api/leaderboard',{method:'GET'},{})).status,503);
  assert.equal((await h.json('/api/leaderboard',{method:'DELETE'})).status,405);

  // Malformed JSON and non-object JSON return 400 (never 500/503):
  for(const badBody of ['{broken-json','','null','[]','123','"string"']){
   const res=await h.json('/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:badBody});
   assert.equal(res.status,400,`body ${badBody} must return 400`);
  }

  // Oversized payload > 4096 bytes returns 413 (both Content-Length and chunked stream without Content-Length):
  const huge=JSON.stringify({mode:'circuit',track:'coast-reborn',seed:1,distance:1000,timeMs:50000,score:100,name:'x'.repeat(5000)});
  assert.equal((await h.json('/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:huge})).status,413);
  let pulledChunks=0,streamCancelled=false;
  const enc=new TextEncoder();
  const oversizedStream=new ReadableStream({
   pull(controller){
    pulledChunks++;
    if(pulledChunks<=3)controller.enqueue(enc.encode('x'.repeat(2500)));
    else controller.close();
   },
   cancel(){streamCancelled=true;}
  });
  const streamRes=await worker.fetch(new Request('https://star.test/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:oversizedStream,duplex:'half'}),{DB:h.DB});
  assert.equal(streamRes.status,413,'chunked stream without Content-Length aborts with 413 once >4096 bytes arrive');
  assert.equal(pulledChunks,2,'stream reader stops immediately on the chunk that exceeds 4096 bytes without draining chunk 3');
  assert.equal(streamCancelled,true,'oversized request body stream is cancelled promptly');

  // GET validation: unknown mode or unknown/road track returns 400; valid endless with UI track succeeds:
  assert.equal((await h.json('/api/leaderboard?mode=road&track=coast-reborn')).status,400);
  assert.equal((await h.json('/api/leaderboard?mode=circuit&track=unknown-track')).status,400);
  assert.equal((await h.json('/api/leaderboard?mode=circuit&track=road-v2-coast-reborn')).status,400);
  assert.equal((await h.json('/api/leaderboard?mode=endless&track=unknown-track')).status,400);
  assert.equal((await h.json('/api/leaderboard?mode=endless&track=coast-reborn')).status,200);

  // POST validation: unknown mode/track, road-only/illegal fields, non-numbers, negatives, 0ms circuit, huge integers, bad id:
  const valid={id:'valid-run-01',name:'Valid',mode:'circuit',track:'coast-reborn',seed:73121,distance:4800,timeMs:72500,score:4200};
  const invalidPayloads=[
   {...valid,mode:'road'},
   {...valid,mode:undefined},
   {...valid,track:'mars-circuit'},
   {...valid,track:'road-v2-coast-reborn'},
   {...valid,mode:'endless',track:'coast-reborn'},
   {...valid,roadDriving:true},
   {...valid,drivingRevision:'road-v2'},
   {...valid,dnf:true},
   {...valid,origin:'attract-demo'},
   {...valid,origin:'replay'},
   {...valid,unexpectedField:1},
   {...valid,distance:-1},
   {...valid,distance:0},
   {...valid,timeMs:0},
   {...valid,distance:null},
   {...valid,timeMs:'72500'},
   {...valid,score:true},
   {...valid,seed:[]},
   {...valid,distance:10_000_001},
   {...valid,timeMs:86_400_001},
   {...valid,score:Number.MAX_SAFE_INTEGER},
   {...valid,seed:4_294_967_296},
   {...valid,name:12345},
   {...valid,id:''},
   {...valid,id:'bad id with spaces'},
   {...valid,id:'a'.repeat(81)},
  ];
  for(const payload of invalidPayloads){
   const res=await h.json('/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
   assert.equal(res.status,400,`payload ${JSON.stringify(payload)} must return 400`);
  }

  // Overlong nickname + control characters clipped to 16 chars; blank control-only falls back to 匿名车手:
  const clipped=await h.json('/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
   ...valid,id:'clip-run-01',name:'  \u0000\u0007AlphaBravoCharlieDeltaEcho  '
  })});
  assert.equal(clipped.status,200);
  const anon=await h.json('/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
   ...valid,id:'anon-run-02',timeMs:73500,name:' \u0000\u001f '
  })});
  assert.equal(anon.status,200);
  const endlessOk=await h.json('/api/leaderboard',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
   id:'endless-run-01',name:'Cruiser',mode:'endless',track:'endless-reborn',seed:12345,distance:0,timeMs:0,score:0
  })});
  assert.equal(endlessOk.status,200);

  const board=await h.json('/api/leaderboard?mode=circuit&track=coast-reborn');
  assert.equal(board.status,200);
  assert.deepEqual(board.data.runs.map(r=>[r.name,r.timeMs]),[
   ['AlphaBravoCharli',72500],
   ['匿名车手',73500],
  ]);
  const endlessBoard=await h.json('/api/leaderboard?mode=endless&track=coast-reborn');
  assert.equal(endlessBoard.status,200);
  assert.equal(endlessBoard.data.runs.length,1);
  assert.equal(endlessBoard.data.runs[0].name,'Cruiser');
 }finally{
  h.db.close();
 }
});
