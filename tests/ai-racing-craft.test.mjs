import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {Window} from 'happy-dom';
import {clientSource} from '../build.mjs';

const DT=1/120,CAR_HALF_S=1.57,CAR_HALF_L=.91,RAIL_INNER=8.045;
const TRACK_IDS=['coast-reborn','sakura-reborn','academy-reborn'];
const MODES=[
 {label:'road',model:'road',query:'',power:false},
 {label:'power-tires-v1',model:'road',query:'?handling=power-tires-v1',power:true},
 {label:'legacy',model:'legacy',query:'',power:false},
];
const d2=(a,b)=>a[0]*b[0]+a[1]*b[1];
const lateralExtent=yaw=>Math.abs(Math.sin(yaw))*CAR_HALF_S+Math.abs(Math.cos(yaw))*CAR_HALF_L;

function obbOverlapDepth(a,b,courseDelta){
 const ds=courseDelta(a.s,b.s),dl=a.l-b.l;
 if(Math.abs(ds)>3.7||Math.abs(dl)>3.7)return 0;
 const axA=[[Math.cos(a.yaw),Math.sin(a.yaw)],[-Math.sin(a.yaw),Math.cos(a.yaw)]];
 const axB=[[Math.cos(b.yaw),Math.sin(b.yaw)],[-Math.sin(b.yaw),Math.cos(b.yaw)]];
 let pen=Infinity;
 for(const n of [axA[0],axA[1],axB[0],axB[1]]){
  const ar=Math.abs(d2(axA[0],n))*CAR_HALF_S+Math.abs(d2(axA[1],n))*CAR_HALF_L;
  const br=Math.abs(d2(axB[0],n))*CAR_HALF_S+Math.abs(d2(axB[1],n))*CAR_HALF_L;
  const depth=ar+br-Math.abs(d2([ds,dl],n));
  if(depth<=0)return 0;
  if(depth<pen)pen=depth;
 }
 return pen;
}

function assertCarFiniteAndBounded(car,power,tag){
 for(const key of ['s','l','vS','vL','speed','yaw','spin']){
  assert.ok(Number.isFinite(car[key]),`${tag} non-finite ${key}=${car[key]}`);
 }
 assert.ok(Math.abs(car.spin)<=3.5,`${tag} unbounded spin=${car.spin}`);
 assert.ok(Math.abs(car.l)<=RAIL_INNER+1e-3,`${tag} |l|=${Math.abs(car.l)} exceeded RAIL_INNER`);
 const outer=Math.abs(car.l)+lateralExtent(car.yaw);
 assert.ok(outer<=RAIL_INNER+1e-3,`${tag} OBB outer=${outer} exceeded RAIL_INNER`);
 if(power&&car.roadLoads){
  const wheels=[...car.roadLoads.front,...car.roadLoads.rear];
  assert.ok(wheels.every(n=>Number.isFinite(n)&&n>=0),`${tag} invalid wheel loads`);
  assert.ok(Math.abs(wheels.reduce((s,n)=>s+n,0)-220*9.81)<1e-7,`${tag} wheel load sum drift`);
  assert.ok(Number.isFinite(car.roadAx)&&Number.isFinite(car.roadAy),`${tag} non-finite roadAx/Ay`);
 }
}

const HOOKS=`window.craftQA={
 player,input,physics,start,reset,updateDrivingAssists,updateRaceFeatures,resolveContacts,
 rivalRoadControls,RoadVehicleModel,
 road,atRoad,courseDelta,raceDistance,skids,captureRuntime,
 get bots(){return raceBots},
 get state(){return state},set state(v){state=v},
 set demo(v){demoDriving=v},set assisted(v){assistedSteer=v},
 get elapsed(){return elapsed},get dnf(){return raceDNF},
 get circuitLength(){return CIRCUIT_LENGTH},
 choose(id,ev='race'){activeTrackId=id;raceMode='circuit';eventType=ev;start();state='running';demoDriving=false;assistedSteer=null;}
};`;

const compiledBundles=new Map();
async function getBundle(model){
 if(!compiledBundles.has(model)){
  const built=await build({
   stdin:{contents:clientSource(HOOKS,model),resolveDir:process.cwd(),loader:'js'},
   bundle:true,write:false,format:'iife',target:'es2022',logLevel:'silent',
  });
  compiledBundles.set(model,built.outputFiles[0].text);
 }
 return compiledBundles.get(model);
}

