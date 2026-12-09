// Infinite road: deterministic curvature, bounded streaming chunks and local
// floating origins. S is physical distance; lateral position is continuous.
const $=id=>document.getElementById(id),game=$('game'),input={gas:false,brake:false,left:false,right:false,drift:false,boost:false,small:false};
const heldCodes=new Set(),touchPointers=new Map(),controlEdges={drift:0,boost:0,small:0};
function refreshControls(){const before={...input};for(const key in input)input[key]=false;for(const code of heldCodes)if(keyMap[code])input[keyMap[code]]=true;for(const key of touchPointers.values())input[key]=true;for(const key in controlEdges)if(input[key]&&!before[key])controlEdges[key]++}
const BIOMES=[{name:'汐见海岸',ground:'#cbdcbd',tree:'#b9d5bb',accent:'#afc8e4',fog:'#c8deef'},{name:'花见坂',ground:'#d9d7c7',tree:'#f0bfd5',accent:'#c9c1e5',fog:'#dcdff1'},{name:'星光峡谷',ground:'#c4b8c3',tree:'#a7a5d3',accent:'#d8b4d8',fog:'#dbdce8'}];
if((typeof coastIslandCandidate!=='undefined'&&coastIslandCandidate))BIOMES[0].ground='#b2cf8d';
const player={s:0,l:0,speed:0,yaw:0,velocityYaw:0,energy:0,coins:0,score:0,inv:0,pad:0,mini:0,jump:0,vy:0,driftCharge:0,drifting:false,boostActive:false,checkpoint:500,driftSide:0,boostBlend:0,lateralSpeed:0,wallRecover:0,wallSide:0,stuckTime:0};
const FIXED_STEP=1/120,WALL_LIMIT=7.02;
const courseCache=new Map();let loadedCourse=null;
let physicsAccumulator=0,cameraFov=60,skidClock=0,lastRear=null;
const skidMesh=new Collector().add(rounded(1,.009,.12,.003),I,'#414957',.01).finish();
const skids=Array.from({length:160},()=>({life:0,p:[0,0,0],angle:0,length:1,node:new Node(skidMesh)}));
for(const s of skids)s.node.shadow=false;
let skidIndex=0;
let localSaveAttempt=null,runOrigin='player',demoDriving=false;
let state='ready',routeSeed=(gameClock.wallNow()>>>0)%999999||24681,trackRandState=1,points=[],pointStart=0,targetHeading=-PI/2,untilTurn=100,curve=0,chunks=new Map(),wheelSpin=0,elapsed=0,gameTime=0,lastFrame=gameClock.now(),countLeft=3,camMode=0,steering=0,toastTime=0,flash=0,ready=false,wasDrift=false,highScore=0,bestScore=0;
try{highScore=Number(localStorage.getItem((roadDriving?'star-rush-best-distance-'+drivingRevision:'star-rush-best-distance'))||0);bestScore=Number(localStorage.getItem((roadDriving?'star-rush-best-score-'+drivingRevision:'star-rush-best-score'))||0)}catch(e){}
const textIds=['distance','score','coins','speed','gear','energyText','biome','turnText','turnArrowPath','driftText'];const hud=Object.fromEntries(textIds.map(id=>[id,$(id)]));
function trackRand(){trackRandState=(Math.imul(trackRandState,1664525)+1013904223)>>>0;return trackRandState/4294967296}
function localRand(k){let h=(Math.imul(k+419,2654435761)^routeSeed)>>>0;return ()=>{h=(Math.imul(h,1664525)+1013904223)>>>0;return h/4294967296}}
function heightAt(s){return 1.7*Math.sin(s*.005)+.65*Math.sin(s*.017)}
function ensureRoad(s){if(raceMode==='circuit')return;while(points[points.length-1].s<s+8){const prev=points[points.length-1],ss=prev.s+4;if(ss>untilTurn){targetHeading=-PI/2+(trackRand()-.5)*2.15;untilTurn=ss+90+trackRand()*130}const desired=clamp((targetHeading-prev.h)*.022,-.0175,.0175);curve=mix(curve,desired,.15);const h=prev.h+curve*4;points.push({s:ss,p:[prev.p[0]+Math.cos((h+prev.h)*.5)*4,heightAt(ss),prev.p[2]+Math.sin((h+prev.h)*.5)*4],h})}}
function road(s){if(raceMode==='circuit')return circuitRoad(s);ensureRoad(s);const index=Math.floor((s+80)/4),j=clamp(index-pointStart,0,points.length-2),a=points[j],b=points[j+1],u=clamp((s-a.s)/4,0,1),h=mix(a.h,b.h,u),p=a.p.map((v,i)=>mix(v,b.p[i],u));return {p,h,T:[Math.cos(h),0,Math.sin(h)],R:[-Math.sin(h),0,Math.cos(h)],curv:(b.h-a.h)/4,slope:(b.p[1]-a.p[1])/4}}
function atRoad(s,l=0,y=0){const r=road(s);return add(add(r.p,mul(r.R,l)),[0,y,0])}
// Preserve the existing upward-facing surface convention in both normals and winding.
// Vertical faces retain their authored order; this is not an all-faces-up rewrite.
function quad(c,a,b,cc,d,col){let n=norm(cross(sub(b,a),sub(d,a)));const flip=n[1]<0;if(flip)n=mul(n,-1);c.add(shape([...a,...b,...cc,...d],[...n,...n,...n,...n],flip?[0,2,1,0,3,2]:[0,1,2,0,2,3]),I,col,.06)}
// Same winding convention as quad, with one linear RGB colour per corner so the
// asphalt can carry a low-contrast vertex noise field without extra materials.
function varyQuad(c,a,b,cc,d,cols,gloss=.06){let n=norm(cross(sub(b,a),sub(d,a)));const flip=n[1]<0;if(flip){n=mul(n,-1);[b,cc]=[cc,b];[cols[1],cols[2]]=[cols[2],cols[1]]}const base=c.data.length/10;for(const [p,col] of [[a,cols[0]],[b,cols[1]],[cc,cols[2]],[d,cols[3]]])c.data.push(...p,...n,...col,gloss);for(const i of [0,1,2,0,2,3])c.indices.push(base+i)}
// `scene=coast-island-v1`: banded asphalt, drains, raised kerbs, turn signs and
// heavier guardrail posts on the same road frame; collision and the 7.02 m wall are unchanged.
function chunkMesh(k){return (typeof coastIslandCandidate!=='undefined'&&coastIslandCandidate)?chunkMeshIsland(k):chunkMeshBase(k)}
function chunkMeshBase(k){const start=k*40,origin=road(start).p,c=new Collector(),rr=localRand(k),biome=raceMode==='circuit'?BIOMES[trackInfo().biome]:BIOMES[((Math.floor(Math.max(0,start)/1000))%3+3)%3],L=p=>sub(p,origin);
 for(let j=0;j<10;j++){const s=start+j*4;if(raceMode==='circuit'&&s>=CIRCUIT_LENGTH)break;const r0=road(s),r1=road(raceMode==='circuit'?Math.min(s+4,CIRCUIT_LENGTH):s+4);const pt=(r,l,y)=>L(add(add(r.p,mul(r.R,l)),[0,y,0]));
  quad(c,pt(r0,-7,.04),pt(r0,7,.04),pt(r1,7,.04),pt(r1,-7,.04),'#69728e');
  for(const side of [-1,1]){
   quad(c,pt(r0,side*7,.06),pt(r0,side*7.65,.06),pt(r1,side*7.65,.06),pt(r1,side*7,.06),(k*10+j)%2?'#d1b5e0':'#f4eced');
   quad(c,pt(r0,side*7.65,-.02),pt(r0,side*(raceMode==='circuit'?11:64),-.08),pt(r1,side*(raceMode==='circuit'?11:64),-.08),pt(r1,side*7.65,-.02),biome.ground);
  }
  if(raceMode==='circuit')for(const side of [-1,1]){quad(c,pt(r0,side*8.6,.06),pt(r0,side*11,.06),pt(r1,side*11,.06),pt(r1,side*8.6,.06),'#d9d9e4');quad(c,pt(r0,side*11,.06),pt(r0,side*11,-1.25-r0.p[1]),pt(r1,side*11,-1.25-r1.p[1]),pt(r1,side*11,.06),'#b5bbcb')}
  if(raceMode==='circuit')for(const side of [-1,1])if(sceneryClear(s+2,side*20)){quad(c,pt(r0,side*11,-.12),pt(r0,side*28,-.12),pt(r1,side*28,-.12),pt(r1,side*11,-.12),biome.ground);quad(c,pt(r0,side*28,-.12),pt(r0,side*28,-1.25-r0.p[1]),pt(r1,side*28,-1.25-r1.p[1]),pt(r1,side*28,-.12),'#bdc4c7')}
  if(j%3===0)for(const l of [-2.33,2.33]){const p=atRoad(s+1.5,l,.061);c.add(rounded(2.2,.015,.07,.004),trs(L(p),[1,1,1],[0,-r0.h,0]),'#e0e4e8')}
 }
 // A solid curb, two rail beams and reflectors define the drivable boundary.
 for(const side of [-1,1]){
  const railPoints=Array.from({length:11},(_,i)=>L(atRoad(start+i*4,side*8.1,.72)));path(c,railPoints,.07,'#b7c6d9');
  path(c,Array.from({length:11},(_,i)=>L(atRoad(start+i*4,side*8.1,.40))),.045,'#c7d5e2');
  for(let j=0;j<5;j++){const ss=start+3+j*8;if(raceMode==='circuit'&&ss>CIRCUIT_LENGTH)break;const p=L(atRoad(ss,side*8.1,0));bar(c,p,add(p,[0,.84,0]),.055,'#9caec2');box(c,add(p,[0,.75,0]),[.12,.15,.19],j%2?'#f7bbcf':'#fff1b9',.02)}
 }
 const entities=[],roadsideProps=[];function entity(kind,s,l){if(roadDriving&&['coin','pad','ramp'].includes(kind))return;if(raceMode==='circuit'&&s>CIRCUIT_LENGTH-20)return;
  // Fixed coast opening only: preserve road, props, random stream and physics.
  // The combined left/right bend has no safe long-boost exit at 620 metres.
  if(coastFlowCandidate&&raceMode==='circuit'&&activeTrackId==='coast-reborn'&&kind==='pad'){
   if(s===334||s===494||s===654)return;
   if(s===174)l=4.2; // visible optional lane, not an unavoidable centre-line push
  }
  const mesh=kind==='coin'?coinMesh:kind==='pad'?padMesh:kind==='ramp'?rampMesh:kind==='cone'?coneMesh:obstacleMesh;
  if(roadDriving&&(kind==='cone'||kind==='barrier')){
   const roadsideL=(Math.sign(l)||1)*12,rr=road(s),prop=new Node(mesh);prop.decorProp=true;
   prop.local=trs(L(atRoad(s,roadsideL,.08)),[1,1,1],[0,-rr.h,Math.atan(rr.slope)]);
   roadsideProps.push({kind,s,l:roadsideL,node:prop});return;
  }
  entities.push({kind,s,l,node:new Node(mesh),hit:false,width:kind==='barrier'?1.5:kind==='cone'?.85:kind==='coin'?1.12:1.9})}
 if(k>=2){let freeLane=Math.floor(rr()*3),lanes=[-4.2,0,4.2];const chance=raceMode==='circuit'?(Math.abs(road(start+22).curv)<.013?.42:.12):(k<7?.55:.85);if(rr()<chance){const bad=(freeLane+1+Math.floor(rr()*2))%3;entity(rr()<.75?'cone':'barrier',start+22,raceMode==='circuit'?(bad===1?-5.5:Math.sign(lanes[bad])*5.5):lanes[bad]);if(raceMode==='endless'&&k>10&&rr()<.28)entity('cone',start+22,lanes[3-freeLane-bad])}for(let j=0;j<4;j++)entity('coin',start+7+j*7,lanes[freeLane]);if(k%4===0)entity('pad',start+14,lanes[freeLane]);else if(k>8&&k%7===0)entity('ramp',start+14,lanes[freeLane])}
 if(k===0){for(let j=0;j<12;j++){const a=atRoad(0,-7+j*1.16,.075),r=road(0);c.add(rounded(.9,.015,1.12,.003),trs(L(a),[1,1,1],[0,-r.h,0]),j%2?'#e8e7ed':'#424b66')}for(const side of [-1,1]){const p=L(atRoad(0,side*7.75,.0));bar(c,p,add(p,[0,5,0]),.12,violet)}const a=L(atRoad(0,-7.75,5)),b=L(atRoad(0,7.75,5));bar(c,a,b,.16,violet);for(let j=0;j<7;j++)ball(c,L(atRoad(0,-4.5+j*1.5,5)),[.24,.24,.24],j%2?'#f9d997':'#bfd9f4',true)}
 const mesh=c.finish();mesh.role='road';const node=new Node(mesh,identity());node.staticOrigin=origin;node.add(decorateChunk(k,origin,rr));for(const prop of roadsideProps)node.add(prop.node);return {k,origin,node,entities,roadsideProps};
}
function chunkMeshIsland(k){const start=k*40,origin=road(start).p,c=new Collector(),rr=localRand(k),biome=raceMode==='circuit'?BIOMES[trackInfo().biome]:BIOMES[((Math.floor(Math.max(0,start)/1000))%3+3)%3],L=p=>sub(p,origin);
 const stations=[];for(let j=0;j<=10;j++){const s=raceMode==='circuit'?Math.min(start+j*4,CIRCUIT_LENGTH):start+j*4;stations.push({s,r:road(s)})}
 const asphalt=color('#617080'),drain=color('#333d4b'),coral=color('#e2684e'),cream=color('#f4e7cf'),walk=color('#d9d1c1'),groundCol=color(biome.ground);
 const noise=(a,b)=>{const x=Math.sin(a*12.9898+b*78.233)*43758.5453;return (x-Math.floor(x))*2-1},asphaltAt=(s,l)=>1+noise(s*.137,l*1.71)*.055;
 const pt=(r,l,y)=>L(add(add(r.p,mul(r.R,l)),[0,y,0])),signNodes=[];
 for(let j=0;j<10;j++){const a0=stations[j],a1=stations[j+1],r0=a0.r,r1=a1.r,lats=[-7,-5.25,-3.5,-1.75,0,1.75,3.5,5.25,7];
  // One shared cross-section per station: the asphalt, drainage, raised curb
  // and walkway all read the same r0/r1 frame, so no band can drift apart.
  for(let i=0;i<lats.length-1;i++){const l0=lats[i],l1=lats[i+1],f0=asphaltAt(a0.s,l0),f1=asphaltAt(a0.s,l1),f2=asphaltAt(a1.s,l1),f3=asphaltAt(a1.s,l0);
   varyQuad(c,pt(r0,l0,.05),pt(r0,l1,.05),pt(r1,l1,.05),pt(r1,l0,.05),[asphalt.map(v=>v*f0),asphalt.map(v=>v*f1),asphalt.map(v=>v*f2),asphalt.map(v=>v*f3)],.05)}
  const verge=raceMode==='circuit'?11:64;
  for(const side of [-1,1]){
   // The curb cross-section is evaluated once per station and shared by both
   // neighbouring segments, so width/height changes cannot open a seam.
   const inner0=Math.sign(r0.curv)===side,inner1=Math.sign(r1.curv)===side;
   const d0=side*7.02,d1=side*7.7,c10=side*(7.7+(inner0?.3:.24)),c11=side*(7.7+(inner1?.3:.24));
   const h0=inner0?.125:.095,h1=inner1?.125:.095;
   varyQuad(c,pt(r0,d0,.045),pt(r0,d1,.035),pt(r1,d1,.035),pt(r1,d0,.045),[drain,drain,drain,drain],.03);
   varyQuad(c,pt(r0,d1,.035),pt(r0,d1,h0),pt(r1,d1,h1),pt(r1,d1,.035),[drain,drain,drain,drain],.08);
   const cc=(j%2)?coral:cream,edge=cc.map(v=>v*.72);
   varyQuad(c,pt(r0,d1,h0),pt(r0,c10,h0),pt(r1,c11,h1),pt(r1,d1,h1),[cc,cc,cc,cc],.14);
   varyQuad(c,pt(r0,c10,h0),pt(r0,c10,0),pt(r1,c11,0),pt(r1,c11,h1),[edge,edge,edge,edge],.08);
   varyQuad(c,pt(r0,c10,.01),pt(r0,side*verge,-.08),pt(r1,side*verge,-.08),pt(r1,c11,.01),[walk.map(v=>v*.96),groundCol,groundCol,walk.map(v=>v*.96)],.04);
  }
  if(raceMode==='circuit')for(const side of [-1,1]){quad(c,pt(r0,side*11,.02),pt(r0,side*11,-1.25-r0.p[1]),pt(r1,side*11,-1.25-r1.p[1]),pt(r1,side*11,.02),'#b5bbcb')}
  if(raceMode==='circuit')for(const side of [-1,1])if(sceneryClear(a0.s+2,side*20)){quad(c,pt(r0,side*11,-.12),pt(r0,side*28,-.12),pt(r1,side*28,-.12),pt(r1,side*11,-.12),biome.ground);quad(c,pt(r0,side*28,-.12),pt(r0,side*28,-1.25-r0.p[1]),pt(r1,side*28,-1.25-r1.p[1]),pt(r1,side*28,-.12),'#bdc4c7')}
  if(j%3===0)for(const l of [-2.33,2.33]){const p=atRoad(Math.min(a0.s+1.5,CIRCUIT_LENGTH),l,.064);c.add(rounded(4.2,.02,.24,.012),trs(L(p),[1,1,1],[0,-r0.h,Math.atan(r0.slope)]),'#f7eedb',.12)}
 }
 if(raceMode==='circuit'&&k%2===0){const ss=Math.min(start+20,CIRCUIT_LENGTH),r=road(ss);if(Math.abs(r.curv)>.014){const sideOut=-Math.sign(r.curv),dir=r.curv>0?'right':'left',signMesh=scenicMesh('turn-sign-'+dir,c=>turnSign(c,dir!=='right'));signMesh.role='guide';signNodes.push(new Node(signMesh,trs(L(atRoad(ss,sideOut*10.4,.08)),[1,1,1],[0,-r.h-PI/2,0])))}}
 // A solid guardrail: cylindrical posts and two continuous horizontal beams.
 for(const side of [-1,1]){
  // The rail stays at the reviewed 8.1 m: further out would open a visible gap
  // in front of the unchanged 7.02 m wall limit.
  const railL=side*8.1,railPoints=y=>Array.from({length:11},(_,i)=>L(atRoad(stations[i].s,railL,y)));
  path(c,railPoints(1.0),.07,'#b9c6d4');
  path(c,railPoints(.58),.052,'#c8d4df');
  for(let j=0;j<=10;j+=2){const p=L(atRoad(stations[j].s,railL,.02));bar(c,p,add(p,[0,1.03,0]),.082,'#a3b2c2');box(c,add(p,[0,.92,0]),[.16,.17,.21],(j/2)%2?'#f4c25f':'#f8e8c6',.02)}
 }
 const entities=[],roadsideProps=[];function entity(kind,s,l){if(roadDriving&&['coin','pad','ramp'].includes(kind))return;if(raceMode==='circuit'&&s>CIRCUIT_LENGTH-20)return;
  // Fixed coast opening only: preserve road, props, random stream and physics.
  // The combined left/right bend has no safe long-boost exit at 620 metres.
  if(coastFlowCandidate&&raceMode==='circuit'&&activeTrackId==='coast-reborn'&&kind==='pad'){
   if(s===334||s===494||s===654)return;
   if(s===174)l=4.2; // visible optional lane, not an unavoidable centre-line push
  }
  const mesh=kind==='coin'?coinMesh:kind==='pad'?padMesh:kind==='ramp'?rampMesh:kind==='cone'?coneMesh:obstacleMesh;
  if(roadDriving&&(kind==='cone'||kind==='barrier')){
   const roadsideL=(Math.sign(l)||1)*12,rr=road(s),prop=new Node(mesh);prop.decorProp=true;
   prop.local=trs(L(atRoad(s,roadsideL,.08)),[1,1,1],[0,-rr.h,Math.atan(rr.slope)]);
   roadsideProps.push({kind,s,l:roadsideL,node:prop});return;
  }
  entities.push({kind,s,l,node:new Node(mesh),hit:false,width:kind==='barrier'?1.5:kind==='cone'?.85:kind==='coin'?1.12:1.9})}
 if(k>=2){let freeLane=Math.floor(rr()*3),lanes=[-4.2,0,4.2];const chance=raceMode==='circuit'?(Math.abs(road(start+22).curv)<.013?.42:.12):(k<7?.55:.85);if(rr()<chance){const bad=(freeLane+1+Math.floor(rr()*2))%3;entity(rr()<.75?'cone':'barrier',start+22,raceMode==='circuit'?(bad===1?-5.5:Math.sign(lanes[bad])*5.5):lanes[bad]);if(raceMode==='endless'&&k>10&&rr()<.28)entity('cone',start+22,lanes[3-freeLane-bad])}for(let j=0;j<4;j++)entity('coin',start+7+j*7,lanes[freeLane]);if(k%4===0)entity('pad',start+14,lanes[freeLane]);else if(k>8&&k%7===0)entity('ramp',start+14,lanes[freeLane])}
 if(k===0){for(let j=0;j<12;j++){const a=atRoad(0,-7+j*1.16,.075),r=road(0);c.add(rounded(.9,.015,1.12,.003),trs(L(a),[1,1,1],[0,-r.h,0]),j%2?'#e8e7ed':'#424b66')}for(const side of [-1,1]){const p=L(atRoad(0,side*7.75,.0));bar(c,p,add(p,[0,5,0]),.12,violet)}const a=L(atRoad(0,-7.75,5)),b=L(atRoad(0,7.75,5));bar(c,a,b,.16,violet);for(let j=0;j<7;j++)ball(c,L(atRoad(0,-4.5+j*1.5,5)),[.24,.24,.24],j%2?'#f9d997':'#bfd9f4',true)}
 const mesh=c.finish();mesh.roughness=.88;mesh.role='road';const node=new Node(mesh,identity());node.staticOrigin=origin;for(const sign of signNodes)node.add(sign);node.add(decorateChunk(k,origin,rr));for(const prop of roadsideProps)node.add(prop.node);return {k,origin,node,entities,roadsideProps};
}
function stream(){if(raceMode==='circuit'){const n=Math.ceil(CIRCUIT_LENGTH/40);for(let k=0;k<n;k++)if(!chunks.has(k))chunks.set(k,chunkMesh(k));return}const low=Math.max(-2,Math.floor(player.s/40)-3),high=Math.floor(player.s/40)+9;ensureRoad((high+1)*40);for(let k=low;k<=high;k++)if(!chunks.has(k))chunks.set(k,chunkMesh(k));for(const [k,ch] of chunks)if(k<low){ch.node.mesh.dispose();chunks.delete(k)}const minIndex=Math.floor((player.s-210+80)/4);if(minIndex>pointStart){const n=Math.min(minIndex-pointStart,points.length-10);points.splice(0,n);pointStart+=n}}
function clearKeys(){heldCodes.clear();touchPointers.clear();for(const k in controlEdges)controlEdges[k]=0;for(const k in input)input[k]=false;for(const b of document.querySelectorAll('.touch button'))b.classList.remove('held')}
function reset(newSeed=false){
 demoDriving=false;runOrigin='player';clearLocalSaveAttempt();
 if(raceMode==='circuit'){rebuildCircuit();routeSeed=captureRuntime.options?.seed??(activeTrackId==='coast-reborn'?73121:95276);}else if(newSeed)routeSeed=(gameClock.wallNow()>>>0)%999999||72319;
 if(loadedCourse&&chunks.size)courseCache.set(loadedCourse,chunks);else for(const ch of chunks.values())ch.node.mesh.dispose();chunks=raceMode==='circuit'?(courseCache.get(activeTrackId)||new Map()):new Map();loadedCourse=raceMode==='circuit'?activeTrackId:null;for(const ch of chunks.values())for(const e of ch.entities){e.hit=false;delete e.hitLap;for(const k of ['ds','dl','vS','vL','angle','omega','tilt'])e[k]=0}points=[{s:-80,p:[0,heightAt(-80),80],h:-PI/2}];pointStart=0;targetHeading=-PI/2;untilTurn=115;curve=0;trackRandState=routeSeed;
 if(powerTiresCandidate){player.roadAx=0;player.roadAy=0;player.roadLoads=null;}
 Object.assign(player,{s:0,l:0,speed:0,steering:0,roadSteer:0,vS:0,vL:0,spin:0,contactSound:0,yaw:0,velocityYaw:0,energy:0,nitro:roadDriving?0:1,nitroTime:0,turnRate:0,driftDuration:0,driftLatch:false,driftRewarded:false,driftReleasing:false,releaseAge:0,gripRecovery:0,driftCooldown:0,driftBuffer:0,lastSteer:0,lastSteerTime:0,prevSteer:0,lastDriftSide:0,jetInputBuffer:0,boostInputBuffer:0,tireGrip:10.5,tireLimit:68,exitFromGrip:3.6,exitFromLimit:38,driftPhase:'grip',exitTime:0,smallJets:0,smallWindow:0,smallCount:0,jetCooldown:0,jetHistory:[],combo:'',comboTimer:0,prevDrift:false,prevBoost:false,prevSmall:false,prevGas:false,coins:0,score:0,pad:0,mini:0,jump:0,vy:0,driftCharge:0,drifting:false,boostActive:false,checkpoint:500,driftSide:0,boostBlend:0,lateralSpeed:0,stuckTime:0,timePenalty:0});
 wheelSpin=0;elapsed=0;gameTime=0;wasDrift=false;steering=0;physicsAccumulator=0;cameraFov=60;lastRear=null;skidClock=0;for(const m of skids)m.life=0;for(const p of particles)p.life=0;clearKeys();ensureRoad(420);stream();cameraEye=null;cameraLook=null;cameraHeading=null;player.prevPose=null;
 $('seedText').textContent=String(routeSeed).padStart(6,'0');$('bestText').textContent=highScore.toLocaleString();$('rerollBtn').hidden=raceMode==='circuit';$('endRunBtn').hidden=raceMode==='circuit';$('uploadStatus').textContent='';flash=0;toastTime=0;$('toast').classList.remove('show');$('drift').classList.remove('on');$('modeDistance').textContent=Math.round(CIRCUIT_LENGTH)+' m / 圈 · '+trackInfo().laps+' 圈';
}
function announce(title,sub='',duration=2){$('toastTitle').textContent=title;$('toastSub').textContent=sub;$('toast').classList.add('show');toastTime=duration;$('status').textContent=title+' '+sub}
function start(newSeed=false){demoDriving=false;runOrigin='player';if(typeof net!=='undefined'&&net.room){showRoom();return}reset(newSeed);state='countdown';countLeft=3.05;$('welcome').hidden=true;$('finished').hidden=true;$('paused').hidden=true;$('helpPanel').hidden=true;$('musicPanel').hidden=true;$('rankPanel').hidden=true;game.classList.remove('menu-open');$('countdown').hidden=false;$('countdown').textContent='3';if(!captureRuntime.active){audioInit();if(audio)audio.ctx.resume().catch(()=>{});}prepareRaceFeatures();$('status').textContent=roadDriving?'准备起跑。W 油门，S 制动，AD 转向。':'准备起跑。W 加速，AD 转向，Shift 漂移，空格小喷，E 氮气。'}
function pauseGame(){if(typeof net!=='undefined'&&net.room&&state==='running'){clearKeys();announce('在线比赛继续进行','联机不暂停 · 点击房间可退出',1.5);return}if(state==='running'){state='paused';clearKeys();$('paused').hidden=false;$('status').textContent='游戏已暂停。'}else if(state==='paused'){state='running';$('paused').hidden=true;lastFrame=gameClock.now()}}
function finish(){
 if(state==='finished')return;if(demoDriving)runOrigin='attract-demo';state='finished';clearKeys();const playerRun=runOrigin==='player';if(playerRun){highScore=Math.max(highScore,Math.floor(player.s));bestScore=Math.max(bestScore,Math.floor(player.score));try{localStorage.setItem((roadDriving?'star-rush-best-distance-'+drivingRevision:'star-rush-best-distance'),String(highScore));localStorage.setItem((roadDriving?'star-rush-best-score-'+drivingRevision:'star-rush-best-score'),String(bestScore))}catch(e){}}
 $('resultDistance').textContent=raceMode==='circuit'?formatTime(raceClock()):Math.floor(player.s).toLocaleString()+' m';$('resultMainLabel').textContent=raceMode==='circuit'?trackInfo().laps+' 圈用时':'本次里程';$('resultScore').textContent=Math.floor(player.score).toLocaleString();$('resultBest').textContent=player.coins+' 枚';$('resultBestLabel').textContent='收集金币';
 $('resultNote').textContent=raceMode==='circuit'?'冲线完成！可以上传成绩，和朋友比较当前赛道的完赛用时。':'本次自由跑已结算，可以上传里程成绩。';$('finished').hidden=false;game.classList.add('menu-open');$('status').textContent='本局结束。';
 const finishedRun={id:crypto.randomUUID(),mode:raceMode,track:raceMode==='circuit'?CIRCUIT_ID:'endless-reborn',seed:routeSeed,distance:Math.round(Math.max(0,player.s)),timeMs:Math.round(raceClock()*1000),score:Math.floor(player.score)};pendingRun=playerRun?finishedRun:null;saveFinishedRun(finishedRun,runOrigin);$('submitRun').disabled=!playerRun;$('submitRun').textContent='上传本次成绩';completeRaceFeatures();if(!playerRun){pendingRun=null;$('submitRun').disabled=true;$('resultNote').textContent=runOrigin==='replay'?'回放演示已结束，不计入个人成绩或最佳幽灵。':raceDNF?'自动试驾未完赛，试驾体验局不计入个人成绩或最佳幽灵。':'自动试驾体验局（含中途接管）不计入个人成绩或最佳幽灵，点击“开始竞速”可记录正式成绩。';}else if(roadDriving){pendingRun=null;$('submitRun').disabled=true;$('resultNote').textContent=raceDNF?'本次未完赛，可重新挑战。':'公路记录不参与旧版街机在线榜单。';}localSaveAttempt.note=$('resultNote').textContent;showLocalSaveReceipt();tone(1100,.3);
}
function emit(pos,count=5,vel=[0,1,0]){let n=0;for(const p of particles)if(p.life<=0&&n++<count){p.life=.35+captureRuntime.random()*.4;p.p=[...pos];p.v=add(vel,[(captureRuntime.random()-.5)*3,captureRuntime.random()*2,(captureRuntime.random()-.5)*3]);p.size=.04+captureRuntime.random()*.08}}
function recoverCar(automatic=false){
 if(state!=='running'&&state!=='paused')return;
 const lanes=[0,-3.7,3.7];let lane=0;
 for(const l of lanes){let clear=true;for(const ch of chunks.values())for(const e of ch.entities)if((e.kind==='cone'||e.kind==='barrier')&&Math.abs(courseDelta(e.s,player.s))<7&&Math.abs(e.l-l)<e.width+1.1)clear=false;if(clear){lane=l;break}}
 player.prevPose=null;player.l=lane;player.yaw=0;player.turnRate=0;player.velocityYaw=0;player.lateralSpeed=0;
 player.speed=clamp(player.speed,2,12);player.vS=player.speed;player.vL=0;player.spin=0;if(powerTiresCandidate){player.roadAx=0;player.roadAy=0;player.roadLoads=null;}player.stuckTime=0;player.timePenalty=(player.timePenalty||0)+2;
 player.jump=0;player.vy=0;player.drifting=false;player.driftSide=0;player.driftCharge=0;player.exitTime=0;player.driftReleasing=false;player.driftBuffer=0;wasDrift=false;lastRear=null;
 announce(automatic?'已自动脱困':'赛车已回正','继续按 W 加速 · 回正计时 +2 秒',1.5);
}
function recordSkids(dt){
 for(const mark of skids)mark.life=Math.max(0,mark.life-dt);
 const slip=Math.abs(wrapAngle(player.yaw-player.velocityYaw));
 if((!player.drifting&&!(player.exitTime>0&&slip>.06))||player.speed<4||player.jump>.08){lastRear=null;skidClock=0;return}
 skidClock+=dt;if(skidClock<.025)return;skidClock=0;
 const r=road(player.s),p=atRoad(player.s,player.l,.085),m=trs(p,[.97,.97,.97],[0,-r.h-player.yaw,Math.atan(r.slope)]);
 const rear=[-1,1].map(side=>transform(m,[-1.02,0,side*.83]));
 if(lastRear)for(let j=0;j<2;j++){const d=sub(rear[j],lastRear[j]),len=Math.hypot(d[0],d[2]);if(len>.05&&len<3){const mark=skids[skidIndex++%skids.length];mark.p=mul(add(rear[j],lastRear[j]),.5);mark.length=len+.035;mark.angle=-Math.atan2(d[2],d[0]);mark.life=2.5}}
 lastRear=rear;if(slip>.15)emit(atRoad(player.s-1.0,player.l,.20),1,mul(r.T,-1.5));
}
// Pooled 3D particles are recycled rather than accumulating indefinitely.
function updateParticles(dt,origin){for(const p of particles){if(p.life<=0)continue;p.life-=dt;p.v[1]-=dt*5;p.p=add(p.p,mul(p.v,dt));p.node.local=trs(sub(p.p,origin),[p.size,p.size,p.size]);world.add(p.node)}}
let cameraEye=null,cameraLook=null,cameraHeading=null;
function sceneFrame(t,dt){const a=state==='running'&&player.prevPose?clamp(physicsAccumulator/FIXED_STEP,0,1):1,prev=player.prevPose||player,visualS=mix(prev.s,player.s,a),visualL=mix(prev.l,player.l,a),visualYaw=prev.yaw+wrapAngle(player.yaw-prev.yaw)*a,visualJump=mix(prev.jump,player.jump,a),r=road(visualS),origin=r.p,pos=atRoad(visualS,visualL,.06+visualJump),carPos=sub(pos,origin),pitch=Math.atan(r.slope);car.tint=profile.paint;car.local=trs(carPos,[.97,.97,.97],[0,-r.h-visualYaw,pitch]);world.children=[car];addLandscape(origin,t);if(raceMode==='circuit'){floorNode.mesh=floorMeshes[trackInfo().biome];floorNode.local[12]=-origin[0];floorNode.local[13]=-.9-origin[1];floorNode.local[14]=-origin[2];floorNode.shadow=false;world.add(floorNode)}
 for(const ch of chunks.values()){const dist=raceMode==='circuit'?Math.abs(courseDelta(ch.k*40,player.s)):Math.abs(ch.k*40-player.s);if(raceMode==='circuit'&&dist>265)continue;ch.node.local[12]=ch.origin[0]-origin[0];ch.node.local[13]=ch.origin[1]-origin[1];ch.node.local[14]=ch.origin[2]-origin[2];ch.node.shadow=dist<90;world.add(ch.node);for(const e of ch.entities){if(e.kind==='coin'&&e.hitLap===Math.max(0,Math.floor(player.s/CIRCUIT_LENGTH)))continue;const er=road(e.s+(e.ds||0)),p=atRoad(e.s+(e.ds||0),e.l+(e.dl||0),e.kind==='coin'?1.05+.12*Math.sin(t*3+e.s):.08);const rootM=trs(sub(p,origin),[1,1,1],[0,-er.h+(e.kind==='coin'?t*2:-(e.angle||0)),Math.atan(er.slope)]);e.node.local=e.kind==='cone'&&e.tilt?mm(rootM,mm(translation(0,.34,0),mm(rx(e.tilt),translation(0,-.25,0)))):rootM;e.node.shadow=Math.abs(courseDelta(e.s,player.s))<65;world.add(e.node)}}
 animateCar(t,dt,steering);updateParticles(state==='running'?dt:0,origin);
 for(const mark of skids)if(mark.life>0){mark.node.local=trs(sub(mark.p,origin),[mark.length,1,Math.min(1,mark.life)*1.2],[0,mark.angle,0]);world.add(mark.node)}
 const menu=state==='ready'||state==='finished';let desiredEye,desiredLook;
 if(menu){const a=.15*Math.sin(t*.16);desiredEye=add(pos,add(mul(r.T,5.6+a),add(mul(r.R,7.1),[0,3.5,0])));desiredLook=add(pos,add(mul(r.R,-1.25),[0,.80,0]))}
 else {const back=camMode===1?12.5:camMode===2?5.8:8.5,up=camMode===1?9:camMode===2?2.9:4.5,wanted=r.h+player.velocityYaw;
  if(cameraHeading===null)cameraHeading=wanted;else cameraHeading+=wrapAngle(wanted-cameraHeading)*(1-Math.exp(-dt*8));
  const direction=[Math.cos(cameraHeading),0,Math.sin(cameraHeading)],lead=add(mul(r.T,player.vS/18),mul(r.R,player.vL/18));
  desiredEye=add(add(pos,lead),add(mul(direction,-back),[0,up,0]));desiredLook=add(add(pos,lead),add(mul(direction,10),[0,1+visualJump*.2,0]));
 }
 const damping=1-Math.exp(-dt*(menu?2.6:18));if(!cameraEye){cameraEye=desiredEye;cameraLook=desiredLook}else{cameraEye=cameraEye.map((v,i)=>mix(v,desiredEye[i],damping));cameraLook=cameraLook.map((v,i)=>mix(v,desiredLook[i],damping))}
 return {eye:sub(cameraEye,origin),target:sub(cameraLook,origin),origin};
}
const mini=$('minimap'),mc=mini.getContext('2d');function minimap(){if(!mc)return;const w=mini.width,h=mini.height,r=road(player.s),scale=.86;
 if(raceMode==='circuit'){
  mc.clearRect(0,0,w,h);const b=circuitBounds,sc=Math.min((w-45)/(b.maxX-b.minX),(h-30)/(b.maxZ-b.minZ)),project=p=>[w*.5+(p[0]-(b.minX+b.maxX)*.5)*sc,h*.5+(p[2]-(b.minZ+b.maxZ)*.5)*sc];
  mc.lineJoin='round';for(const [color,lw] of [['#737e9d',13],['#dfe8f3',8]]){mc.strokeStyle=color;mc.lineWidth=lw;mc.beginPath();for(let i=0;i<circuitSamples.length;i+=6){const q=project(circuitSamples[i].p);i?mc.lineTo(...q):mc.moveTo(...q)}mc.closePath();mc.stroke()}
  if(typeof raceBots!=='undefined')for(const bot of raceBots){const q=project(road(bot.s).p);mc.fillStyle=bot.color;mc.beginPath();mc.arc(q[0],q[1],3.4,0,TAU);mc.fill()}
  if(typeof net!=='undefined'&&net.room){let i=0;for(const peer of net.peers.values())if(peer.position){const q=project(road(peer.position.s).p);mc.fillStyle=peerColors[i++%peerColors.length];mc.beginPath();mc.arc(q[0],q[1],4.5,0,TAU);mc.fill()}}const p=project(r.p),f=project(circuitSamples[0].p);mc.fillStyle='#fff7dc';mc.fillRect(f[0]-3,f[1]-5,6,10);mc.save();mc.translate(...p);mc.rotate(r.h+Math.PI/2);mc.fillStyle='#ffe68b';mc.beginPath();mc.moveTo(0,-8);mc.lineTo(-5,5);mc.lineTo(5,5);mc.closePath();mc.fill();mc.restore();return;
 }
mc.clearRect(0,0,w,h);mc.strokeStyle='#c0d7e91c';mc.lineWidth=1;for(let x=20;x<w;x+=30){mc.beginPath();mc.moveTo(x,0);mc.lineTo(x,h);mc.stroke()}for(let y=15;y<h;y+=30){mc.beginPath();mc.moveTo(0,y);mc.lineTo(w,y);mc.stroke()}const pts=[];for(let d=-15;d<=205;d+=4){const p=sub(road(player.s+d).p,r.p);pts.push([w*.5+dot(p,r.R)*scale,h*.88-dot(p,r.T)*scale])}for(const [col,lw] of [['#7a85a3',15],['#dce8f0',10]]){mc.strokeStyle=col;mc.lineWidth=lw;mc.lineJoin='round';mc.beginPath();for(let i=0;i<pts.length;i++)i?mc.lineTo(...pts[i]):mc.moveTo(...pts[i]);mc.stroke()}mc.fillStyle='#ffe68b';mc.beginPath();const x=w*.5+player.l*scale,y=h*.88;mc.moveTo(x,y-10);mc.lineTo(x-7,y+7);mc.lineTo(x+7,y+7);mc.closePath();mc.fill()}
let uiClock=0;function updateHUD(dt){uiClock+=dt;if(uiClock<.06)return;uiClock=0;hud.distance.textContent=Math.floor(player.s).toLocaleString();hud.score.textContent=String(Math.floor(player.score)).padStart(5,'0');hud.coins.textContent=String(player.coins).padStart(2,'0');hud.speed.textContent=Math.round(player.speed*3.6);$('speedbar').style.width=Math.min(100,player.speed/(roadDriving?(powerTiresCandidate?RoadVehicleModel.powerConfig.cruise:RoadVehicleModel.config.cruise):83)*100)+'%';hud.energyText.textContent=player.nitro+' 瓶 / 2 · '+(player.nitroTime>0?player.nitroTime.toFixed(1)+'s':Math.floor(player.energy)+'%');$('energyBar').style.width=player.energy+'%';const boost=player.boostActive||player.pad>0||player.mini>0;hud.gear.textContent=boost?'NITRO / BOOST':player.jump>0?'AIR TIME':player.drifting?'DRIFT MODE':player.speed<1?'READY TO RUSH':'SPORT / '+Math.max(1,Math.min(6,Math.ceil(player.speed/8)));$('boostfx').classList.toggle('on',boost);$('raceTime').textContent=formatTime(raceClock());$('lapLabel').textContent=raceMode==='circuit'?'LAP '+Math.min(trackInfo().laps,Math.floor(Math.max(0,player.s)/CIRCUIT_LENGTH)+1)+' / '+trackInfo().laps+' · 剩余 '+Math.max(0,Math.ceil(raceDistance()-player.s))+' m':'无尽模式 · 自由竞速';$('drift').classList.toggle('on',player.drifting||player.smallJets>0);$('driftBar').style.width=(player.smallJets>0?Math.min(100,player.smallWindow/1.5*100):Math.min(100,player.driftCharge/.55*100))+'%';hud.driftText.textContent=player.smallJets>0?'小喷 ×'+player.smallJets:player.driftPhase==='entry'?'轻点起漂':player.driftPhase==='counter'?'反打收车':player.driftPhase==='release'?'惯性收漂':'漂移集气';for(const b of document.querySelectorAll('[data-key=small]'))b.classList.toggle('smalljet-ready',player.smallJets>0);$('jetCount').textContent=player.smallJets>0?'小喷 ×'+player.smallJets+' · '+player.smallWindow.toFixed(1)+'s':player.drifting?'漂移集气中':'空格 / Q 小喷';const route=routePreview(player.s);hud.turnText.textContent=route.direction===0?'前方直道':route.direction>0?'前方右弯':'前方左弯';hud.turnArrowPath.setAttribute('d',route.direction===0?'M12 21V3M5 10L12 3L19 10':route.direction>0?'M5 21V8H21M14 1L21 8L14 15':'M19 21V8H3M10 1L3 8L10 15');if(eventType==='practice'&&!net.room)updateCoach(route);if(roadDriving){hud.gear.textContent=player.drifting?'SLIP / RECOVERY':powerTiresCandidate?'ROAD / POWER-TIRES V1':'ROAD / GRIP';hud.driftText.textContent=player.drifting?'侧滑 · 平顺回正':'抓地';$('driftBar').style.width=Math.min(100,Math.abs(wrapAngle(player.yaw-player.velocityYaw))*180/Math.PI/20*100)+'%';}hud.biome.textContent=raceMode==='circuit'?districtAt(player.s).name:BIOMES[((Math.floor(player.s/1000)%3)+3)%3].name;minimap()}
// Keyboard and simultaneous multi-touch controls.
const keyMap={KeyW:'gas',ArrowUp:'gas',KeyS:'brake',ArrowDown:'brake',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',Space:'small',KeyQ:'small',ShiftLeft:'drift',ShiftRight:'drift',KeyE:'boost',KeyC:'boost'};
window.addEventListener('keydown',e=>{if(e.target?.closest?.('input,select,textarea'))return;if(e.code==='Escape'){for(const id of ['helpPanel','musicPanel','roomPanel','rankPanel','garagePanel','settingsPanel'])if(!$(id).hidden){closePanel(id);return}}if(['helpPanel','musicPanel','roomPanel','rankPanel','garagePanel','settingsPanel'].some(id=>!$(id).hidden))return;if(keyMap[e.code]){e.preventDefault();heldCodes.add(e.code);refreshControls()}if(e.code==='Backspace'){e.preventDefault();if(!e.repeat)recoverCar(false);return}if(e.repeat)return;if(e.code==='F2'){e.preventDefault();$('diagnostics').hidden=!$('diagnostics').hidden}if(e.code==='KeyP'||e.code==='Escape')pauseGame();if(e.code==='KeyV'){camMode=(camMode+1)%3;announce('CAMERA '+(camMode+1),['追尾镜头','高位镜头','近景镜头'][camMode],1)}if(e.code==='KeyR')start(false);if(e.code==='Enter'){if(state==='ready'||state==='finished')start(false);else if(state==='paused')pauseGame()}});
window.addEventListener('keyup',e=>{if(['helpPanel','musicPanel','roomPanel','rankPanel','garagePanel','settingsPanel'].some(id=>!$(id).hidden))return;if(keyMap[e.code]){e.preventDefault();heldCodes.delete(e.code);refreshControls()}});window.addEventListener('blur',()=>{if(captureRuntime.active)return;clearKeys();if(state==='running')pauseGame()});
for(const b of document.querySelectorAll('[data-key]')){b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);touchPointers.set(e.pointerId,b.dataset.key);refreshControls();b.classList.add('held')});const up=e=>{touchPointers.delete(e.pointerId);refreshControls();b.classList.remove('held')};for(const e of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(e,up)}
$('endRunBtn').onclick=()=>{if(raceMode==='endless'&&(state==='running'||state==='paused')){$('paused').hidden=true;finish()}};$('recoverBtn').onclick=()=>recoverCar(false);$('startBtn').onclick=()=>start(false);$('retryBtn').onclick=()=>start(false);$('newRouteBtn').onclick=()=>{if(typeof net!=='undefined'&&net.room){showRoom();return}state='ready';reset(true);$('finished').hidden=true;$('welcome').hidden=false};$('rerollBtn').onclick=()=>reset(true);$('pauseBtn').onclick=pauseGame;$('resumeBtn').onclick=pauseGame;$('restartPause').onclick=()=>start(false);$('viewBtn').onclick=()=>{camMode=(camMode+1)%3;announce('CAMERA '+(camMode+1),['追尾镜头','高位镜头','近景镜头'][camMode],1)};$('soundBtn').onclick=()=>{audioInit();sound=!sound;if(audio)audio.ctx.resume().catch(()=>{});$('soundBtn').textContent=sound?'♫':'♪';$('soundBtn').setAttribute('aria-label',sound?'关闭声音':'开启声音');$('soundBtn').title=sound?'声音已开启':'声音已关闭';if(sound)tone(600)};
// Renderer-independent scene traversal. Three.js handles GPU rendering.
const floorMeshes=((typeof coastIslandCandidate!=='undefined'&&coastIslandCandidate)?['#2f86ab','#c2d4bc']:['#a1cddd','#c2d4bc']).map(c=>{const m=new Collector().add(rounded(1100,.16,1100,.04),I,c,.02).finish();m.role='sea';return m}),floorNode=new Node(null,identity());floorNode.staticOrigin=[0,-.9,0];if((typeof coastIslandCandidate!=='undefined'&&coastIslandCandidate)){floorMeshes[0].roughness=.34;floorMeshes[1].roughness=.92;}
const drawList=[];
function bakeStaticSubtree(root){
 const entries=[],base=translation(...root.staticOrigin);
 function walk(n,wm,cast,tint,opacity,isRoot){
  if(n.hidden)return;
  const cur=isRoot?base:mm(wm,n.local),localShadow=isRoot?true:cast&&n.shadow;
  const paint=n.tint||tint,alpha=n.opacity??opacity;
  if(n.mesh)entries.push({mesh:n.mesh,m:new Float32Array(cur),worldM:cur,localShadow,shadow:false,tint:paint,opacity:alpha,decorProp:Boolean(n.decorProp)});
  for(const c of n.children)walk(c,cur,localShadow,paint,alpha,false);
 }
 walk(root,base,true,null,1,true);
 root._baked=entries;
 root._bakedSpace=typeof coastalSpaceCandidate!=='undefined'&&Boolean(coastalSpaceCandidate);
 root._bakedMesh=root.mesh;
 root._bakedLen=root.children.length;
 return entries;
}
function collect(n,p=I,cast=true,tint=null,opacity=1){
 if(n.hidden)return;
 if(n.staticOrigin&&p===I){
  const spaceFlag=typeof coastalSpaceCandidate!=='undefined'&&Boolean(coastalSpaceCandidate);
  const entries=(n._baked&&n._bakedSpace===spaceFlag&&n._bakedMesh===n.mesh&&n._bakedLen===n.children.length)?n._baked:bakeStaticSubtree(n);
  const dx=n.local[12]-n.staticOrigin[0],dy=n.local[13]-n.staticOrigin[1],dz=n.local[14]-n.staticOrigin[2],rootShadow=cast&&n.shadow;
  for(let i=0;i<entries.length;i++){
   const e=entries[i],wm=e.worldM,m=e.m;
   m[12]=wm[12]+dx;m[13]=wm[13]+dy;m[14]=wm[14]+dz;
   e.shadow=rootShadow&&e.localShadow;
   drawList.push(e);
  }
  return;
 }
 n.world=p===I&&n.local===I?I:mm(p,n.local);const shadow=cast&&n.shadow;const paint=n.tint||tint,alpha=n.opacity??opacity;
 if(n.mesh)drawList.push({mesh:n.mesh,m:n.world,shadow,tint:paint,opacity:alpha,decorProp:Boolean(n.decorProp),petalIndex:n.petalIndex});
 for(const c of n.children)collect(c,n.world,shadow,paint,alpha);
}
let width=1,height=1;function resize(){width=captureRuntime.active?CAPTURE_SIZE.width:Math.max(1,canvas.clientWidth);height=captureRuntime.active?CAPTURE_SIZE.height:Math.max(1,canvas.clientHeight);const dpr=captureRuntime.active?1:Math.min(devicePixelRatio||1,1.5),w=Math.round(width*dpr),h=Math.round(height*dpr);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}}new ResizeObserver(resize).observe(canvas);resize();
reset(false);
let currentView=null;
function renderCurrentFrame(){
 if(!currentView)throw Error('No scene frame prepared');
 const view=captureView(currentView);drawList.length=0;collect(world);const fov=captureRuntime.options?.preset.fov??cameraFov;
 const vp=mm(perspective(fov*PI/180,width/height,.12,850),lookAt(view.eye,view.target));projectPeerLabels(vp);
 if(software)drawSoftware(view);else renderStats=threeBackend.render(drawList,view,width,height,fov,settings,gameClock.now());
}
function captureView(view){
 const preset=captureRuntime.options?.preset;if(preset?.camera!=='road-fixed')return view;
 return {eye:sub(atRoad(...preset.eye),view.origin),target:sub(atRoad(...preset.target),view.origin),origin:view.origin};
}
function frame(now,fixedDt=null,draw=true){if((!software&&threeBackend.renderer.getContext().isContextLost()))return;const dt=fixedDt??Math.min(.1,Math.max(0,(now-lastFrame)/1000));lastFrame=now;if(state==='countdown'){countLeft=typeof net!=='undefined'&&net.room&&net.startAt?(net.startAt-(gameClock.wallNow()+net.offset))/1000:countLeft-dt;const txt=countLeft>.05?String(Math.ceil(countLeft)):'GO!';if($('countdown').textContent!==txt){$('countdown').textContent=txt;tone(countLeft>.05?400:900,.12)}if(countLeft<=0){$('countdown').hidden=true;state='running';elapsed=typeof net!=='undefined'&&net.room&&net.startAt?Math.max(0,(gameClock.wallNow()+net.offset-net.startAt)/1000):0;announce('LET’S RUSH!',roadDriving?'W 油门 · S 制动 · A D 转向':'W 加速 · SHIFT 漂移 · 空格小喷 · E 氮气',2)}}if(typeof networkTick==='function')networkTick(now,dt);updateDrivingAssists(dt);if(state==='running'){physicsAccumulator+=dt;let steps=0;while(physicsAccumulator>=FIXED_STEP&&state==='running'&&steps++<12){physics(FIXED_STEP);physicsAccumulator-=FIXED_STEP}if(steps>=12)physicsAccumulator=0}else physicsAccumulator=0;if(state==='ready'||state==='finished')gameTime+=dt*.25;const view=sceneFrame(gameTime,dt);currentView=view;renderRaceFeatures(view.origin,dt);if(typeof renderPeers==='function')renderPeers(view.origin,dt);if(toastTime>0){toastTime-=dt;if(toastTime<=0)$('toast').classList.remove('show')}flash=Math.max(0,flash-dt);$('hitflash').style.opacity=Math.min(.24,flash*.6);updateAudio();if(typeof updateMusic==='function')updateMusic();
cameraFov=mix(cameraFov,state==='ready'||state==='finished'?45:settings.fov+player.boostBlend*3,1-Math.exp(-dt*4));if(draw)renderCurrentFrame();updateDiagnostics(now,dt);
updateHUD(dt);if(!ready){ready=true;loading.classList.add('done')}if(!captureRuntime.active)requestAnimationFrame(frame)}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail('图形上下文已中断，请刷新页面恢复游戏。')});document.addEventListener('visibilitychange',()=>{if(captureRuntime.active)return;if(document.hidden&&state==='running')pauseGame();lastFrame=gameClock.now()});if(!captureRuntime.active)requestAnimationFrame(frame);
