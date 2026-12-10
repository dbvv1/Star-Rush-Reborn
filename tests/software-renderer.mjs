// Narrow Canvas house anchoring & multi-kart depth/shadow/lamp regression; not a browser/visual acceptance test.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=readFileSync(new URL('../software-renderer.js',import.meta.url),'utf8');
const scope={};vm.createContext(scope);vm.runInContext(source,scope);
const anchors=(s,length=903.7,closed=true)=>Array.from(scope.softwareHouseAnchors(s,length,closed),a=>({s:a.s,ds:a.ds}));

test('houses keep identities and move relative to player across 20m/40m cells',()=>{
 for(const [a,b] of [[5,12],[19.9,20.1],[39.9,40.1],[79.9,80.1]]){
  const before=anchors(a),after=anchors(b),common=before.filter(x=>after.some(y=>y.s===x.s));
  assert(common.length>=5);
  for(const x of common){const y=after.find(y=>y.s===x.s);assert(Math.abs(y.ds-x.ds+(b-a))<1e-9)}
  assert(before.every(x=>x.s%40===0));assert(after.every(x=>x.s%40===0));
 }
});

test('non-multiple circuit seam, subsequent laps and reverse retain fixed world anchors',()=>{
 for(const length of [903.7,1621.4,1876.2]){
  assert.deepEqual(anchors(17,length),anchors(17+length,length));
  const before=anchors(length-.1,length),after=anchors(length+.1,length);
  assert(before.some(x=>x.s===0));assert(after.some(x=>x.s===0));
  for(const x of before){const y=after.find(y=>y.s===x.s);if(y)assert(Math.abs(y.ds-x.ds+.2)<1e-9)}
  assert.deepEqual(anchors(-.25,length),anchors(length-.25,length));
  for(const s of [-80,0,39.9,length-.1,length+.1,length*3]){
   const a=anchors(s,length);assert.equal(new Set(a.map(x=>x.s)).size,a.length);
   assert(a.every(x=>x.s>=0&&x.s<length&&x.ds>=-40&&x.ds<210));assert(a.length<=7);
  }
 }
});

test('endless road uses fixed grid, including negative road distance',()=>{
 for(const s of [-85,-.1,0,39.9,40.1,100000]){
  const a=anchors(s,0,false);assert(a.length>=6&&a.length<=7);
  assert(a.every(x=>x.s%40===0&&Math.abs(x.ds-(x.s-s))<1e-9&&x.ds>=-40&&x.ds<210));
 }
});

test('actual drawing projects fixed house anchors and depth-sorts them with trees',()=>{
 const calls=[],paint=[];let color;
 const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),fillRect(...args){if(color==='#f3e9dc')paint.push(args)}},{get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>{if(k==='fillStyle')color=v;o[k]=v;return true}});
 const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>mul(a,1/Math.hypot(...a));
 const c={softwareHouseAnchorsEnabled:true,softwareContext:ctx,canvas:{width:800,height:600},cameraFov:60,player:{s:39.9,l:0,yaw:0,jump:0},raceMode:'circuit',CIRCUIT_LENGTH:903.7,add,sub,mul,dot,cross,norm,TAU:Math.PI*2,road:s=>({p:[0,0,s],R:[1,0,0],T:[0,0,1]}),atRoad(s,l,y){if(Math.abs(l)===20)calls.push(s);return [l,y,s]},skids:[],chunks:new Map(),settings:{line:false},ghostNode:null,ghostPose:null,state:'paused'};
 vm.createContext(c);vm.runInContext(source,c);
 for(const s of [39.9,40.1]){calls.length=paint.length=0;c.player.s=s;c.drawSoftware({eye:[0,2,-10],target:[0,2,10],origin:[0,0,0]});
  assert.deepEqual(calls,anchors(s).flatMap(a=>[a.s,a.s]));assert(paint.length>0);
  // Constant-size billboards become larger as sorted depth gets nearer.
  assert(paint.every((p,i)=>i===0||p[2]>=paint[i-1][2]));
 }
 c.softwareHouseAnchorsEnabled=false;calls.length=0;c.drawSoftware({eye:[0,2,-10],target:[0,2,10],origin:[0,0,0]});assert(calls.some(s=>s%40!==0),'default retains original player-relative houses');
});