const shellHtml=readFileSync('game-shell.html','utf8')
 .replace('<!--GAME_SCRIPT-->','')
 .replace(/<iframe[^>]*id="spotifyPlayer"[^>]*><\/iframe>/g,'<div id="spotifyPlayer"></div>');

const harnesses=new Map();
async function getHarness(mode){
 if(!harnesses.has(mode.label)){
  const w=new Window({
   url:'http://race.test/'+mode.query,
   settings:{disableIframePageLoading:true,handleDisabledFileLoadingAsSuccess:true},
  });
  const errors=[];
  w.console.error=(...a)=>errors.push(a.map(String).join(' '));
  w.requestAnimationFrame=()=>1;
  w.fetch=async()=>new Response(JSON.stringify({runs:[]}),{headers:{'content-type':'application/json'}});
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:()=>({width:10})},{get:(o,k)=>k in o?o[k]:()=>{}});
  w.HTMLCanvasElement.prototype.getContext=t=>t==='2d'?ctx:null;
  Object.defineProperties(w.HTMLElement.prototype,{clientWidth:{get(){return 1280}},clientHeight:{get(){return 720}}});
  w.document.write(shellHtml);
  w.eval(await getBundle(mode.model));
  assert.equal(errors.length,0,errors.join('\n'));
  harnesses.set(mode.label,{w,q:w.craftQA,errors});
 }
 return harnesses.get(mode.label);
}

after(async()=>{
 for(const {w} of harnesses.values())await w.happyDOM.close();
 harnesses.clear();
});

async function withHarness(mode,fn){
 const {q,errors}=await getHarness(mode);
 await fn(q,errors);
 assert.equal(errors.length,0,errors.join('\n'));
}

function holdCruisePlayer(q,targetSpeed,targetLane){
 const p=q.player,r=q.road(p.s),look=q.atRoad(p.s+15,targetLane,0),here=q.atRoad(p.s,p.l,0);
 const d=[look[0]-here[0],look[1]-here[1],look[2]-here[2]];
 const heading=Math.atan2(d[0]*r.R[0]+d[2]*r.R[2],d[0]*r.T[0]+d[2]*r.T[2]);
 const err=Math.atan2(Math.sin(heading-p.yaw),Math.cos(heading-p.yaw));
 q.assisted=Math.max(-1,Math.min(1,err*2.4));
 q.input.gas=p.speed<targetSpeed-.2;
 q.input.brake=p.speed>targetSpeed+.4;
}

test('1. 4-car grid launch, Turn-1 squeeze and 2D body contact impulse/cooldown remain bounded and deterministic',async()=>{
 for(const mode of MODES){
  await withHarness(mode,async q=>{
   q.choose('coast-reborn','race');
   Object.assign(q.player,{s:40,l:-.4,vS:20,vL:2.2,speed:Math.hypot(20,2.2),yaw:.08,spin:0,contactSound:0});
   Object.assign(q.bots[0],{s:41.2,l:1.1,vS:16,vL:-1.8,speed:Math.hypot(16,-1.8),yaw:-.06,spin:0,contactSound:0});
   q.input.gas=true;q.input.brake=false;q.assisted=0;
   q.physics(DT);
   assert.equal(obbOverlapDepth(q.player,q.bots[0],q.courseDelta),0,`${mode.label} contact must separate cleanly`);
   assert.ok(q.player.contactSound>0&&q.player.contactSound<=.16,`${mode.label} player contact audio cooldown must arm`);
   assert.ok(Math.abs(q.player.spin)<=1.85&&Math.abs(q.bots[0].spin)<=1.85,`${mode.label} bounded contact spin`);
   assertCarFiniteAndBounded(q.player,mode.power,`${mode.label}:contact-player`);
   assertCarFiniteAndBounded(q.bots[0],mode.power,`${mode.label}:contact-bot0`);

   for(const track of TRACK_IDS){
    const runLaunch=()=>{
     q.choose(track,'race');
     let maxPen=0,maxAbsL=0,minCenterDist=Infinity;
     for(let tick=0;tick<120*16&&q.state==='running';tick++){
      const targetLane=Math.sin(tick/95)*1.8;
      holdCruisePlayer(q,mode.model==='legacy'?44:25.5,targetLane);
      q.physics(DT);
      const cars=[q.player,...q.bots.filter(b=>b.finishAt===null)];
      for(const c of cars){
       assertCarFiniteAndBounded(c,mode.power,`${mode.label}:${track}:launch:t${tick}`);
       maxAbsL=Math.max(maxAbsL,Math.abs(c.l));
      }
      for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
       maxPen=Math.max(maxPen,obbOverlapDepth(cars[i],cars[j],q.courseDelta));
       minCenterDist=Math.min(minCenterDist,Math.hypot(q.courseDelta(cars[i].s,cars[j].s),cars[i].l-cars[j].l));
      }
     }
     return {
      maxPen,maxAbsL,minCenterDist,
      snapshot:[q.player,...q.bots].map(c=>[+c.s.toFixed(6),+c.l.toFixed(6),+c.yaw.toFixed(6),+c.speed.toFixed(6)]),
     };
    };
    const first=runLaunch();
    if(track==='coast-reborn'){
     const second=runLaunch();
     assert.deepEqual(first.snapshot,second.snapshot,`${mode.label}:${track} launch must be deterministic`);
    }
    assert.ok(first.maxPen<=.03,`${mode.label}:${track} deep overlap ${first.maxPen}`);
    assert.ok(first.maxAbsL<=RAIL_INNER+1e-3,`${mode.label}:${track} rail breach ${first.maxAbsL}`);
   }
  });
 }
});

