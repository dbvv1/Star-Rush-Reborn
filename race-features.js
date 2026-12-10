let raceBots=[],assistedSteer=null,renderStats={drawCalls:0,triangles:0},raceDNF=false,raceDNFReason='';
let ghostRun=null,ghostNode=null,ghostPose=null,ghostCursor=0,ghostPoints=[],ghostClock=0,raceSplits=[],lapTimes=[],nextSector=1,nextLap=1,firstFinish=null,featureClock=0;
const rivalNames=['Aoi / AI','Haru / AI','Rin / AI'],rivalPaint=['#f0a7c8','#b6a7e6','#f1cd90'];
const routeArrowMeshes=['#a5dbe6','#f0b7c3'].map(col=>{const c=new Collector();bar(c,[-.6,.03,-.38],[.1,.03,0],.055,col);bar(c,[.1,.03,0],[-.6,.03,.38],.055,col);const m=c.finish();m.role='guide';return m});
const routeArrows=Array.from({length:9},()=>new Node(routeArrowMeshes[0]));for(const n of routeArrows)n.shadow=false;
const RIVAL_CANDIDATE_LANES=[-4.8,-3.6,-2.4,-1.2,0,1.2,2.4,3.6,4.8];
function ghostKey(){return 'star-rush-best-reborn-'+(roadDriving?drivingRevision+'-':'')+activeTrackId}
function getBestGhost(){const saved=raceSave.readGhost(activeTrackId);if(!saved.ok)announce('本机幽灵不可用',saved.status==='invalid-data'?'现有数据异常，未覆盖；本局不显示幽灵。':'暂时无法读取；本局不显示幽灵。',3);return saved.value}
function prepareRaceFeatures(){
 if(typeof demoDriving!=='undefined'&&demoDriving&&typeof runOrigin!=='undefined')runOrigin='attract-demo';
 raceBots=[];raceDNF=false;raceDNFReason='';firstFinish=null;ghostRun=getBestGhost();ghostPose=null;ghostCursor=0;ghostPoints=[];ghostClock=0;raceSplits=[];lapTimes=[];nextSector=1;nextLap=1;featureClock=0;
 if(typeof resetChassisSuspension==='function')resetChassisSuspension();
 if(typeof resetDynamicTireMarks==='function')resetDynamicTireMarks();
 if(typeof roadDriving!=='undefined'&&roadDriving&&!(typeof captureRuntime!=='undefined'&&captureRuntime?.active)&&typeof settings!=='undefined'&&Number.isFinite(settings?.fov)&&typeof cameraFov==='number')cameraFov=settings.fov;
 $('resultGrid').replaceChildren();$('splitLabel').textContent='SECTOR 1 / 3';$('splitDelta').textContent='';$('lapTimeLabel').textContent='';$('coach').hidden=eventType!=='practice';
 if(raceMode==='circuit'&&eventType==='race'&&!net.room){player.l=-1.8;for(let i=0;i<3;i++){const model=cloneCar(i),startLane=(i%2?-1:1)*1.9;model.root.tint=rivalPaint[i];raceBots.push({s:-3.8*Math.floor((i+1)/2),l:startLane,startLane,targetLane:startLane,speed:0,vS:0,vL:0,spin:0,turnRate:0,roadSteer:0,braking:false,ax:0,visualRoll:0,visualPitch:0,visualSteer:0,yaw:0,velocityYaw:0,lateralSpeed:0,contactSound:0,wallStuck:0,color:rivalPaint[i],name:rivalNames[i],node:model.root,finishAt:null,index:i})}}
 // Keep eligible replay data ready; the display setting is applied each frame.
 if(ghostRun&&raceMode==='circuit'&&eventType==='timeTrial'&&!net.room){
  ghostNode=cloneCar(3).root;ghostNode.tint='#b8e9e6';ghostNode.opacity=.27;
  if(typeof tailLampMesh!=='undefined'&&tailLampMesh&&ghostNode.children?.[0]?.children)ghostNode.children[0].children=ghostNode.children[0].children.filter(c=>c?.mesh!==tailLampMesh);
 }else ghostNode=null;
 // Countdown renders before periodic running updates: initialize the new race HUD now.
 updateLocalPosition();if(eventType==='practice'&&!net.room)updateCoach();
}
function roadDriverControls(p,lane=0,pace=1){
 let curvature=0;for(let d=12;d<=75;d+=7){const k=road(p.s+d).curv;curvature=Math.max(curvature,Math.abs(k/clamp(1-k*lane,.45,1.55)))}
 const safe=Math.min(RoadVehicleModel.config.cruise*.82,Math.sqrt(RoadVehicleModel.config.gripAcceleration*.72/Math.max(.004,curvature)))*pace;
 const r=road(p.s),lookAhead=clamp(p.speed*.65,8,20),delta=sub(atRoad(p.s+lookAhead,lane,0),atRoad(p.s,p.l,0));
 const angle=wrapAngle(Math.atan2(dot(delta,r.R),dot(delta,r.T))-p.yaw);
 const wheel=Math.atan2(2*(RoadVehicleModel.config.frontAxle+RoadVehicleModel.config.rearAxle)*Math.sin(angle),lookAhead);
 return {steer:clamp(wheel/RoadVehicleModel.steeringLimit(p.speed),-1,1),brake:p.speed>safe+.5,gas:p.speed<=safe+.5};
}
function carLateralExtent(yaw){return Math.abs(Math.sin(yaw))*CAR_HALF_S+Math.abs(Math.cos(yaw))*CAR_HALF_L}
function scanRivalTraffic(bot){
 const vehicles=[],obstacles=[];
 if(state==='running'&&(player.jump||0)<=.85){
  const ds=courseDelta(player.s,bot.s);
  if(ds>=-6.5&&ds<=46)vehicles.push({car:player,ds,l:player.l,vS:Number.isFinite(player.vS)?player.vS:player.speed||0,vL:Number.isFinite(player.vL)?player.vL:0,order:-1});
 }
 for(const other of raceBots){
  if(other===bot||other.finishAt!==null)continue;
  const ds=courseDelta(other.s,bot.s);
  if(ds>=-6.5&&ds<=46)vehicles.push({car:other,ds,l:other.l,vS:Number.isFinite(other.vS)?other.vS:other.speed||0,vL:Number.isFinite(other.vL)?other.vL:0,order:other.index});
 }
 for(const ch of chunks.values())for(const e of ch.entities){
  if(e.kind!=='barrier'&&e.kind!=='cone')continue;
  const es=e.s+(e.ds||0),el=e.l+(e.dl||0),ds=courseDelta(es,bot.s);
  if(ds>=-2.5&&ds<=42)obstacles.push({kind:e.kind,ds,l:el,vS:e.vS||0,vL:e.vL||0,halfL:e.kind==='barrier'?1.15:.45});
 }
 return {vehicles,obstacles};
}
function planRivalTraffic(bot,dt){
 const {vehicles,obstacles}=scanRivalTraffic(bot),botVS=Math.max(0,Number.isFinite(bot.vS)?bot.vS:bot.speed||0);
 const curvNear=road(bot.s+14).curv,curvMid=road(bot.s+32).curv,curvBlend=curvNear*.55+curvMid*.45;
 const stagger=(bot.index-1)*.65;
 const baseLane=roadDriving?clamp(curvBlend*85+stagger*clamp(1-Math.abs(curvBlend)*45,.25,1),-3.2,3.2):clamp(Math.sign(road(bot.s+20).curv)*1.6+Math.sin(bot.s*.012+bot.index)*.45,-3.2,3.2);
 const gridBlend=clamp((20-Math.max(0,bot.s))/20,0,1);
 const preferredLane=mix(baseLane,bot.startLane??bot.l,gridBlend);
 let minL=-5.2,maxL=5.2,pinchCap=Infinity;
 const alongside=vehicles.filter(v=>v.ds>=-3.1&&v.ds<=3.3).sort((a,b)=>Math.abs(a.l-bot.l)-Math.abs(b.l-bot.l));
 for(const v of alongside){
  const rightOfBot=Math.abs(v.l-bot.l)<.08?bot.index<v.order:v.l>bot.l;
  if(v.ds>1.3&&((!rightOfBot&&v.l>3.0)||(rightOfBot&&v.l<-3.0))){
   pinchCap=Math.min(pinchCap,Math.max(4,v.vS-1.2));
   continue;
  }
  if(rightOfBot)maxL=Math.min(maxL,v.l-2.34);else minL=Math.max(minL,v.l+2.34);
 }
 if(minL>maxL){const mid=clamp((minL+maxL)*.5,-5.1,5.1);minL=mid-.08;maxL=mid+.08}
 else{minL=clamp(minL,-5.3,5.0);maxL=clamp(maxL,-5.0,5.3)}
 const currentTarget=bot.targetLane??bot.l;
 const candidates=[...RIVAL_CANDIDATE_LANES,clamp(preferredLane,minL,maxL),clamp(currentTarget,minL,maxL)];
 let bestLane=clamp(preferredLane,minL,maxL),bestCost=Infinity;
 for(const raw of candidates){
  const cand=clamp(raw,-5.2,5.2);
  let cost=Math.abs(cand-preferredLane)*1.35+Math.abs(cand-currentTarget)*1.05+Math.abs(cand-bot.l)*.35;
  if(cand<minL)cost+=160+(minL-cand)*140;
  if(cand>maxL)cost+=160+(cand-maxL)*140;
  if(Math.abs(cand)>4.0){const outer=curvBlend*cand<0?2.1:1;cost+=(Math.abs(cand)-4.0)**2*4.5*outer}
  for(const obs of obstacles){
   if(obs.ds<-1.8||obs.ds>38)continue;
   const tH=clamp(obs.ds/Math.max(10,botVS),0,.7),obsL=clamp(obs.l+obs.vL*tH,-7.2,7.2);
   const req=CAR_HALF_L+obs.halfL+1.08,gapL=Math.abs(cand-obsL);
   if(gapL<req)cost+=(req-gapL)*195*clamp((40-obs.ds)/34,.25,1.45);
   if(obs.ds>0&&obs.ds<16&&(cand-obsL)*(bot.l-obsL)<0&&Math.abs(bot.l-obsL)>.35)cost+=55*(16-obs.ds)/16;
  }
  for(const v of vehicles){
   if(v.ds<=2.6||v.ds>40)continue;
   const closing=botVS-v.vS;
   if(v.ds>=14&&(closing<=-1.5||v.ds>=12+Math.max(0,closing)*3.4))continue;
   const tH=clamp(v.ds/Math.max(8,botVS),0,.75),vLpred=clamp(v.l+v.vL*tH,-5.8,5.8);
   const passClear=2*CAR_HALF_L+.74,latDist=Math.abs(cand-vLpred);
   if(latDist<passClear){
    const prox=clamp((40-v.ds)/34,.2,1.35),closeBoost=1+clamp(closing*.15,0,1.65);
    cost+=(passClear-latDist)*64*prox*closeBoost;
   }
   if(v.ds<9.5&&(cand-vLpred)*(bot.l-vLpred)<0&&Math.abs(bot.l-vLpred)>.45)cost+=28*(9.5-v.ds)/9.5;
  }
  if(cost<bestCost){bestCost=cost;bestLane=cand}
 }
 const urgent=Math.abs(bestLane-currentTarget)>1.05||currentTarget<minL-.05||currentTarget>maxL+.05;
 bot.targetLane=mix(currentTarget,bestLane,1-Math.exp(-dt*(urgent?6.8:3.5)));
 let speedCap=pinchCap;
 const decel=roadDriving?(powerTiresCandidate?5.1:5.8):14;
 for(const v of vehicles){
  if(v.ds<=0||v.ds>36)continue;
  const latNow=Math.abs(v.l-bot.l),latPlan=Math.abs(v.l-bot.targetLane);
  const gap=Math.max(0,v.ds-4.15),closing=botVS-v.vS,leadVS=Math.max(0,v.vS);
  if(latPlan<2.08){
   const vFollow=Math.sqrt(leadVS*leadVS+2*decel*gap)-(gap<1.6?(1.6-gap)*1.2:0);
   speedCap=Math.min(speedCap,Math.max(2.2,vFollow));
  }else if(latNow<2.04){
   const tClear=(2.08-latNow)/Math.max(2.3,Math.abs(bot.vL||0)+2.2);
   const tHit=closing>.2?gap/closing:Infinity;
   if(tClear>tHit*.8||gap<1.6){
    const vFollow=Math.sqrt(leadVS*leadVS+2*decel*Math.max(0,gap-.45));
    speedCap=Math.min(speedCap,Math.max(2.2,vFollow));
   }
  }
 }
 for(const obs of obstacles){
  if(obs.ds<=0||obs.ds>24)continue;
  const req=CAR_HALF_L+obs.halfL+.75;
  if(Math.abs(obs.l-bot.l)<req&&Math.abs(obs.l-bot.targetLane)<req){
   const gap=Math.max(0,obs.ds-3.4);
   speedCap=Math.min(speedCap,Math.max(4,Math.sqrt(2*decel*gap)));
  }
 }
 return {lane:bot.targetLane,speedCap};
}
function rivalRoadControls(bot,lane,pace,speedCap){
 const gripFactor=powerTiresCandidate?.45:.67,brakeDecel=powerTiresCandidate?3.5:4.2;
 const cruiseBase=powerTiresCandidate?28.2:27.3;
 let safe=cruiseBase*pace;
 for(let d=0;d<=90;d+=6){
  const k=road(bot.s+d).curv,effLane=d<24?mix(bot.l,lane,d/24):lane;
  const kEff=Math.abs(k/clamp(1-k*effLane,.5,1.5));
  const vApex=Math.sqrt(RoadVehicleModel.config.gripAcceleration*gripFactor/Math.max(.0035,kEff))*pace;
  const vAllow=d<=34?vApex:Math.sqrt(vApex*vApex+2*brakeDecel*(d-34));
  safe=Math.min(safe,vAllow);
 }
 safe=Math.min(safe,speedCap);
 const wallPin=Math.abs(bot.l)>(powerTiresCandidate?4.85:5.2)&&bot.yaw*Math.sign(bot.l)>(powerTiresCandidate?.08:.26);
 const aimLane=wallPin?-Math.sign(bot.l)*(powerTiresCandidate?1.45:1.2):lane;
 const r=road(bot.s),lookAhead=Math.abs(bot.yaw)>1.0?9:clamp(bot.speed*.62,8,20);
 const delta=sub(atRoad(bot.s+lookAhead,aimLane,0),atRoad(bot.s,bot.l,0));
 const angle=wrapAngle(Math.atan2(dot(delta,r.R),dot(delta,r.T))-bot.yaw);
 const effAngle=clamp(angle,-1.35,1.35);
 const L=RoadVehicleModel.config.frontAxle+RoadVehicleModel.config.rearAxle;
 const kNow=road(bot.s+6).curv,ffCurv=wallPin?0:kNow/clamp(1-kNow*bot.l,.5,1.5);
 let wheel=Math.atan2(2*L*Math.sin(effAngle),Math.max(7,lookAhead))+Math.atan(L*ffCurv)*.55;
 const cy=Math.cos(bot.yaw||0),sy=Math.sin(bot.yaw||0);
 const u=(bot.vS||0)*cy+(bot.vL||0)*sy,v=-(bot.vS||0)*sy+(bot.vL||0)*cy,rYaw=bot.spin||0;
 const steerLim=RoadVehicleModel.steeringLimit(powerTiresCandidate?u:Math.max(0,bot.speed));
 const velYaw=bot.speed>.4?Math.atan2(bot.vL,bot.vS):bot.yaw,slip=wrapAngle(bot.yaw-velYaw);
 const slideDamp=powerTiresCandidate&&bot.speed>6&&Math.abs(slip)>.09?slip*.55:0;
 const extremeWallYaw=Math.cos(bot.yaw)<.15&&Math.abs(bot.l)>5.0&&bot.yaw*Math.sign(bot.l)>0;
 let desiredWheel=extremeWallYaw?-Math.sign(bot.l)*steerLim:wheel+slideDamp*steerLim;
 if(powerTiresCandidate){
  const cfg=RoadVehicleModel.config,pcfg=RoadVehicleModel.powerConfig;
  const loads=RoadVehicleModel.axleLoads(bot.roadAx||0,bot.roadAy||0);
  const frontLimit=RoadVehicleModel.axleCapacity(loads.front,cfg.mass*pcfg.gravity*cfg.rearAxle/L);
  if(frontLimit>1e-3){
   const peakSlip=Math.PI*frontLimit/(2*cfg.mass*55),cap=peakSlip*.995;
   const evalSlip=d=>{
    const fs=-u*Math.sin(d)+(v+cfg.frontAxle*rYaw)*Math.cos(d);
    const ff=u*Math.cos(d)+(v+cfg.frontAxle*rYaw)*Math.sin(d);
    return Math.atan2(fs,Math.max(3,Math.abs(ff)));
   };
   desiredWheel=clamp(desiredWheel,-steerLim,steerLim);
   const reqSlip=evalSlip(desiredWheel);
   if(Math.abs(reqSlip)>cap){
    const targetSlip=Math.sign(reqSlip)*cap;
    let bestD=desiredWheel,bestViol=Math.abs(reqSlip)-cap,bestDist=Infinity;
    let bLo=null,bHi=null,prevD=-steerLim,prevVal=evalSlip(-steerLim);
    for(let k=0;k<=32;k++){
     const cand=-steerLim+(2*steerLim*k)/32,val=k===0?prevVal:evalSlip(cand);
     const viol=Math.max(0,Math.abs(val)-cap),dist=Math.abs(cand-desiredWheel);
     if(viol<bestViol-1e-9||(Math.abs(viol-bestViol)<=1e-9&&dist<bestDist)){
      bestViol=viol;bestDist=dist;bestD=cand;
     }
     if(k>0&&(prevVal-targetSlip)*(val-targetSlip)<=0){
      if(bLo===null||Math.abs(.5*(prevD+cand)-desiredWheel)<Math.abs(.5*(bLo+bHi)-desiredWheel)){
       bLo=prevD;bHi=cand;
      }
     }
     prevD=cand;prevVal=val;
    }
    if(bLo!==null){
     let lo=bLo,hi=bHi,fLo=evalSlip(lo)-targetSlip;
     for(let it=0;it<14;it++){
      const mid=(lo+hi)*.5,fMid=evalSlip(mid)-targetSlip;
      if(fLo*fMid<=0)hi=mid;else{lo=mid;fLo=fMid;}
     }
     desiredWheel=(lo+hi)*.5;
    }else desiredWheel=bestD;
   }
  }
 }
 const steer=clamp(desiredWheel/Math.max(1e-6,steerLim),-1,1);
 if(extremeWallYaw){
  return {steer,brake:u<-.4,gas:u>=-.4};
 }
 const heavySlide=powerTiresCandidate&&Math.abs(slip)>.22&&bot.speed>10;
 const brake=bot.speed>safe+.55;
 return {steer,brake,gas:!brake&&!heavySlide&&bot.speed<=safe+.35};
}
function resolveRivalRail(bot,dt){
 const limit=RAIL_INNER-carLateralExtent(bot.yaw),nearWall=Math.abs(bot.l)>=limit-.08;
 if(Math.abs(bot.l)>limit){
  const side=Math.sign(bot.l)||1;
  bot.l=side*Math.max(0,limit-.012);
  const vn=bot.vL*side;
  if(vn>0){bot.vL=-side*Math.min(1.2,vn*.06);bot.vS*=clamp(1-vn*.012,.86,1)}
  if(bot.spin*side>0)bot.spin*=.15;
  const into=bot.yaw*side;
  if(into>-.05){
   const alignRate=clamp(.9+Math.max(0,into)*2.6,.9,4.2);
   bot.spin=clamp(bot.spin-side*Math.min(1.9,Math.max(.35,into*1.8)),-2.1,2.1);
   bot.yaw=wrapAngle(bot.yaw-side*Math.min(Math.max(.04,into+.05),alignRate*dt));
  }
  if(roadDriving)bot.turnRate=bot.spin;
  const reLimit=RAIL_INNER-carLateralExtent(bot.yaw);
  if(Math.abs(bot.l)>reLimit)bot.l=side*Math.max(0,reLimit-.008);
 }
 if((nearWall||Math.abs(bot.l)>(powerTiresCandidate?5.05:5.4))&&(bot.vS<(powerTiresCandidate?4.2:2.4)||Math.abs(bot.yaw)>(powerTiresCandidate?.55:.85))){
  bot.wallStuck=(bot.wallStuck||0)+dt;
  const side=Math.sign(bot.l)||(Math.sign(bot.yaw)||1);
  if(bot.wallStuck>.26){
   const pull=clamp((bot.wallStuck-.26)*2.6,.25,1);
   bot.yaw=wrapAngle(bot.yaw-wrapAngle(bot.yaw)*Math.min(1,dt*4.4*pull));
   bot.spin=clamp(-wrapAngle(bot.yaw)*1.6,-1.8,1.8);
   if(roadDriving)bot.turnRate=bot.spin;
   bot.vL=mix(bot.vL,-side*2.1*pull,1-Math.exp(-dt*7));
   if(Math.abs(bot.yaw)<.75)bot.vS=Math.max(bot.vS,4.0*pull);
   const safeLimit=RAIL_INNER-carLateralExtent(bot.yaw);
   if(Math.abs(bot.l)>safeLimit)bot.l=Math.sign(bot.l)*Math.max(0,safeLimit-.01);
  }
 }else bot.wallStuck=Math.max(0,(bot.wallStuck||0)-dt*2.5);
 bot.speed=Math.hypot(bot.vS,bot.vL);
 bot.velocityYaw=bot.speed>.01?Math.atan2(bot.vL,bot.vS):bot.yaw;
 bot.lateralSpeed=bot.vL;
}
function stepRoadRival(bot,dt){
 const plan=planRivalTraffic(bot,dt),pace=1-bot.index*.036;
 const prevU=(bot.vS||0)*Math.cos(bot.yaw||0)+(bot.vL||0)*Math.sin(bot.yaw||0);
 const controls=rivalRoadControls(bot,plan.lane,pace,plan.speedCap);
 bot.braking=Boolean(controls.brake);
 RoadVehicleModel.step(bot,controls,dt,{powerTires:powerTiresCandidate});
 advanceRoadPose(bot,dt);
 resolveRivalRail(bot,dt);
 const nextU=(bot.vS||0)*Math.cos(bot.yaw||0)+(bot.vL||0)*Math.sin(bot.yaw||0);
 bot.ax=dt>1e-5?mix(bot.ax||0,clamp((nextU-prevU)/dt,-18,14),1-Math.exp(-dt*24)):0;
 if(bot.s>=raceDistance()){bot.s=raceDistance();bot.finishAt=elapsed;firstFinish??=elapsed;bot.braking=false}
}
function stepLegacyRival(bot,dt){
 const plan=planRivalTraffic(bot,dt);
 let curve=0;for(let d=12;d<=65;d+=10)curve=Math.max(curve,Math.abs(road(bot.s+d).curv));
 const targetVS=Math.min(plan.speedCap,clamp(Math.sqrt(24/Math.max(.004,curve)),24,53)*(1-bot.index*.034));
 const curVS=Number.isFinite(bot.vS)?bot.vS:bot.speed;
 bot.braking=Boolean(curVS>targetVS+.65);
 bot.vS=mix(curVS,targetVS,1-Math.exp(-dt*(curVS>targetVS?4.2:1.35)));
 bot.ax=dt>1e-5?mix(bot.ax||0,clamp((bot.vS-curVS)/dt,-18,14),1-Math.exp(-dt*24)):0;
 const desiredVL=clamp((plan.lane-bot.l)*3.2,-9.5,9.5);
 bot.vL=mix(bot.vL||0,desiredVL,1-Math.exp(-dt*7.5));
 bot.l+=bot.vL*dt;bot.s+=Math.max(0,bot.vS)*dt;
 bot.spin=(bot.spin||0)*Math.exp(-dt*6);
 const curv=road(bot.s+20).curv,targetYaw=Math.atan2(bot.vL,Math.max(5,bot.vS))+clamp(curv*12,-.4,.4);
 const prevYaw=bot.yaw||0;
 bot.yaw=wrapAngle(prevYaw+wrapAngle(targetYaw-prevYaw)*(1-Math.exp(-dt*9))+bot.spin*dt);
 const steerReq=clamp(wrapAngle(targetYaw-prevYaw)*2.2+curv*14,-1,1)*.30;
 bot.roadSteer=mix(bot.roadSteer||0,steerReq,1-Math.exp(-dt*12));
 bot.turnRate=dt>1e-5?wrapAngle(bot.yaw-prevYaw)/dt+(road(bot.s).curv||0)*(bot.vS||0):0;
 resolveRivalRail(bot,dt);
 if(bot.s>=raceDistance()){bot.s=raceDistance();bot.finishAt=elapsed;firstFinish??=elapsed;bot.braking=false}
}
function vehicleContactOBB(a,b){
 const ds=courseDelta(a.s,b.s),dl=a.l-b.l;
 if(Math.abs(ds)>3.7||Math.abs(dl)>3.7)return null;
 const axA=[[Math.cos(a.yaw),Math.sin(a.yaw)],[-Math.sin(a.yaw),Math.cos(a.yaw)]];
 const axB=[[Math.cos(b.yaw),Math.sin(b.yaw)],[-Math.sin(b.yaw),Math.cos(b.yaw)]];
 let pen=Infinity,normal=null;
 for(const n of [axA[0],axA[1],axB[0],axB[1]]){
  const ar=Math.abs(d2(axA[0],n))*CAR_HALF_S+Math.abs(d2(axA[1],n))*CAR_HALF_L;
  const br=Math.abs(d2(axB[0],n))*CAR_HALF_S+Math.abs(d2(axB[1],n))*CAR_HALF_L;
  const proj=d2([ds,dl],n),depth=ar+br-Math.abs(proj);
  if(depth<=0)return null;
  if(depth<pen){pen=depth;const sign=Math.abs(proj)>1e-6?(proj>0?1:-1):(a.l>=b.l?1:-1);normal=[n[0]*sign,n[1]*sign]}
 }
 return {normal,pen,ds,dl,axA,axB};
}
function resolveVehicleContacts(dt){
 if(raceMode!=='circuit'||net.room||!raceBots.length)return;
 for(const bot of raceBots)bot.contactSound=Math.max(0,(bot.contactSound||0)-dt);
 const cars=[];
 if(state==='running'&&(player.jump||0)<=.85)cars.push(player);
 for(const bot of raceBots)if(bot.finishAt===null)cars.push(bot);
 if(cars.length<2)return;
 const invM=1/CAR_MASS,invI=1/CAR_INERTIA;
 for(let iter=0;iter<3;iter++){
  for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
   const a=cars[i],b=cars[j],c=vehicleContactOBB(a,b);
   if(!c)continue;
   const sep=Math.min(c.pen+.004,.45),pushS=c.normal[0]*sep*.5,pushL=c.normal[1]*sep*.5;
   a.s=Math.max(-8,a.s+pushS);b.s=Math.max(-8,b.s-pushS);
   a.l+=pushL;b.l-=pushL;
   const limA=Math.max(0,RAIL_INNER-carLateralExtent(a.yaw)-.008),limB=Math.max(0,RAIL_INNER-carLateralExtent(b.yaw)-.008);
   if(Math.abs(a.l)>limA){const over=a.l-Math.sign(a.l)*limA;a.l-=over;b.l=clamp(b.l-over,-limB,limB)}
   if(Math.abs(b.l)>limB){const over=b.l-Math.sign(b.l)*limB;b.l-=over;a.l=clamp(a.l-over,-limA,limA)}
   const toB=[-c.ds,-c.dl],toA=[c.ds,c.dl];
   const uA=clamp(d2(toB,c.axA[0]),-CAR_HALF_S,CAR_HALF_S)*.55,vA=clamp(d2(toB,c.axA[1]),-CAR_HALF_L,CAR_HALF_L)*.55;
   const uB=clamp(d2(toA,c.axB[0]),-CAR_HALF_S,CAR_HALF_S)*.55,vB=clamp(d2(toA,c.axB[1]),-CAR_HALF_L,CAR_HALF_L)*.55;
   const rA=[c.axA[0][0]*uA+c.axA[1][0]*vA,c.axA[0][1]*uA+c.axA[1][1]*vA];
   const rB=[c.axB[0][0]*uB+c.axB[1][0]*vB,c.axB[0][1]*uB+c.axB[1][1]*vB];
   const velA=[(a.vS||0)-(a.spin||0)*rA[1],(a.vL||0)+(a.spin||0)*rA[0]];
   const velB=[(b.vS||0)-(b.spin||0)*rB[1],(b.vL||0)+(b.spin||0)*rB[0]];
   const rel=[velA[0]-velB[0],velA[1]-velB[1]],vn=d2(rel,c.normal);
   if(vn>=0)continue;
   const rnA=cross2(rA,c.normal),rnB=cross2(rB,c.normal);
   const jn=clamp(-(1+.12)*vn/(2*invM+(rnA*rnA+rnB*rnB)*invI),0,CAR_MASS*8.5);
   const tangent=[-c.normal[1],c.normal[0]],rtA=cross2(rA,tangent),rtB=cross2(rB,tangent),vt=d2(rel,tangent);
   const jt=clamp(-vt/(2*invM+(rtA*rtA+rtB*rtB)*invI),-.14*jn,.14*jn);
   const ix=c.normal[0]*jn+tangent[0]*jt,iy=c.normal[1]*jn+tangent[1]*jt;
   a.vS=(a.vS||0)+ix*invM;a.vL=(a.vL||0)+iy*invM;
   b.vS=(b.vS||0)-ix*invM;b.vL=(b.vL||0)-iy*invM;
   a.spin=clamp((a.spin||0)+clamp((rnA*jn+rtA*jt)*invI,-.85,.85),-1.85,1.85);
   b.spin=clamp((b.spin||0)+clamp(-(rnB*jn+rtB*jt)*invI,-.85,.85),-1.85,1.85);
   if(roadDriving){a.turnRate=a.spin;b.turnRate=b.spin}
   const impact=Math.abs(vn);
   if(a===player||b===player){
    collisionFeedback(impact,'car');
    if(!roadDriving&&impact>4.5){endDrift(false);player.turnRate*=.5;wasDrift=false}
   }else if(impact>=1.2&&(a.contactSound||0)<=0&&(b.contactSound||0)<=0&&Math.abs(courseDelta(a.s,player.s))<28){
    a.contactSound=b.contactSound=.22;
    emit(atRoad(a.s,(a.l+b.l)*.5,.45),Math.min(8,Math.ceil(impact*.6)),[0,1,0]);
    impactSound('car',impact*.5);
   }
  }
 }
 for(const car of cars){
  const lim=Math.max(0,RAIL_INNER-carLateralExtent(car.yaw));
  if(Math.abs(car.l)>lim){const sgn=Math.sign(car.l)||1;car.l=sgn*Math.max(0,lim-.005);if(car.vL*sgn>0)car.vL=0}
  car.speed=Math.hypot(car.vS||0,car.vL||0);
  car.velocityYaw=car.speed>.01?Math.atan2(car.vL,car.vS):car.yaw;
  car.lateralSpeed=car.vL||0;
  if(car!==player&&car.s>=raceDistance()){car.s=raceDistance();car.finishAt=elapsed;firstFinish??=elapsed;car.braking=false}
 }
}
function updateRaceFeatures(dt){
 if(typeof demoDriving!=='undefined'&&demoDriving&&typeof runOrigin!=='undefined')runOrigin='attract-demo';if(typeof runOrigin!=='undefined'&&runOrigin!=='player'&&ghostPoints.length)ghostPoints=[];
 for(const bot of raceBots){
  if(bot.finishAt!==null)continue;
  if(roadDriving)stepRoadRival(bot,dt);else stepLegacyRival(bot,dt);
 }
 resolveVehicleContacts(dt);
 sampleChassisPhysics(dt);
 if(typeof updateDynamicTireMarks==='function')updateDynamicTireMarks(dt);
 if(runOrigin==='player'&&raceMode==='circuit'&&!net.room){ghostClock+=dt;if(ghostClock>=.1){ghostClock=0;ghostPoints.push([Number(raceClock().toFixed(3)),Number(player.s.toFixed(3)),Number(player.l.toFixed(3)),Number(player.yaw.toFixed(4)),Number(player.jump.toFixed(3))])}}
 if(raceMode==='circuit'){
  while(player.s>=nextSector*CIRCUIT_LENGTH/3&&nextSector<=trackInfo().laps*3){raceSplits.push(raceClock());const best=ghostRun?.splits?.[nextSector-1];$('splitLabel').textContent='SECTOR '+((nextSector-1)%3+1)+' / 3';if(best){const delta=raceClock()-best;$('splitDelta').textContent=(delta>0?'+':'−')+Math.abs(delta).toFixed(2)+' s';$('splitDelta').style.color=delta>0?'#f1b8c6':'#b9edcf'}else $('splitDelta').textContent='分段 '+formatTime(raceClock()-(raceSplits[nextSector-2]||0));nextSector++}
  if(player.s>=nextLap*CIRCUIT_LENGTH){const previous=lapTimes.reduce((a,b)=>a+b,0);lapTimes.push(raceClock()-previous);$('lapTimeLabel').textContent='上一圈 '+formatTime(lapTimes.at(-1));if(nextLap<trackInfo().laps)announce('LAP '+(nextLap+1),'上一圈 '+formatTime(lapTimes.at(-1)),1.5);nextLap++}
 }
 if(firstFinish!==null&&elapsed-firstFinish>30&&player.s<raceDistance()){raceDNF=true;raceDNFReason='本局未能在倒计时结束前完赛，可以再挑战一次。';finish();return}
 featureClock+=dt;if(featureClock>.18){featureClock=0;updateLocalPosition()}
}
function updateLocalPosition(){
 if(net.room){$('localPosition').textContent='ONLINE';$('eventLabel').textContent='好友房间 · '+net.room.code;return}
 const done=state==='finished',result={time:done&&!raceDNF?raceClock():null,s:player.s};
 // Finished bots share the endpoint: progress alone would falsely show first place.
 // Match the result list's stable tie order (bots precede the player).
 const pos=1+raceBots.filter(b=>done?compareRaceResults({time:b.finishAt,s:b.s},result)<=0:b.finishAt!==null||b.s>player.s).length;
 $('localPosition').textContent=raceBots.length?'POS '+pos+' / 4':eventType==='practice'?'PRACTICE':'TIME ATTACK';
 $('eventLabel').textContent=done?(raceDNF?'未完赛':raceMode==='endless'?'巡游结束':'已完赛'):firstFinish!==null?'完赛倒计时 '+Math.max(0,30-Math.floor(elapsed-firstFinish))+' s':raceMode==='endless'?'无尽巡游':trackInfo().name;
}
function compareRaceResults(a,b){return a.time===null&&b.time===null?b.s-a.s:a.time===null?1:b.time===null?-1:a.time-b.time}
// Keep the established 32–62 m route window and threshold in one place.
// The current curvature only suppresses a boost suggestion while still in a bend;
// this is coaching, not a guarantee that a full nitro burst will be safe.
function routePreview(s){
 const turn=wrapAngle(road(s+62).h-road(s+32).h);
 return {turn,direction:Math.abs(turn)<.05?0:Math.sign(turn),currentCurve:road(s).curv};
}
function updateCoach(route=routePreview(player.s)){
 if(roadDriving){const bend=route.direction>0?'右弯':route.direction<0?'左弯':'';$('coach').textContent=player.drifting?'轮胎侧滑：松油，平顺修正方向。':bend?'前方'+bend+'：入弯前制动，弯心稳住，出弯再加油。':'W / ↑ 油门 · S / ↓ 制动，观察前方路线。';return;}
 const bend=route.direction>0?'右弯':route.direction<0?'左弯':'',jets=player.smallJets>0&&player.smallWindow>0;
 let text='W / ↑ 加速，观察前方弯道。';
 // One action wins: recovering a slide must not be overwritten by a boost hint.
 if(player.drifting&&player.driftPhase==='counter')text='反打收车：稳住方向，松开 Shift 收漂。'+(jets?'小喷已就绪。':'');
 else if(player.drifting&&player.driftPhase==='release'||player.driftPhase==='exit'&&player.exitTime>0)text='收漂中：先稳住方向。'+(jets?'小喷已就绪，车头稳定后衔接。':'');
 else if(player.drifting)text=player.driftPhase==='entry'?'起漂中：小幅转向，准备反打收车。':'漂移中：反按方向收车，松开 Shift 收漂。';
 else if(jets)text='小喷 ×'+player.smallJets+'：车头稳定后点空格 / Q。'+(player.smallJets>1?'连续两次可双喷。':'');
 else if(player.nitroTime>0)text='氮气喷射中：'+(bend?'前方'+bend+'，稳住方向。':'保持路线，无需重复按 E / C。');
 else if(player.speed>10){
  if(bend)text='前方'+bend+'：先收油控速，平顺转向。';
  else if(player.nitro>0&&player.speed>15&&Math.abs(route.currentCurve)<.006)text='前方直道：车身稳定后，可选 E / C 氮气。';
  else text='前方直道：稳住方向，留意下一弯。';
 }
 $('coach').textContent=text;
}
function drawRaceResults(){
 const list=net.room?net.members.filter(m=>m.id!==net.id).map(m=>({name:m.name,time:m.snapshot?.finished?m.snapshot.time:null,s:m.snapshot?.s||0})):raceBots.map(b=>({name:b.name,time:b.finishAt,s:b.s}));
 list.push({name:profile.name+'（你）',time:raceDNF?null:raceClock(),s:player.s});list.sort(compareRaceResults);$('resultGrid').replaceChildren();
 if(list.length>1)for(let i=0;i<list.length;i++){const row=document.createElement('div');row.className='result-row';const n=document.createElement('span'),t=document.createElement('b');n.textContent=(i+1)+'. '+list[i].name;t.textContent=list[i].time===null?(net.room?.status==='racing'?'比赛中':'未完赛'):formatTime(list[i].time);row.append(n,t);$('resultGrid').appendChild(row)}
}
function completeRaceFeatures(){
 demoDriving=false;drawRaceResults();
 updateLocalPosition();
 if(raceDNF){
  const reason=(typeof raceDNFReason==='string'&&raceDNFReason.trim())||(firstFinish!==null&&elapsed-firstFinish>30?'本局未能在倒计时结束前完赛，可以再挑战一次。':'本次未达完赛条件，可重新挑战。');
  $('resultDistance').textContent='DNF';$('resultNote').textContent=reason;$('submitRun').disabled=true;pendingRun=null;
 }
 $('coach').hidden=true;
}
// Shared renderer cue: speed is the physical magnitude in m/s, not HUD km/h.
// Preserve the established road grip margin and the original legacy rule.
// This centerline preview is advisory, not a full braking/traction prediction.
function routeArrowNeedsBrake(curvature,speed){
 return roadDriving?Math.abs(curvature)*speed*speed>RoadVehicleModel.config.gripAcceleration*.8:Math.abs(curvature)*speed>.95;
}
function renderRaceFeatures(origin,dt){
 ghostPose=null;
 const capturing=typeof captureRuntime!=='undefined'&&Boolean(captureRuntime?.active);
 const safeDt=Number.isFinite(dt)&&dt>0?dt:0;
 if(!capturing){
  if(typeof bodyNode!=='undefined'&&bodyNode&&typeof player!=='undefined'&&player){
   updatePlayerChassisAndLamps(safeDt);
  }
  if(typeof roadDriving!=='undefined'&&roadDriving&&typeof cameraFov==='number'&&typeof settings!=='undefined'&&Number.isFinite(settings?.fov)){
   updateDynamicRoadFov(safeDt);
  }
 }
 for(const bot of raceBots){
  const rr=road(bot.s);
  bot.node.local=trs(sub(atRoad(bot.s,bot.l,.07),origin),[.97,.97,.97],[0,-rr.h-bot.yaw,Math.atan(rr.slope)]);
  world.add(bot.node);
  for(let i=0;i<tires.length;i++){
   const w=tires[i];
   bot.node.children[2+i].local=!capturing&&w.front&&typeof ry==='function'?mm(translation(w.x,.41,w.z),mm(ry(-(bot.roadSteer||0)),rz(-bot.s/.4))):mm(translation(w.x,.41,w.z),rz(-bot.s/.4));
  }
  if(!capturing)articulateRivalPose(bot,rr,safeDt);
 }
 if(settings?.ghost!==false&&ghostNode&&ghostRun?.points?.length>1&&state==='running'){const points=ghostRun.points,t=raceClock();while(ghostCursor>0&&points[ghostCursor][0]>t)ghostCursor--;while(ghostCursor<points.length-2&&points[ghostCursor+1][0]<t)ghostCursor++;const a=points[ghostCursor],b=points[ghostCursor+1],u=clamp((t-a[0])/(b[0]-a[0]||1),0,1),s=mix(a[1],b[1],u),l=mix(a[2],b[2],u),yaw=a[3]+wrapAngle(b[3]-a[3])*u;const jump=mix(a[4],b[4],u);ghostPose={s,l,yaw,jump};const rr=road(s);ghostNode.local=trs(sub(atRoad(s,l,.07+jump),origin),[.97,.97,.97],[0,-rr.h-yaw,0]);world.add(ghostNode)}
 if(settings.line&&state==='running')for(let i=0;i<routeArrows.length;i++){const s=player.s+12+i*9,rr=road(s),lane=clamp(rr.curv*80,-2.1,2.1),n=routeArrows[i];n.mesh=routeArrowMeshes[routeArrowNeedsBrake(rr.curv,player.speed)?1:0];n.local=trs(sub(atRoad(s,lane,.085),origin),[1,1,1],[0,-rr.h,0]);world.add(n)}
}
const SUSP_OMEGA=14.5,SUSP_ZETA=.82,PITCH_LIMIT=.068,ROLL_LIMIT=.115,HEAVE_LIMIT=.032;
const LAMP_ACTIVE_SCALE=[1,1,1],LAMP_IDLE_SCALE=[.35,.45,.65];
const chassisSusp={pitch:0,pitchVel:0,roll:0,rollVel:0,heave:0,heaveVel:0,ax:0,ay:0,prevVx:0,prevVz:0,hasPrevVel:false,renderVx:0,renderVz:0,hasRenderVel:false,kerbPhase:0,fovOffset:0,tick:0,consumedTick:0};
let tailLampMesh=null;
function resetChassisSuspension(){
 chassisSusp.pitch=0;chassisSusp.pitchVel=0;chassisSusp.roll=0;chassisSusp.rollVel=0;chassisSusp.heave=0;chassisSusp.heaveVel=0;
 chassisSusp.ax=0;chassisSusp.ay=0;chassisSusp.prevVx=0;chassisSusp.prevVz=0;chassisSusp.hasPrevVel=false;
 chassisSusp.renderVx=0;chassisSusp.renderVz=0;chassisSusp.hasRenderVel=false;chassisSusp.kerbPhase=0;chassisSusp.fovOffset=0;
 chassisSusp.tick=0;chassisSusp.consumedTick=0;
}
function samplePlayerWorldVel(){
 const r=typeof road==='function'?road(player.s||0):{h:0,curv:0},h=r.h||0,ch=Math.cos(h),sh=Math.sin(h),yaw=player.yaw||0;
 const rawVS=Number.isFinite(player.vS)?player.vS:0,rawVL=Number.isFinite(player.vL)?player.vL:0;
 const planar=Math.hypot(rawVS,rawVL),spd=Number.isFinite(player.speed)?player.speed:planar;
 const fallback=planar<1e-4&&spd>1e-3;
 const vS=fallback?Math.cos(yaw)*spd:rawVS,vL=fallback?Math.sin(yaw)*spd:rawVL;
 return {vx:vS*ch-vL*sh,vz:vS*sh+vL*ch,psi:h+yaw,r,spd};
}
function sampleChassisPhysics(dt){
 if((typeof captureRuntime!=='undefined'&&captureRuntime?.active)||typeof player==='undefined'||!player||!Number.isFinite(dt)||dt<=1e-5)return;
 if(!player.prevPose)chassisSusp.hasPrevVel=false;
 const {vx,vz,psi}=samplePlayerWorldVel();
 if(chassisSusp.hasPrevVel&&state==='running'){
  const dvx=(vx-chassisSusp.prevVx)/dt,dvz=(vz-chassisSusp.prevVz)/dt;
  const rawAx=clamp(dvx*Math.cos(psi)+dvz*Math.sin(psi),-24,20);
  const rawAy=clamp(-dvx*Math.sin(psi)+dvz*Math.cos(psi),-26,26);
  const blend=1-Math.exp(-dt*28);
  chassisSusp.ax=mix(chassisSusp.ax,rawAx,blend);
  chassisSusp.ay=mix(chassisSusp.ay,rawAy,blend);
 }else if(state!=='running'){
  chassisSusp.ax=0;chassisSusp.ay=0;
 }
 chassisSusp.prevVx=vx;chassisSusp.prevVz=vz;chassisSusp.hasPrevVel=true;
 chassisSusp.renderVx=vx;chassisSusp.renderVz=vz;chassisSusp.hasRenderVel=true;
 chassisSusp.tick++;
}
function stepSpringAxis(pos,vel,target,dt,limit){
 let x=Number.isFinite(pos)?pos:0,v=Number.isFinite(vel)?vel:0;
 const tgt=clamp(Number.isFinite(target)?target:0,-limit,limit);
 if(Number.isFinite(dt)&&dt>0){
  const total=Math.min(dt,1),steps=Math.max(1,Math.ceil(total/(1/240))),h=total/steps;
  const w2=SUSP_OMEGA*SUSP_OMEGA,damp=2*SUSP_ZETA*SUSP_OMEGA;
  for(let i=0;i<steps;i++){
   const acc=w2*(tgt-x)-damp*v;
   v+=acc*h;
   x+=v*h;
  }
 }
 if(!Number.isFinite(x)||!Number.isFinite(v)){x=0;v=0}
 if(x>limit){x=limit;if(v>0)v=0}
 else if(x<-limit){x=-limit;if(v<0)v=0}
 return [x,v];
}
function getTailLampMesh(){
 if(tailLampMesh)return tailLampMesh;
 if(typeof Collector!=='function'||typeof box!=='function')return null;
 const c=new Collector();
 box(c,[.006,0,0],[.032,.136,.305],'#5c0c1e',.028,[0,0,0],.35);
 box(c,[-.006,0,0],[.038,.122,.288],'#ff2e55',.032,[0,0,0],.85);
 box(c,[-.016,0,0],[.024,.064,.210],'#ffd8e1',.018,[0,0,0],.95);
 tailLampMesh=c.finish();
 tailLampMesh.unlit=true;
 tailLampMesh.paintable=false;
 return tailLampMesh;
}
function ensureTailLamps(chassis){
 if(!chassis||typeof Node!=='function')return null;
 const mesh=getTailLampMesh();if(!mesh)return null;
 if(Array.isArray(chassis._tailLamps)&&chassis._tailLamps.length===2&&chassis.children.includes(chassis._tailLamps[0]))return chassis._tailLamps;
 const existing=Array.isArray(chassis.children)?chassis.children.filter(c=>c?.mesh===mesh):[];
 if(existing.length===2){
  existing[0].shadow=false;existing[0].side=-1;existing[0].role='tail-lamp';
  existing[1].shadow=false;existing[1].side=1;existing[1].role='tail-lamp';
  chassis._tailLamps=existing;
  return existing;
 }
 if(existing.length)chassis.children=chassis.children.filter(c=>c?.mesh!==mesh);
 const pair=[-1,1].map(side=>{
  const n=new Node(mesh,trs([-1.585,.62,side*.553],LAMP_IDLE_SCALE));
  n.shadow=false;n.side=side;n.role='tail-lamp';
  chassis.add(n);
  return n;
 });
 chassis._tailLamps=pair;
 return pair;
}
function updateTailLamps(chassis,active){
 const pair=ensureTailLamps(chassis);if(!pair)return;
 const scale=active?LAMP_ACTIVE_SCALE:LAMP_IDLE_SCALE;
 for(let i=0;i<2;i++){
  const side=pair[i].side??(i===0?-1:1);
  pair[i].local=trs([-1.585,.62,side*.553],scale);
 }
}
function updatePlayerChassisAndLamps(safeDt){
 if(chassisSusp.consumedTick!==chassisSusp.tick){
  chassisSusp.consumedTick=chassisSusp.tick;
 }else if(state==='running'&&safeDt>1e-5){
  const {vx,vz,psi,r,spd}=samplePlayerWorldVel();
  if(chassisSusp.hasRenderVel){
   const moved=Math.hypot(vx-chassisSusp.renderVx,vz-chassisSusp.renderVz)>1e-5;
   if(moved){
    const dvx=(vx-chassisSusp.renderVx)/safeDt,dvz=(vz-chassisSusp.renderVz)/safeDt;
    const rawAx=clamp(dvx*Math.cos(psi)+dvz*Math.sin(psi),-24,20);
    const rawAy=clamp(-dvx*Math.sin(psi)+dvz*Math.cos(psi),-26,26);
    const blend=1-Math.exp(-safeDt*28);
    chassisSusp.ax=mix(chassisSusp.ax,rawAx,blend);
    chassisSusp.ay=mix(chassisSusp.ay,rawAy,blend);
   }else if(chassisSusp.tick===0){
    const omega=(player.turnRate??player.spin)??((r.curv||0)*spd);
    const brakingNow=typeof input!=='undefined'&&Boolean(input?.brake)&&spd>.5;
    const gasNow=typeof input!=='undefined'&&Boolean(input?.gas)&&!brakingNow;
    const estAx=Number.isFinite(player.roadAx)?player.roadAx:(brakingNow?-7.5:gasNow?4.5:0);
    const estAy=Number.isFinite(player.roadAy)?player.roadAy:spd*omega;
    const blend=1-Math.exp(-safeDt*28);
    chassisSusp.ax=mix(chassisSusp.ax,clamp(estAx,-24,20),blend);
    chassisSusp.ay=mix(chassisSusp.ay,clamp(estAy,-26,26),blend);
   }
  }
  chassisSusp.renderVx=vx;chassisSusp.renderVz=vz;chassisSusp.hasRenderVel=true;
 }else if(state!=='running'){
  chassisSusp.ax=0;chassisSusp.ay=0;
 }
 const running=state==='running';
 const airScale=clamp(1-(player.jump||0)/.14,0,1);
 const onKerb=running&&Math.abs(player.l||0)>6.52&&(player.jump||0)<.08&&(player.speed||0)>3;
 if(onKerb&&safeDt>0)chassisSusp.kerbPhase=(chassisSusp.kerbPhase+safeDt*clamp((player.speed||0)*3.2,16,86))%(Math.PI*2);
 const kerbAmp=onKerb?clamp(((player.speed||0)-3)/20,.2,1)*clamp((Math.abs(player.l||0)-6.52)/.35,.3,1):0;
 const kerbSide=Math.sign(player.l||0)||1;
 const kerbHeave=kerbAmp*(.007+.015*Math.sin(chassisSusp.kerbPhase)+.006*Math.sin(chassisSusp.kerbPhase*2.3));
 const kerbRoll=kerbAmp*(-kerbSide*(.012+.020*Math.sin(chassisSusp.kerbPhase*1.15)));
 const pitchTarget=running?clamp(chassisSusp.ax*.0072*airScale,-PITCH_LIMIT,PITCH_LIMIT):0;
 const rollTarget=running?clamp(-chassisSusp.ay*.0068*airScale+kerbRoll,-ROLL_LIMIT,ROLL_LIMIT):0;
 const loadSquat=running?-clamp((Math.abs(chassisSusp.ax)*.00045+Math.abs(chassisSusp.ay)*.00035)*airScale,0,.010):0;
 const heaveTarget=running?clamp(loadSquat+kerbHeave,-HEAVE_LIMIT,HEAVE_LIMIT):0;
 [chassisSusp.pitch,chassisSusp.pitchVel]=stepSpringAxis(chassisSusp.pitch,chassisSusp.pitchVel,pitchTarget,safeDt,PITCH_LIMIT);
 [chassisSusp.roll,chassisSusp.rollVel]=stepSpringAxis(chassisSusp.roll,chassisSusp.rollVel,rollTarget,safeDt,ROLL_LIMIT);
 [chassisSusp.heave,chassisSusp.heaveVel]=stepSpringAxis(chassisSusp.heave,chassisSusp.heaveVel,heaveTarget,safeDt,HEAVE_LIMIT);
 const tNow=typeof gameTime==='number'?gameTime:0,stNow=typeof steering==='number'?steering:player.steering||0;
 const baseRoll=-stNow*Math.min(.09,(player.speed||0)*.003),bob=Math.sin(tNow*18)*Math.min(.012,(player.speed||0)*.0005);
 const totalRoll=baseRoll+chassisSusp.roll,totalBob=bob+chassisSusp.heave;
 bodyNode.local=trs([0,totalBob,0],[1,1,1],[totalRoll,0,chassisSusp.pitch]);
 if(typeof headNode!=='undefined'&&headNode){
  const curvAhead=typeof road==='function'?road((player.s||0)+18).curv||0:0;
  const headRoll=clamp(-totalRoll*.55,-.14,.14);
  const headYaw=clamp(-(stNow*.14+clamp(curvAhead*3.2,-.09,.09)),-.24,.24);
  const headPitch=clamp(chassisSusp.pitch*.45,-.04,.04);
  headNode.local=trs([-.31-Math.sin(chassisSusp.pitch)*1.1,1.57+totalBob,Math.sin(chassisSusp.roll)*.85],[1,1,1],[headRoll,headYaw,headPitch]);
 }
 const playerBraking=running&&typeof input!=='undefined'&&Boolean(input?.brake);
 updateTailLamps(bodyNode,playerBraking);
}
function updateDynamicRoadFov(safeDt){
 if(state!=='running'){
  chassisSusp.fovOffset=0;
  if(state!=='ready'&&state!=='finished')cameraFov=settings.fov;
  return;
 }
 const cruise=typeof RoadVehicleModel!=='undefined'?((typeof powerTiresCandidate!=='undefined'&&powerTiresCandidate)?RoadVehicleModel.powerConfig.cruise:RoadVehicleModel.config.cruise):32.5;
 const spd=Math.max(0,player?.speed||0),speedNorm=clamp(spd/Math.max(1,cruise),0,1);
 const speedExpand=4.2*Math.pow(speedNorm,1.08);
 const brakeDecel=typeof RoadVehicleModel!=='undefined'?RoadVehicleModel.config.brakeAcceleration:7.5;
 const brakingInput=typeof input!=='undefined'&&Boolean(input?.brake)&&spd>.8;
 const decelNorm=clamp(Math.max(brakingInput?.72:0,-chassisSusp.ax/Math.max(1,brakeDecel)),0,1);
 const targetOffset=clamp(speedExpand*(1-.55*decelNorm)-1.4*decelNorm,-1.4,4.2);
 const alpha=safeDt>0?1-Math.exp(-safeDt*6.5):0;
 chassisSusp.fovOffset=clamp(mix(chassisSusp.fovOffset,targetOffset,alpha),-1.4,4.2);
 cameraFov=settings.fov+chassisSusp.fovOffset;
}
function articulateRivalPose(bot,rr,safeDt){
 const chassis=bot.node?.children?.[0],head=bot.node?.children?.[1];
 const running=state==='running'&&bot.finishAt===null;
 const spd=Math.max(0,bot.speed||0),steerAngle=bot.roadSteer||0;
 const steerLim=typeof RoadVehicleModel!=='undefined'?RoadVehicleModel.steeringLimit(spd):.35;
 const steerNorm=clamp(steerAngle/Math.max(.08,steerLim),-1,1);
 const omega=Math.abs(bot.turnRate||0)>1e-4?bot.turnRate:(Math.abs(bot.spin||0)>1e-4?bot.spin:spd*Math.tan(steerAngle)/2.08);
 const ay=clamp(spd*omega,-18,18);
 const targetRoll=running?clamp(-steerNorm*Math.min(.075,spd*.0028)-ay*.0048,-ROLL_LIMIT,ROLL_LIMIT):0;
 const braking=running&&Boolean(bot.braking);
 const targetPitch=running?(braking?-clamp(.026+spd*.0011,.022,PITCH_LIMIT):clamp((bot.ax||0)*.005,-PITCH_LIMIT,.034)):0;
 const alpha=safeDt>0?1-Math.exp(-safeDt*11):1;
 bot.visualRoll=clamp(mix(bot.visualRoll||0,targetRoll,alpha),-ROLL_LIMIT,ROLL_LIMIT);
 bot.visualPitch=clamp(mix(bot.visualPitch||0,targetPitch,alpha),-PITCH_LIMIT,PITCH_LIMIT);
 bot.visualSteer=clamp(mix(bot.visualSteer||0,running?steerNorm:0,alpha),-1,1);
 const tNow=typeof gameTime==='number'?gameTime:0;
 const bob=running?Math.sin(tNow*17+(bot.index||0)*2.1)*Math.min(.01,spd*.00045):0;
 if(chassis){
  chassis.local=trs([0,bob,0],[1,1,1],[bot.visualRoll,0,bot.visualPitch]);
  updateTailLamps(chassis,braking);
 }
   if(head){
    const curvAhead=typeof road==='function'?road((bot.s||0)+16).curv||0:rr?.curv||0;
    const headRoll=clamp(-bot.visualRoll*.55,-.13,.13);
    const headYaw=clamp(-(bot.visualSteer*.15+clamp(curvAhead*3.2,-.09,.09)),-.24,.24);
    const headPitch=clamp(bot.visualPitch*.45,-.038,.038);
    head.local=trs([-.31-Math.sin(bot.visualPitch)*1.1,1.57+bob,Math.sin(bot.visualRoll)*.85],[1,1,1],[headRoll,headYaw,headPitch]);
   }
  }
 let dynamicSkidClock=0,playerRoadRear=null;
 function resetDynamicTireMarks(){
  dynamicSkidClock=0;playerRoadRear=null;
  if(typeof raceBots!=='undefined'&&Array.isArray(raceBots))for(const b of raceBots)b.lastRear=null;
 }
 function emitRearTirePair(car,prevRear,dustIntensity){
  if(typeof road!=='function'||typeof atRoad!=='function'||typeof trs!=='function'||typeof transform!=='function'||typeof skids==='undefined'||!Array.isArray(skids)||!skids.length)return null;
  const r=road(car.s),p=atRoad(car.s,car.l,.085),m=trs(p,[.97,.97,.97],[0,-r.h-(car.yaw||0),Math.atan(r.slope||0)]);
  const rear=[-1,1].map(side=>transform(m,[-1.02,0,side*.83]));
  if(prevRear&&typeof skidIndex==='number'){
   for(let j=0;j<2;j++){
    const d=sub(rear[j],prevRear[j]),len=Math.hypot(d[0],d[2]);
    if(len>.045&&len<3.2){
     const mark=skids[skidIndex++%skids.length];
     if(mark){mark.p=mul(add(rear[j],prevRear[j]),.5);mark.length=len+.035;mark.angle=-Math.atan2(d[2],d[0]);mark.life=2.1;}
    }
   }
  }
  if(dustIntensity>=1&&typeof emit==='function')emit(atRoad(car.s-1.02,car.l,.19),1,mul(r.T,-1.35));
  return rear;
 }
 function updateDynamicTireMarks(dt){
  if((typeof captureRuntime!=='undefined'&&captureRuntime?.active)||typeof state==='undefined'||state!=='running'||!Number.isFinite(dt)||dt<=0){
   playerRoadRear=null;return;
  }
  dynamicSkidClock+=dt;
  if(dynamicSkidClock<.026)return;
  dynamicSkidClock=0;
  const isRoad=typeof roadDriving!=='undefined'&&Boolean(roadDriving);
  if(isRoad&&typeof player!=='undefined'&&player){
   const pSlip=Math.abs(wrapAngle((player.yaw||0)-(player.velocityYaw??player.yaw??0)));
   const baseRecording=Boolean(player.drifting||(player.exitTime>0&&pSlip>.06));
   const brakeLoad=typeof input!=='undefined'&&Boolean(input?.brake)&&(-chassisSusp.ax>=4.8);
   const combinedLoad=Math.hypot(chassisSusp.ax/7.5,chassisSusp.ay/10.5)>=.84;
   if(!baseRecording&&(player.speed||0)>7.2&&(player.jump||0)<=.08&&(brakeLoad||combinedLoad)){
    playerRoadRear=emitRearTirePair(player,playerRoadRear,(-chassisSusp.ax>=5.8||combinedLoad)?1:0);
   }else playerRoadRear=null;
  }else playerRoadRear=null;
  if(typeof raceBots!=='undefined'&&Array.isArray(raceBots)){
   for(const bot of raceBots){
    if(!bot||bot.finishAt!==null){if(bot)bot.lastRear=null;continue;}
    const nearPlayer=typeof player==='undefined'||!player||typeof courseDelta!=='function'||Math.abs(courseDelta(bot.s,player.s))<95;
    const bSlip=Math.abs(wrapAngle((bot.yaw||0)-(bot.velocityYaw??bot.yaw??0)));
    const hardBrake=isRoad&&Boolean(bot.braking)&&(bot.ax||0)<=-4.5;
    const hardCorner=bSlip>(isRoad?.095:.145);
    if(nearPlayer&&(bot.speed||0)>7.5&&(hardBrake||hardCorner)){
     bot.lastRear=emitRearTirePair(bot,bot.lastRear,(hardBrake&&(bot.ax||0)<=-5.6)||bSlip>.15?1:0);
    }else bot.lastRear=null;
   }
  }
 }