function createSoftwareRig(overrides={}){
 const ops=[],roadQueries=[];let fillStyle='#000',globalAlpha=1,pendingShape=null;
 const checkFinite=(name,args)=>{for(const x of args)if(typeof x==='number')assert(Number.isFinite(x),`non-finite numeric arg in ${name}: ${x}`)};
 const base={
  createLinearGradient:(...args)=>{checkFinite('createLinearGradient',args);return {addColorStop(...a){checkFinite('addColorStop',a)}}},
  beginPath(){pendingShape=null},
  ellipse(...args){checkFinite('ellipse',args);pendingShape={type:'ellipse',args}},
  arc(...args){checkFinite('arc',args);pendingShape={type:'arc',args}},
  fill(){ops.push({op:'fill',color:fillStyle,alpha:globalAlpha,shape:pendingShape})},
  fillRect(...args){checkFinite('fillRect',args);ops.push({op:'fillRect',color:fillStyle,alpha:globalAlpha,args})}
 };
 const ctx=new Proxy(base,{
  get:(o,k)=>k in o?o[k]:(...args)=>{checkFinite(String(k),args)},
  set:(o,k,v)=>{if(k==='fillStyle')fillStyle=v;if(k==='globalAlpha'){assert(Number.isFinite(v),'non-finite globalAlpha');globalAlpha=v}o[k]=v;return true}
 });
 const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>mul(a,1/Math.hypot(...a));
 const c={
  softwareHouseAnchorsEnabled:true,softwareContext:ctx,canvas:{width:800,height:600},cameraFov:60,
  player:{s:40,l:0,yaw:0,jump:0,mini:0,nitroTime:0,pad:0},profile:{paint:'#8ccde4'},
  input:{brake:false},steering:0,raceBots:[],net:{room:null,peers:new Map()},
  raceMode:'circuit',CIRCUIT_LENGTH:903.7,add,sub,mul,dot,cross,norm,TAU:Math.PI*2,
  road:s=>({p:[0,0,s],R:[1,0,0],T:[0,0,1],curv:0}),
  atRoad(s,l,y){roadQueries.push({s,l,y});return [l,y,s]},
  skids:[],chunks:new Map(),settings:{line:false},ghostNode:null,ghostPose:null,state:'running',
  ...overrides
 };
 vm.createContext(c);vm.runInContext(source,c);
 return {c,ops,roadQueries};
}

test('multi-kart painter order strictly follows camera depth back-to-front whether rival is behind or ahead',()=>{
 const view={eye:[0,3.2,30],target:[0,1.2,55],origin:[0,0,0]};
 {
  const {c,ops}=createSoftwareRig({
   player:{s:42,l:0,yaw:0,jump:0,mini:0,nitroTime:.4,pad:0},
   raceBots:[{s:35,l:.25,yaw:0,color:'#f0a7c8',braking:false,roadSteer:0}],
   ghostPose:{s:49,l:-.5,yaw:0,jump:0}
  });
  c.drawSoftware(view);
  const fills=ops.filter(o=>o.op==='fill').map(o=>o.color);
  const ghostLast=fills.lastIndexOf('#b8e9e6');
  const playerFirst=fills.indexOf('#8ccde4'),playerLast=fills.lastIndexOf('#8ccde4');
  const flameIdx=fills.indexOf('#bcb2ff99');
  const rivalFirst=fills.indexOf('#f0a7c8');
  assert(ghostLast>=0&&playerFirst>=0&&flameIdx>=0&&rivalFirst>=0,'expected ghost, player, boost flame and rival fills');
  assert(ghostLast<playerFirst,'farther ghost ahead must draw before player');
  assert(playerLast<rivalFirst,'farther player must draw before closer trailing AI rival');
  assert(flameIdx<rivalFirst,'player exhaust flame must also draw before closer trailing AI rival');
 }
 {
  const {c,ops}=createSoftwareRig({
   player:{s:40,l:0,yaw:0,jump:0,mini:0,nitroTime:0,pad:0},
   raceBots:[{s:52,l:.25,yaw:0,color:'#f0a7c8',braking:false,roadSteer:0}]
  });
  c.drawSoftware(view);
  const fills=ops.filter(o=>o.op==='fill').map(o=>o.color);
  const rivalFirst=fills.indexOf('#f0a7c8'),rivalLast=fills.lastIndexOf('#f0a7c8');
  const playerFirst=fills.indexOf('#8ccde4');
  assert(rivalFirst>=0&&playerFirst>=0,'expected rival and player fills');
  assert(rivalLast<playerFirst,'farther leading AI rival must draw before closer player');
 }
});