test('2. Slow lane-occupying car triggers AI lateral lane-change overtake instead of sustained rear-ending',async()=>{
 for(const mode of MODES){
  await withHarness(mode,async q=>{
   const cruiseSpeed=mode.model==='legacy'?21:11.5;
   for(const track of TRACK_IDS){
    q.choose(track,'race');
    const blockLane=track==='sakura-reborn'?1.2:-1.4;
    Object.assign(q.player,{s:26,l:blockLane,vS:cruiseSpeed,vL:0,speed:cruiseSpeed,yaw:0,velocityYaw:0});
    for(let i=0;i<q.bots.length;i++){
     const b=q.bots[i];
     Object.assign(b,{s:2-i*6.5,l:blockLane+(i-1)*.25,targetLane:blockLane,vS:cruiseSpeed+4,vL:0,speed:cruiseSpeed+4,yaw:0});
    }
    let maxPen=0,playerContactTicks=0;
    const maxLatOffset=[0,0,0];
    for(let tick=0;tick<120*22&&q.state==='running';tick++){
     holdCruisePlayer(q,cruiseSpeed,blockLane);
     q.physics(DT);
     const cars=[q.player,...q.bots.filter(b=>b.finishAt===null)];
     for(const c of cars)assertCarFiniteAndBounded(c,mode.power,`${mode.label}:${track}:overtake:t${tick}`);
     for(const b of q.bots){
      if(Math.abs(q.courseDelta(b.s,q.player.s))<6)maxLatOffset[b.index]=Math.max(maxLatOffset[b.index],Math.abs(b.l-q.player.l));
      if(obbOverlapDepth(q.player,b,q.courseDelta)>0)playerContactTicks++;
     }
     for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
      maxPen=Math.max(maxPen,obbOverlapDepth(cars[i],cars[j],q.courseDelta));
     }
    }
    for(const b of q.bots){
     assert.ok(b.s>q.player.s+10,`${mode.label}:${track} bot ${b.index} failed to overtake slow car (bot.s=${b.s}, player.s=${q.player.s})`);
     assert.ok(maxLatOffset[b.index]>=1.85,`${mode.label}:${track} bot ${b.index} did not merge laterally (${maxLatOffset[b.index]})`);
    }
    assert.ok(playerContactTicks<=8,`${mode.label}:${track} sustained rear-end pushing (${playerContactTicks} ticks)`);
    assert.ok(maxPen<=.03,`${mode.label}:${track} overtake overlap ${maxPen}`);
   }
  });
 }
});