let frameDurations=[],perfClock=0,lastPerfTime=gameClock.now(),gamepadPrior={},gamepadConnected=false,gamepadOwner=null;
const gamepadHeldOnHandoff=new Set();
function updateDiagnostics(now,dt){
 const duration=now-lastPerfTime;lastPerfTime=now;if(duration>0&&duration<1000)frameDurations.push(duration);if(frameDurations.length>180)frameDurations.shift();perfClock+=dt;if(perfClock<.25)return;perfClock=0;
 const avg=frameDurations.reduce((a,b)=>a+b,0)/(frameDurations.length||1),sorted=[...frameDurations].sort((a,b)=>a-b),p95=sorted[Math.floor(sorted.length*.95)]||0;
 $('diagnostics').textContent='REBORN / '+(software?'Canvas compatibility':'Three.js WebGL 2')+'\nFPS '+Math.round(1000/(avg||16.7))+' | frame p95 '+p95.toFixed(1)+' ms\n'+(software?'WebGL draw/triangles: n/a':'Draw '+renderStats.drawCalls+' | triangles '+renderStats.triangles)+'\nState '+state+' | event '+eventType+'\ns '+player.s.toFixed(1)+' / '+raceDistance().toFixed(1)+' | l '+player.l.toFixed(2)+'\nspeed '+(player.speed*3.6).toFixed(1)+' km/h\nsteer '+steering.toFixed(2)+' | slip '+(wrapAngle(player.yaw-player.velocityYaw)*180/Math.PI).toFixed(1)+'°\ndrift '+player.driftPhase+' | small '+player.smallJets+' | nitro '+player.nitro+'\nready '+(net.ready?'yes':'no')+' | peers '+net.peers.size+(audio?.rail?'\nrail '+Object.values(audio.rail.status().states).join('/')+' | '+audio.rail.status().last+' #'+audio.rail.status().played:'');
}
function updateDrivingAssists(dt){
 assistedSteer=null;if(typeof demoDriving!=='undefined'&&demoDriving&&typeof runOrigin!=='undefined')runOrigin='attract-demo';
 if(demoDriving&&state==='running'){
  if(roadDriving){const controls=roadDriverControls(player);assistedSteer=controls.steer;input.brake=controls.brake;input.gas=controls.gas;return;}

  let curvature=0;for(let d=15;d<=90;d+=10)curvature=Math.max(curvature,Math.abs(road(player.s+d).curv));const safe=clamp(.85/Math.max(.012,curvature),14,48),r=road(player.s),look=atRoad(player.s+clamp(player.speed*.45,12,26),0,0),delta=sub(look,atRoad(player.s,player.l,0)),target=Math.atan2(dot(delta,r.R),dot(delta,r.T)),error=wrapAngle(target-player.velocityYaw);assistedSteer=clamp((error*3+road(player.s+12).curv*player.speed)/1.04,-1,1);input.brake=player.speed>safe+1.5;input.gas=!input.brake;return;
 }
 if(captureRuntime.active)return;
 const rawPads=navigator.getGamepads?.();
 const pads=rawPads?Array.from(rawPads):[];
 const current=gamepadConnected&&gamepadOwner?pads[gamepadOwner.index]:null;
 const same=Boolean(current?.connected&&current.id===gamepadOwner.id);
 // Keep the active pad. Slot 0 retains its old mapping; sparse fallback uses standard controls.
 const pad=same?current:pads[0]?.connected?pads[0]:pads.find(p=>p?.connected&&p.mapping==='standard');
 if(!pad){if(gamepadConnected){refreshControls();gamepadPrior={};gamepadConnected=false}return}
 const handoff=gamepadOwner!==null&&!same;
 if(!same){const index=Number.isInteger(pad.index)&&pad.index>=0?pad.index:pads.indexOf(pad);gamepadOwner={index,id:pad.id};gamepadPrior={};gamepadHeldOnHandoff.clear()}
 gamepadConnected=true;
 refreshControls();const rawAxis=Number(pad.axes?.[0]||0),axis=Number.isFinite(rawAxis)&&Math.abs(rawAxis)>.13?rawAxis:0;if(axis)assistedSteer=axis;
 const buttons=pad.buttons||[];
 const trigger=b=>(b?.value??(b?.pressed?1:0))>.13;
 const states={gas:trigger(buttons[7]),brake:trigger(buttons[6]),drift:!!buttons[2]?.pressed,small:!!buttons[0]?.pressed,boost:!!buttons[1]?.pressed};
 for(const [k,v] of Object.entries(states)){
  if(handoff&&v&&k in controlEdges)gamepadHeldOnHandoff.add(k);
  else if(!v)gamepadHeldOnHandoff.delete(k);
  // Handling observes levels too; a held replacement action needs release before re-arming.
  const active=states[k]=v&&!gamepadHeldOnHandoff.has(k);
  input[k]||=active;if(active&&!gamepadPrior[k]&&k in controlEdges)controlEdges[k]++;
 }
 gamepadPrior=states;
}