test('airborne jump keeps contact shadow projected on road surface y=0.055 while shrinking and fading',()=>{
 const view={eye:[0,3.2,31],target:[0,1.2,50],origin:[0,0,0]};
 const grounded=createSoftwareRig({player:{s:40,l:0,yaw:0,jump:0,mini:0,nitroTime:0,pad:0}});
 grounded.c.drawSoftware(view);
 const airborne=createSoftwareRig({player:{s:40,l:0,yaw:0,jump:1.5,mini:0,nitroTime:0,pad:0}});
 airborne.c.drawSoftware(view);

 assert(airborne.roadQueries.some(q=>q.s===40&&q.l===0&&Math.abs(q.y-.055)<1e-9),'contact shadow must query road surface y=0.055 without +jump');
 assert(airborne.roadQueries.some(q=>q.s===40&&q.l===0&&Math.abs(q.y-1.55)<1e-9),'chassis pose must elevate to 0.05 + jump');

 const gShadow=grounded.ops.find(o=>o.op==='fill'&&o.color==='#273145'&&o.shape?.type==='ellipse');
 const aShadow=airborne.ops.find(o=>o.op==='fill'&&o.color==='#273145'&&o.shape?.type==='ellipse');
 assert(gShadow&&aShadow,'non-ghost kart must emit grounded contact shadow ellipse');
 assert(Math.abs(aShadow.shape.args[1]-gShadow.shape.args[1])<1e-9,'shadow screen Y must stay anchored on road surface rather than rising with jump');
 assert(aShadow.shape.args[2]<gShadow.shape.args[2]&&aShadow.shape.args[3]<gShadow.shape.args[3],'airborne shadow radii must contract as jump height increases');
 assert(aShadow.alpha<gShadow.alpha,'airborne shadow opacity must fade softly with jump height');

 const gHead=grounded.ops.find(o=>o.op==='fill'&&o.color==='#f3d2be'&&o.shape?.type==='arc');
 const aHead=airborne.ops.find(o=>o.op==='fill'&&o.color==='#f3d2be'&&o.shape?.type==='arc');
 assert(gHead&&aHead&&aHead.shape.args[1]<gHead.shape.args[1]-20,'jumping kart body/driver must rise visually above road');
});

test('alternating coral/cream kerbs and brake-activated ruby tail lamps emit finite coordinates',()=>{
 const view={eye:[0,3.2,31],target:[0,1.2,50],origin:[0,0,0]};
 const cruise=createSoftwareRig({input:{brake:false}});
 cruise.c.drawSoftware(view);
 const colorsCruise=new Set(cruise.ops.map(o=>o.color));
 assert(colorsCruise.has('#e2684e')&&colorsCruise.has('#f4e7cf'),'alternating coral and cream kerbs rendered');
 assert(colorsCruise.has('#9e526b'),'standby tail lamps rendered when not braking');
 assert(!colorsCruise.has('#ff2e55'),'ruby brake glow absent when not braking');

 const braking=createSoftwareRig({input:{brake:true},steering:.4});
 braking.c.drawSoftware(view);
 const colorsBrake=new Set(braking.ops.map(o=>o.color));
 assert(colorsBrake.has('#ff2e55')&&colorsBrake.has('#ffd8e1'),'ruby brake lamps and warm inner core rendered when braking');
});