test('3. Blocked-corridor lead-car braking triggers anticipatory AI deceleration with bounded closing speed',async()=>{
 for(const mode of MODES){
  await withHarness(mode,async q=>{
   const fast=mode.model==='legacy'?40:23.5,slow=mode.model==='legacy'?14:7.5;
   for(const track of TRACK_IDS){
    q.choose(track,'race');
    Object.assign(q.player,{s:90,l:0,vS:fast*.82,vL:0,speed:fast*.82,yaw:0,velocityYaw:0});
    Object.assign(q.bots[0],{s:90.4,l:-3.3,targetLane:-3.3,vS:fast*.82,vL:0,speed:fast*.82,yaw:0});
    Object.assign(q.bots[1],{s:90.4,l:3.3,targetLane:3.3,vS:fast*.82,vL:0,speed:fast*.82,yaw:0});
    const chaser=q.bots[2];
    Object.assign(chaser,{s:74,l:.1,targetLane:.1,vS:fast,vL:0,speed:fast,yaw:0});
    let minChaserSpeed=chaser.speed,maxClosingAtCloseRange=0,maxPen=0;
    for(let tick=0;tick<120*5&&q.state==='running';tick++){
     holdCruisePlayer(q,slow,0);
     q.bots[0].vS=Math.min(q.bots[0].vS,q.player.vS+.4);q.bots[0].speed=Math.hypot(q.bots[0].vS,q.bots[0].vL);
     q.bots[1].vS=Math.min(q.bots[1].vS,q.player.vS+.4);q.bots[1].speed=Math.hypot(q.bots[1].vS,q.bots[1].vL);
     q.physics(DT);
     minChaserSpeed=Math.min(minChaserSpeed,chaser.speed);
     const ds=q.courseDelta(q.player.s,chaser.s);
     if(ds>0&&ds<4.2&&Math.abs(chaser.l-q.player.l)<1.9){
      maxClosingAtCloseRange=Math.max(maxClosingAtCloseRange,chaser.vS-q.player.vS);
     }
     const cars=[q.player,...q.bots];
     for(const c of cars)assertCarFiniteAndBounded(c,mode.power,`${mode.label}:${track}:brake:t${tick}`);
     for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
      maxPen=Math.max(maxPen,obbOverlapDepth(cars[i],cars[j],q.courseDelta));
     }
    }
    assert.ok(minChaserSpeed<fast*.76,`${mode.label}:${track} chaser did not decelerate (${minChaserSpeed} vs ${fast})`);
    assert.ok(maxClosingAtCloseRange<(mode.model==='legacy'?9.5:5.5),`${mode.label}:${track} excessive closing speed ${maxClosingAtCloseRange}`);
    assert.ok(maxPen<=.03,`${mode.label}:${track} braking overlap ${maxPen}`);
   }
  });
 }
});

test('4. Oblique and reverse-angled guardrail pinning recovers heading and forward speed without deadlock',async()=>{
 for(const mode of MODES){
  await withHarness(mode,async q=>{
   for(const track of TRACK_IDS){
    q.choose(track,'race');
    Object.assign(q.player,{s:10,l:0,vS:0,vL:0,speed:0});
    const startS=[140,260,390];
    Object.assign(q.bots[0],{s:startS[0],l:-6.22,yaw:-1.78,vS:-.4,vL:-3.5,speed:3.52,spin:-.9});
    Object.assign(q.bots[1],{s:startS[1],l:6.22,yaw:1.96,vS:-.3,vL:3.2,speed:3.21,spin:.85});
    Object.assign(q.bots[2],{s:startS[2],l:-6.35,yaw:-1.05,vS:1.1,vL:-4.5,speed:4.63,spin:-.6});
    for(let tick=0;tick<120*5&&q.state==='running';tick++){
     q.input.gas=false;q.input.brake=true;q.assisted=0;
     q.physics(DT);
     for(const b of q.bots)assertCarFiniteAndBounded(b,mode.power,`${mode.label}:${track}:rail-escape:t${tick}`);
    }
    const minExpectedSpeed=mode.model==='legacy'?20:10.5;
    for(let i=0;i<q.bots.length;i++){
     const b=q.bots[i];
     assert.ok(b.s-startS[i]>32,`${mode.label}:${track} bot ${i} stayed stuck near rail (ds=${b.s-startS[i]})`);
     assert.ok(b.vS>=minExpectedSpeed,`${mode.label}:${track} bot ${i} failed to regain speed (vS=${b.vS})`);
     assert.ok(Math.abs(b.yaw)<.48,`${mode.label}:${track} bot ${i} failed to straighten heading (yaw=${b.yaw})`);
    }
   }
  });
 }
});

test('5. Multi-lap full races achieve 100% AI completion, non-DNF demo competition, echelon spread and zero overlap',async()=>{
 const summaryRows=[];
 for(const mode of MODES){
  await withHarness(mode,async q=>{
   for(const track of TRACK_IDS){
    q.choose(track,'race');
    q.demo=true;
    let playerFinish=null,playerDnf=false,maxPen=0,minDist=Infinity,maxAbsL=0,maxOuter=0,overtakes=0;
    const prevOrder=new Map();
    const maxSteps=120*250;
    for(let tick=0;tick<maxSteps;tick++){
     if(q.state!=='running'){
      if(playerFinish===null){playerFinish=q.elapsed;playerDnf=q.dnf;}
      assert.equal(playerDnf,false,`${mode.label}:${track} demo player must not DNF`);
      if(q.bots.every(b=>b.finishAt!==null))break;
      q.state='running';
     }
     if(playerFinish===null)q.updateDrivingAssists(DT);
     else{q.demo=false;q.assisted=0;q.input.gas=false;q.input.brake=true;q.player.s=q.raceDistance()+25;q.player.vS=0;q.player.vL=0;q.player.speed=0;}
     q.physics(DT);
     const active=playerFinish===null?[q.player,...q.bots.filter(b=>b.finishAt===null)]:q.bots.filter(b=>b.finishAt===null);
     for(const c of active){
      assertCarFiniteAndBounded(c,mode.power,`${mode.label}:${track}:full:t${tick}`);
      maxAbsL=Math.max(maxAbsL,Math.abs(c.l));
      maxOuter=Math.max(maxOuter,Math.abs(c.l)+lateralExtent(c.yaw));
     }
     for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++){
      maxPen=Math.max(maxPen,obbOverlapDepth(active[i],active[j],q.courseDelta));
      minDist=Math.min(minDist,Math.hypot(q.courseDelta(active[i].s,active[j].s),active[i].l-active[j].l));
      const idA=active[i]===q.player?'P':'B'+active[i].index,idB=active[j]===q.player?'P':'B'+active[j].index;
      const key=idA+':'+idB,diff=active[i].s-active[j].s;
      if(Math.abs(diff)>3.5){
       const sign=Math.sign(diff);
       if(prevOrder.has(key)&&prevOrder.get(key)!==sign)overtakes++;
       prevOrder.set(key,sign);
      }
     }
     if(playerFinish!==null&&q.bots.every(b=>b.finishAt!==null))break;
    }
    assert.ok(playerFinish!==null,`${mode.label}:${track} player must finish`);
    const finishes=q.bots.map(b=>b.finishAt);
    assert.ok(finishes.every(t=>typeof t==='number'&&Number.isFinite(t)),`${mode.label}:${track} all 3 bots must finish: ${JSON.stringify(finishes)}`);
    const sorted=[...finishes].sort((a,b)=>a-b);
    const spread=sorted[2]-sorted[0];
    assert.ok(spread>=1.0&&spread<=26,`${mode.label}:${track} rival echelon spread out of range: ${JSON.stringify(finishes)}`);
    assert.ok(finishes[0]<finishes[1]&&finishes[1]<finishes[2],`${mode.label}:${track} strict echelon ordering bot0 < bot1 < bot2 required: ${JSON.stringify(finishes)}`);
    assert.ok(maxPen<=.03,`${mode.label}:${track} full-race overlap ${maxPen}`);
    assert.ok(maxOuter<=RAIL_INNER+1e-3,`${mode.label}:${track} full-race outer rail ${maxOuter}`);
    summaryRows.push({
     mode:mode.label,track,
     aiFinishRate:'3/3 (100%)',
     playerTime:+playerFinish.toFixed(2),
     botTimes:finishes.map(t=>+t.toFixed(2)).join(' / '),
     spread:+spread.toFixed(2),
     minDist:+minDist.toFixed(3),
     maxPen:+maxPen.toFixed(4),
     overtakes,
     maxAbsL:+maxAbsL.toFixed(3),
     maxOuter:+maxOuter.toFixed(3),
    });
   }
  });
 }
 console.table(summaryRows);
});

test('6. power-tires-v1 two-AI simultaneous side-pinch against outer hairpin guardrail escapes cleanly via peak-slip limiter without stalling',async()=>{
 const powerMode=MODES.find(m=>m.power);
 await withHarness(powerMode,async q=>{
  for(const track of TRACK_IDS){
   q.choose(track,'race');
   Object.assign(q.player,{s:5,l:0,vS:0,vL:0,speed:0});
   // Reproduce the exact docs/quality.md failure mode: two AI rivals pressed side-by-side against outer guardrail at shallow/moderate post-peak slip angles
   const bendS=track==='coast-reborn'?455:track==='sakura-reborn'?510:210;
   Object.assign(q.bots[0],{s:bendS,l:6.05,targetLane:4.8,yaw:.21,vS:3.6,vL:2.4,speed:4.33,spin:.35});
   Object.assign(q.bots[1],{s:bendS+.8,l:3.72,targetLane:4.8,yaw:.19,vS:3.9,vL:2.1,speed:4.43,spin:.28});
   Object.assign(q.bots[2],{s:bendS-22,l:-5.98,targetLane:-4.8,yaw:-.18,vS:3.4,vL:-2.2,speed:4.05,spin:-.32});
   let maxPen=0;
   for(let tick=0;tick<120*6&&q.state==='running';tick++){
    q.input.gas=false;q.input.brake=true;q.assisted=0;
    q.physics(DT);
    for(const b of q.bots)assertCarFiniteAndBounded(b,true,`power-pinch:${track}:t${tick}`);
    for(let i=0;i<q.bots.length;i++)for(let j=i+1;j<q.bots.length;j++){
     maxPen=Math.max(maxPen,obbOverlapDepth(q.bots[i],q.bots[j],q.courseDelta));
    }
   }
   assert.ok(maxPen<=.03,`power-pinch:${track} overlap ${maxPen}`);
   for(let i=0;i<q.bots.length;i++){
    const b=q.bots[i],base=i===2?bendS-22:bendS;
    assert.ok(b.s-base>55,`power-pinch:${track} bot ${i} stalled against rail (ds=${b.s-base})`);
    assert.ok(b.vS>=9.2,`power-pinch:${track} bot ${i} failed to accelerate out of post-peak slip (vS=${b.vS})`);
    assert.ok(Math.abs(b.yaw)<.45,`power-pinch:${track} bot ${i} failed to realign heading (yaw=${b.yaw})`);
   }
  }
 });
});

test('7. Road threshold-braking and rival grip-limit cornering emit pooled asphalt tire marks while captureRuntime remains invariant',async()=>{
 await withHarness(MODES[0],async q=>{
  q.choose('coast-reborn','race');
  for(const m of q.skids)m.life=0;
  Object.assign(q.player,{s:240,l:0,vS:27,vL:0,speed:27,yaw:0,velocityYaw:0,drifting:false,jump:0});
  Object.assign(q.bots[0],{s:252,l:2.0,vS:28,vL:0,speed:28,yaw:.14,velocityYaw:0,braking:true,ax:-6.2});
  for(let tick=0;tick<18;tick++){
   q.input.gas=false;q.input.brake=true;q.assisted=0;
   q.physics(DT);
  }
  const activeMarks=q.skids.filter(m=>m.life>0).length;
  assert.ok(activeMarks>=4,`expected threshold-braking / rival grip-limit tire marks, got ${activeMarks}`);

  // Verify captureRuntime.active suppresses dynamic tire mark injection
  for(const m of q.skids)m.life=0;
  const prevCapture=q.captureRuntime.active;
  q.captureRuntime.active=true;
  try{
   Object.assign(q.player,{s:260,l:0,vS:27,vL:0,speed:27,yaw:0,velocityYaw:0,drifting:false,jump:0});
   for(let tick=0;tick<12;tick++){
    q.input.gas=false;q.input.brake=true;q.assisted=0;
    q.physics(DT);
   }
   const captureMarks=q.skids.filter(m=>m.life>0).length;
   assert.equal(captureMarks,0,'captureRuntime.active must keep baseline tire marks untouched');
  }finally{
   q.captureRuntime.active=prevCapture;
  }
 });
});

test('8. power-tires-v1 rivalRoadControls post-damping and wall-recovery steering strictly respects closed-loop front peak-slip limit',async()=>{
 const powerMode=MODES.find(m=>m.power);
 await withHarness(powerMode,async q=>{
  q.choose('coast-reborn','race');
  const M=q.RoadVehicleModel,cfg=M.config,pcfg=M.powerConfig,L=cfg.frontAxle+cfg.rearAxle;
  const evalFrontSlip=(u,v,rYaw,delta)=>{
   const fs=-u*Math.sin(delta)+(v+cfg.frontAxle*rYaw)*Math.cos(delta);
   const ff=u*Math.cos(delta)+(v+cfg.frontAxle*rYaw)*Math.sin(delta);
   return Math.atan2(fs,Math.max(3,Math.abs(ff)));
  };
  const probes=[
   {name:'straight-slide-pos',s:60,l:1.8,lane:0,yaw:.24,vS:18*Math.cos(.02),vL:-1.9,spin:.18,roadAx:0,roadAy:4.5},
   {name:'straight-slide-neg',s:70,l:-2.1,lane:0,yaw:-.26,vS:19,vL:2.2,spin:-.22,roadAx:-3.2,roadAy:-5.1},
   {name:'accel-unloaded-front',s:80,l:2.6,lane:-1.5,yaw:.19,vS:15,vL:-1.1,spin:.12,roadAx:4.4,roadAy:3.0},
   {name:'braking-hairpin-entry',s:455,l:3.4,lane:-1.2,yaw:.22,vS:21,vL:-2.4,spin:.32,roadAx:-6.8,roadAy:6.2},
   {name:'extreme-wall-yaw',s:455,l:5.6,lane:0,yaw:1.46,vS:6.5*Math.cos(1.46),vL:6.5*Math.sin(1.46),spin:.15,roadAx:0,roadAy:0},
   {name:'extreme-wall-neg-vS-pos-u',s:455,l:5.6,lane:0,yaw:1.46,vS:-1,vL:1.46,spin:-.5,roadAx:0,roadAy:0},
   {name:'extreme-wall-body-reverse',s:455,l:-5.8,lane:0,yaw:-1.52,vS:.9,vL:1.8,spin:.35,roadAx:0,roadAy:0},
  ];
  for(const pr of probes){
   const bot={...q.bots[0],...pr,speed:Math.hypot(pr.vS,pr.vL)};
   const cmd=q.rivalRoadControls(bot,pr.lane,1.0,32);
   assert.ok(Number.isFinite(cmd.steer)&&Math.abs(cmd.steer)<=1,`${pr.name}: invalid steer ${cmd.steer}`);
   const cy=Math.cos(bot.yaw),sy=Math.sin(bot.yaw);
   const u=bot.vS*cy+bot.vL*sy,v=-bot.vS*sy+bot.vL*cy;
   const steerLim=M.steeringLimit(u),desired=cmd.steer*steerLim;
   const loads=M.axleLoads(bot.roadAx||0,bot.roadAy||0);
   const frontLimit=M.axleCapacity(loads.front,cfg.mass*pcfg.gravity*cfg.rearAxle/L);
   const peakSlip=Math.PI*frontLimit/(2*cfg.mass*55);
   const reqSlip=Math.abs(evalFrontSlip(u,v,bot.spin,desired));
   const minAchievable=Math.min(
    Math.abs(evalFrontSlip(u,v,bot.spin,-steerLim)),
    Math.abs(evalFrontSlip(u,v,bot.spin,steerLim)),
    evalFrontSlip(u,v,bot.spin,-steerLim)*evalFrontSlip(u,v,bot.spin,steerLim)<=0?0:Infinity,
   );
   if(minAchievable<=peakSlip){
    assert.ok(reqSlip<=peakSlip*1.005,`${pr.name}: requested front slip ${reqSlip.toFixed(4)} rad exceeded peak ${peakSlip.toFixed(4)} rad`);
   }else{
    assert.ok(reqSlip<=minAchievable+1e-3,`${pr.name}: expected full counter-lock min slip ${minAchievable.toFixed(4)}, got ${reqSlip.toFixed(4)}`);
   }
  }
 });
});

