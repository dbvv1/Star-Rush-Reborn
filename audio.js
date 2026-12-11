// Procedural multi-harmonic virtual gearbox, two-stage tires/kerbs, spatial rival Doppler, with optional CC0 rail/driving samples.
let audio=null,sound=true;
const GEAR_UPSHIFT=[7.5,13.5,20,27,34.5],GEAR_DOWNSHIFT=[6.2,12,18.2,25,32.2],GEAR_RATIOS=[15.2,9.8,6.9,5.25,4.2,3.35];
const UPSHIFT_DURATION=.075,BLIP_DURATION=.095,SOUND_SPEED=343,RIVAL_RANGE=24;
// The coast bed belongs to the explicit /road entry, not to the shared road
// driving bundle that may also be served at /.
function isRoadEntry(){return typeof location!=='undefined'&&(location.pathname==='/road'||location.pathname.startsWith('/road/'))}
function setParamTarget(param,value,time,tau){
 if(!param)return;
 if(typeof param.setTargetAtTime==='function')param.setTargetAtTime(value,time,tau);
 else param.value=value;
}
function selectVirtualGear(speed,prevGear){
 let g=Math.max(0,Math.min(5,prevGear|0));const v=Math.max(0,speed||0);
 while(g<5&&v>=GEAR_UPSHIFT[g])g++;
 while(g>0&&v<GEAR_DOWNSHIFT[g-1])g--;
 return g;
}
function gearSteadyRpm(speed,gear,gas){
 const v=Math.max(0,speed||0),g=Math.max(0,Math.min(5,gear|0)),launch=g===0&&gas?Math.max(0,1-v/3.2)*12:0;
 return Math.max(48,Math.min(212,50+v*GEAR_RATIOS[g]+launch));
}
function entityVelocity(e){
 if(Number.isFinite(e?.vS)&&(e.vS!==0||(e.vL||0)!==0||!e.speed))return [e.vS,e.vL||0];
 const yaw=e?.yaw||0,sp=e?.speed||0;return [sp*Math.cos(yaw),sp*Math.sin(yaw)];
}
function longitudinalDelta(a,b){
 if(typeof courseDelta==='function')return courseDelta(a,b);
 let d=(a||0)-(b||0);
 if(typeof raceMode!=='undefined'&&raceMode==='circuit'&&typeof CIRCUIT_LENGTH==='number'&&CIRCUIT_LENGTH>0)d-=Math.round(d/CIRCUIT_LENGTH)*CIRCUIT_LENGTH;
 return d;
}
function findNearestRivals(maxCount=2){
 const list=[];const ps=player.s||0,pl=player.l||0;
 const consider=r=>{
  if(!r||!Number.isFinite(r.s))return;
  const ds=longitudinalDelta(r.s,ps),dl=(r.l||0)-pl,dist=Math.hypot(ds,dl);
  if(dist<RIVAL_RANGE)list.push({entity:r,ds,dl,dist});
 };
 if(typeof raceBots!=='undefined'&&Array.isArray(raceBots))for(const bot of raceBots)consider(bot);
 if(typeof net!=='undefined'&&net?.room&&net.peers&&typeof net.peers.values==='function'){
  for(const peer of net.peers.values())consider(peer?.position||peer?.history?.at?.(-1));
 }
 list.sort((a,b)=>a.dist-b.dist);
 return list.slice(0,maxCount);
}
function findNearestRival(){return findNearestRivals(1)[0]||null;}
function setPanner3dPos(p3d,x,y,z,t){
 if(!p3d)return;
 if(p3d.positionX)setParamTarget(p3d.positionX,x,t,.045);
 if(p3d.positionY)setParamTarget(p3d.positionY,y,t,.045);
 if(p3d.positionZ)setParamTarget(p3d.positionZ,z,t,.045);
 if(!p3d.positionX&&typeof p3d.setPosition==='function')p3d.setPosition(x,y,z);
}
function audioInit(){if(audio)return;try{
 const ctx=new (window.AudioContext||window.webkitAudioContext)(),master=ctx.createGain(),compressor=ctx.createDynamicsCompressor();master.gain.value=sound?.48:0;master.connect(compressor);compressor.threshold.value=-18;compressor.ratio.value=4;compressor.connect(ctx.destination);
 const engineGain=ctx.createGain(),engineFilter=ctx.createBiquadFilter();engineFilter.type='lowpass';engineFilter.frequency.value=1000;engineGain.gain.value=0;
 let engineStage=engineFilter;
 if(typeof ctx.createWaveShaper==='function'){
  const shaper=ctx.createWaveShaper();
  if(shaper){const curve=new Float32Array(257),norm=Math.tanh(1.4);for(let i=0;i<257;i++)curve[i]=Math.tanh((i/128-1)*1.4)/norm;shaper.curve=curve;engineFilter.connect(shaper);engineStage=shaper;}
 }
 engineStage.connect(engineGain);engineGain.connect(master);
 const engine1=ctx.createOscillator(),engine2=ctx.createOscillator(),engine3=ctx.createOscillator(),gearWhine=ctx.createOscillator(),sub=ctx.createOscillator();
 const harmGain=ctx.createGain(),whineGain=ctx.createGain(),subGain=ctx.createGain(),synthGain=ctx.createGain();
 synthGain.gain.value=1;synthGain.connect(engineFilter);harmGain.gain.value=.18;whineGain.gain.value=0;subGain.gain.value=.6;
 engine1.type='sawtooth';engine2.type='triangle';engine3.type='sawtooth';gearWhine.type='sine';sub.type='sine';
 engine2.detune.value=9;engine3.detune.value=-6;
 for(const o of [engine1,engine2]){o.connect(synthGain);o.start()}
 engine3.connect(harmGain);harmGain.connect(synthGain);engine3.start();
 gearWhine.connect(whineGain);whineGain.connect(synthGain);gearWhine.start();
 sub.connect(subGain);subGain.connect(engineFilter);sub.start();
 const noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),data=noise.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
 function noiseLayer(type,freq){const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();source.buffer=noise;source.loop=true;filter.type=type;filter.frequency.value=freq;gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(master);source.start();return {source,filter,gain}}
 const wind=noiseLayer('lowpass',1100),tire=noiseLayer('bandpass',1800),tireEdge=noiseLayer('bandpass',460),turbo=noiseLayer('highpass',2200);
 const windShear=noiseLayer('bandpass',850);
 windShear.filter.Q.value=2.6;
 tire.filter.Q.value=3.5;tireEdge.filter.Q.value=2.4;
 const kerbOsc=ctx.createOscillator(),kerbOscGain=ctx.createGain(),kerbSource=ctx.createBufferSource(),kerbNoiseGain=ctx.createGain(),kerbFilter=ctx.createBiquadFilter(),kerbGain=ctx.createGain();
 kerbOsc.type='sawtooth';kerbOsc.frequency.value=95;kerbOscGain.gain.value=.65;kerbSource.buffer=noise;kerbSource.loop=true;kerbNoiseGain.gain.value=.55;
 kerbFilter.type='bandpass';kerbFilter.frequency.value=195;kerbFilter.Q.value=2.5;kerbGain.gain.value=0;
 kerbOsc.connect(kerbOscGain);kerbOscGain.connect(kerbFilter);kerbSource.connect(kerbNoiseGain);kerbNoiseGain.connect(kerbFilter);kerbFilter.connect(kerbGain);kerbGain.connect(master);
 kerbOsc.start();kerbSource.start();
 const kerb={osc:kerbOsc,oscGain:kerbOscGain,source:kerbSource,noiseGain:kerbNoiseGain,filter:kerbFilter,gain:kerbGain};
 const makeHrtfPanner=(refD=5.5,maxD=36,roll=1.15)=>{
  if(typeof ctx.createPanner!=='function')return null;
  const p=ctx.createPanner();
  p.panningModel='HRTF';p.distanceModel='inverse';p.refDistance=refD;p.maxDistance=maxD;p.rolloffFactor=roll;
  return p;
 };
 const rivalOsc1=ctx.createOscillator(),rivalOsc2=ctx.createOscillator(),rivalHarmGain=ctx.createGain(),rivalFilter=ctx.createBiquadFilter(),rivalGain=ctx.createGain();
 const rivalPanner=typeof ctx.createStereoPanner==='function'?ctx.createStereoPanner():null;
 const rivalPanner3d=makeHrtfPanner(5.5,36,1.15);
 rivalOsc1.type='sawtooth';rivalOsc1.frequency.value=90;rivalOsc2.type='triangle';rivalOsc2.frequency.value=135;rivalOsc2.detune.value=-7;
 rivalHarmGain.gain.value=.55;rivalFilter.type='lowpass';rivalFilter.frequency.value=1600;rivalGain.gain.value=0;
 rivalOsc1.connect(rivalFilter);rivalOsc2.connect(rivalHarmGain);rivalHarmGain.connect(rivalFilter);rivalFilter.connect(rivalGain);
 if(rivalPanner3d){
  rivalGain.connect(rivalPanner3d);
  if(rivalPanner){if(rivalPanner.pan)rivalPanner.pan.value=0;rivalPanner3d.connect(rivalPanner);rivalPanner.connect(master);}
  else rivalPanner3d.connect(master);
 }else if(rivalPanner){if(rivalPanner.pan)rivalPanner.pan.value=0;rivalGain.connect(rivalPanner);rivalPanner.connect(master);}else rivalGain.connect(master);
 rivalOsc1.start();rivalOsc2.start();
 const rival={osc1:rivalOsc1,osc2:rivalOsc2,harmGain:rivalHarmGain,filter:rivalFilter,gain:rivalGain,panner:rivalPanner,panner3d:rivalPanner3d,pan:0,doppler:1,distance:Infinity,gear:0,active:false};
 let rival2=null,spatialCoast=null;
 if(typeof ctx.createPanner==='function'){
  const r2o1=ctx.createOscillator(),r2o2=ctx.createOscillator(),r2hg=ctx.createGain(),r2f=ctx.createBiquadFilter(),r2g=ctx.createGain(),r2p=makeHrtfPanner(5.5,36,1.2);
  r2o1.type='sawtooth';r2o1.frequency.value=88;r2o2.type='triangle';r2o2.frequency.value=132;r2o2.detune.value=6;
  r2hg.gain.value=.5;r2f.type='lowpass';r2f.frequency.value=1500;r2g.gain.value=0;
  r2o1.connect(r2f);r2o2.connect(r2hg);r2hg.connect(r2f);r2f.connect(r2g);r2g.connect(r2p);r2p.connect(master);
  r2o1.start();r2o2.start();
  rival2={osc1:r2o1,osc2:r2o2,filter:r2f,gain:r2g,panner3d:r2p,doppler:1,distance:Infinity,gear:0,active:false};
  const surfSrc=ctx.createBufferSource(),surfFlt=ctx.createBiquadFilter(),surfGain=ctx.createGain(),surfPan=makeHrtfPanner(12,90,.85);
  surfSrc.buffer=noise;surfSrc.loop=true;surfFlt.type='lowpass';surfFlt.frequency.value=185;surfGain.gain.value=0;
  surfSrc.connect(surfFlt);surfFlt.connect(surfGain);surfGain.connect(surfPan);surfPan.connect(master);surfSrc.start();
  let cliffGain=null,cliffPan=null,cliffFlt=null;
  if(typeof ctx.createDelay==='function'){
   const dly=ctx.createDelay(.1);dly.delayTime.value=.028;
   cliffFlt=ctx.createBiquadFilter();cliffFlt.type='bandpass';cliffFlt.frequency.value=920;cliffFlt.Q.value=1.35;
   cliffGain=ctx.createGain();cliffGain.gain.value=0;cliffPan=makeHrtfPanner(6,42,1.25);
   engineStage.connect(dly);dly.connect(cliffFlt);cliffFlt.connect(cliffGain);cliffGain.connect(cliffPan);cliffPan.connect(master);
  }
  spatialCoast={surfSrc,surfFlt,surfGain,surfPan,cliffFlt,cliffGain,cliffPan};
 }
 audio={ctx,master,engine1,engine2,engine3,gearWhine,harmGain,whineGain,sub,engineGain,engineFilter,synthGain,subGain,noise,wind,windShear,tire,tireEdge,kerb,rival,rival2,spatialCoast,turbo,oldSpeed:0,oldBoost:false,gear:0,rpm:50,steadyRpm:50,load:0,upshiftTimer:0,blipTimer:0,overrun:0,burble:0,gripEdge:0,slipScrub:0,lastTime:null,
  windShearLevel:0,bumpStopCount:0,bumpStopCooldown:0,compressed:false,oldJump:0,airbornePeak:0};
 if(typeof drivingAudioConfig!=='undefined'&&drivingAudioConfig.profile==='sample-v1'){audio.driving=createDrivingAudioProfile(ctx,master,engineFilter,drivingAudioConfig.urls);void audio.driving.load();}
 if(Object.keys(railImpactUrls).length){audio.rail=createRailImpactPlayer(ctx,master,railImpactUrls);void audio.rail.load();}
 if(typeof roadDriving!=='undefined'&&roadDriving&&isRoadEntry()&&typeof coastAmbienceConfig!=='undefined'&&coastAmbienceConfig.profile==='coast-v1')audio.coast=createCoastAmbience(ctx,master,coastAmbienceConfig);
}catch(e){}}
function tone(freq=620,duration=.10){if(!sound||!audio||audio.ctx.state!=='running')return;const {ctx,master}=audio,o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(freq,ctx.currentTime);o.frequency.exponentialRampToValueAtTime(freq*1.28,ctx.currentTime+duration);g.gain.setValueAtTime(.07,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+duration);o.connect(g);g.connect(master);o.start();o.stop(ctx.currentTime+duration+.02)}
// One-shot game feedback is dropped while audio is interrupted, never queued for resume.
// Persistent engine/music layers keep their separate lifecycle.
function impactSound(kind,speed){if(!sound||!audio||audio.ctx.state!=='running')return;if(kind==='rail'&&audio.rail?.play(speed))return;const {ctx,master,noise}=audio,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),g=ctx.createGain(),t=ctx.currentTime;src.buffer=noise;filter.type='bandpass';filter.frequency.value=kind==='rail'?1400:kind==='cone'?450:700;filter.Q.value=kind==='rail'?1.5:.6;g.gain.setValueAtTime(Math.min(.3,.035+speed*.018),t);g.gain.exponentialRampToValueAtTime(.001,t+.16);src.connect(filter);filter.connect(g);g.connect(master);src.start();src.stop(t+.20);if(kind==='rail'){const o=ctx.createOscillator(),gain=ctx.createGain();o.type='triangle';o.frequency.setValueAtTime(330,t);o.frequency.exponentialRampToValueAtTime(140,t+.15);gain.gain.setValueAtTime(.07,t);gain.gain.exponentialRampToValueAtTime(.001,t+.2);o.connect(gain);gain.connect(master);o.start();o.stop(t+.21)}}
function bumpStopSound(intensity){
 const {ctx,master,noise}=audio,t=ctx.currentTime;
 const tone=ctx.createOscillator(),body=ctx.createGain();
 tone.type='triangle';
 tone.frequency.setValueAtTime(96,t);
 tone.frequency.exponentialRampToValueAtTime(40,t+.11);
 body.gain.setValueAtTime(.16*intensity,t);
 body.gain.exponentialRampToValueAtTime(.0001,t+.11);
 tone.connect(body);body.connect(master);
 const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),thump=ctx.createGain();
 source.buffer=noise;filter.type='lowpass';filter.frequency.value=210;
 thump.gain.setValueAtTime(.2*intensity,t);
 thump.gain.exponentialRampToValueAtTime(.0001,t+.09);
 source.connect(filter);filter.connect(thump);thump.connect(master);
 tone.start(t);source.start(t);tone.stop(t+.14);source.stop(t+.14);
}
function updateAudio(){if(!audio)return;const a=audio,t=a.ctx.currentTime||0,rawDt=a.lastTime===null?1/60:t-a.lastTime,dt=rawDt>0?Math.min(.1,rawDt):1/120;a.lastTime=t;
 const running=state==='running',audible=running&&sound&&musicSettings.sfxVolume>0,speed=Math.max(0,player.speed||0),gas=!!input.gas,braking=!!input.brake&&speed>5;
 const wrapA=typeof wrapAngle==='function'?wrapAngle:x=>Math.atan2(Math.sin(x),Math.cos(x)),gt=typeof gameTime==='number'?gameTime:t;
 if(!running||!sound||musicSettings.sfxVolume<=0)a.rail?.stop();
 a.master.gain.setTargetAtTime(sound?.48*musicSettings.sfxVolume:0,t,.05);
 // The coastal bed is fetched lazily: only after the /road entry actually
 // selects the coast circuit and its countdown starts. Other circuits on
 // /road, endless mode and `/` never request the clip.
 if(a.coast){const eligible=raceMode==='circuit'&&activeTrackId==='coast-reborn'&&isRoadEntry()&&(state==='countdown'||state==='running');if(eligible)void a.coast.load();const fade=Math.min(coastFade((player.s-380)/40),coastFade((660-player.s)/40)),active=running&&sound&&musicSettings.sfxVolume>0&&raceMode==='circuit'&&activeTrackId==='coast-reborn'&&isRoadEntry();a.coast.update({running:active,mix:fade*.05})}
 a.upshiftTimer=Math.max(0,(a.upshiftTimer||0)-dt);
 a.blipTimer=Math.max(0,(a.blipTimer||0)-dt);
 const prevGear=a.gear||0,gear=running?selectVirtualGear(speed,prevGear):selectVirtualGear(speed,0);
 if(running&&gear>prevGear){a.upshiftTimer=UPSHIFT_DURATION;a.blipTimer=0;}
 else if(running&&gear<prevGear&&speed>4){a.blipTimer=BLIP_DURATION;a.upshiftTimer=0;}
 a.gear=gear;
 const steadyRpm=gearSteadyRpm(speed,gear,gas);
 const cutEnv=a.upshiftTimer>0?Math.sin(Math.min(1,a.upshiftTimer/UPSHIFT_DURATION)*Math.PI*.5):0;
 const blipPhase=a.blipTimer>0?Math.min(1,a.blipTimer/BLIP_DURATION):0;
 const blipEnv=blipPhase>0?Math.sin(Math.pow(blipPhase,.65)*Math.PI*.72):0;
 const desiredRpm=Math.min(220,steadyRpm+blipEnv*26);
 if(blipEnv>0&&a.rpm<desiredRpm)a.rpm=Math.min(220,Math.max(a.rpm,steadyRpm+blipEnv*18)+(desiredRpm-a.rpm)*(1-Math.exp(-dt*85)));
 else{const clutchRate=a.upshiftTimer>0?52:gas?28:22;a.rpm+=(desiredRpm-a.rpm)*(1-Math.exp(-dt*clutchRate));}
 const rpm=Math.max(48,Math.min(220,a.rpm));a.steadyRpm=steadyRpm;
 const targetLoad=running?(gas?.72+.28*Math.min(1,rpm/195):blipEnv*.85):0;
 a.load+=(targetLoad-a.load)*(1-Math.exp(-dt*(targetLoad>a.load?24:14)));
 const overrun=running&&!gas&&speed>6&&blipEnv===0?Math.min(1,(speed-6)/16)*(braking?1:.78):0;
 const burble=overrun>0?overrun*Math.pow(Math.max(0,Math.sin(t*31)*Math.cos(t*47+1.1)+.35*Math.sin(t*73+.4)),1.4):0;
 a.overrun=overrun;a.burble=burble;
 const volume=running?(.012+Math.min(.042,speed*.00075)+a.load*.016+blipEnv*.014+burble*.0075)*(1-.42*cutEnv):0;
 const intakeFreq=overrun>0&&!gas?360+speed*11+a.load*250+burble*135:540+speed*24+a.load*620+blipEnv*720-cutEnv*360;
 a.engineGain.gain.setTargetAtTime(volume,t,.055);a.engineFilter.frequency.setTargetAtTime(Math.max(300,intakeFreq),t,.085);
 const oscRpm=rpm*(1-.075*cutEnv);
 a.engine1.frequency.setTargetAtTime(oscRpm,t,.035);a.engine2.frequency.setTargetAtTime(oscRpm*1.5,t,.05);a.sub.frequency.setTargetAtTime(rpm*.5,t,.06);
 setParamTarget(a.engine2.detune,7+a.load*8+blipEnv*6,t,.06);
 if(a.engine3){a.engine3.frequency.setTargetAtTime(oscRpm*2,t,.04);a.harmGain.gain.setTargetAtTime((.08+a.load*.34+blipEnv*.24)*(1-.5*cutEnv),t,.05);}
 if(a.gearWhine){a.gearWhine.frequency.setTargetAtTime(85+speed*14+rpm*1.8,t,.05);a.whineGain.gain.setTargetAtTime(running?Math.min(.085,speed*.0015)*(.45+.55*a.load)*(1-.6*cutEnv):0,t,.06);}
 const slip=Math.abs(wrapA((player.yaw||0)-(player.velocityYaw||0))),grounded=(player.jump||0)<.1;
 const windLoad=(speed/58)**2;
 a.windShearLevel=audible&&speed>10?windLoad*.045*(1+Math.min(1.2,slip*3.5)):0;
 if(audible)a.wind.gain.gain.setTargetAtTime(windLoad*.12,t,.15);
 else a.wind.gain.gain.setValueAtTime(0,t);
 if(a.windShearLevel)a.windShear.gain.gain.setTargetAtTime(a.windShearLevel,t,.09);
 else a.windShear.gain.gain.setValueAtTime(0,t);
 a.wind.filter.frequency.setTargetAtTime(700+speed*25,t,.12);
 a.windShear.filter.frequency.setTargetAtTime(850+speed*36,t,.09);
 const susp=typeof chassisSusp==='undefined'?null:chassisSusp,jump=player.jump||0;
 const compressed=susp?.heave<=-.022&&susp.heaveVel<-.075;
 if(jump>.01)a.airbornePeak=Math.max(a.airbornePeak||0,jump);
 const landing=jump<=.01&&(a.airbornePeak||0)>.06;
 const landingHeight=landing?a.airbornePeak:0;
 if(jump<=.01)a.airbornePeak=0;
 a.bumpStopCooldown=Math.max(0,a.bumpStopCooldown-Math.max(0,rawDt));
 if(audible&&a.ctx.state==='running'&&a.bumpStopCooldown===0&&(landing||(compressed&&!a.compressed))){
  bumpStopSound(Math.min(1,.35+Math.max(compressed?-susp.heaveVel:0,landingHeight)*2));
  a.bumpStopCount++;a.bumpStopCooldown=.15;
 }
 a.compressed=compressed;a.oldJump=jump;
 const latLoad=Math.max(0,(Math.abs(player.roadAy||0)-4.8)/5.7);
 const gripEdge=grounded&&speed>3.5?Math.min(1,Math.max(0,(slip-.022)/.062)*Math.min(1,speed/10)+(braking?.45:0)+latLoad*.55):0;
 const slipScrub=grounded&&speed>3.5?Math.min(1,(player.drifting?Math.min(1,slip*2.1):Math.max(0,slip-.084)*3.1)+(braking?.42*Math.min(1,speed/18):0)):0;
 const scrub=grounded?Math.min(1,gripEdge*.26+slipScrub*.86):0;
 a.gripEdge=gripEdge;a.slipScrub=slipScrub;
 const ready=a.driving?.update({running:running&&sound&&musicSettings.sfxVolume>0,rpm,gas:input.gas,scrub})??{};
 a.synthGain?.gain.setTargetAtTime(ready.engine?0:1,t,.13);
 a.subGain?.gain.setTargetAtTime((ready.engine?.096:.6)+(running&&!ready.engine?burble*.26+blipEnv*.14:0),t,.09);
 if(a.tireEdge){
  a.tireEdge.gain.gain.setTargetAtTime(running&&!ready.tire?gripEdge*(1-slipScrub*.45)*.036:0,t,.045);
  a.tireEdge.filter.frequency.setTargetAtTime(380+speed*7+gripEdge*140,t,.05);
 }
 a.tire.gain.gain.setTargetAtTime(running&&!ready.tire?(gripEdge*.014+slipScrub*.074):0,t,.045);
 a.tire.filter.frequency.setTargetAtTime(1180+speed*22+slipScrub*520+Math.sin(gt*40)*90,t,.05);
 setParamTarget(a.tire.filter.Q,2.2+slipScrub*2.4,t,.05);
 if(a.kerb){
  const lat=Math.abs(player.l||0),onKerb=audible&&lat>6.52&&(player.jump||0)<.08&&speed>3.5;
  if(onKerb){
   const depth=Math.min(1,(lat-6.52)/.35),spdFactor=Math.min(1,(speed-3.5)/14);
   const kerbFreq=Math.max(85,Math.min(150,72+speed*2.2)),pulse=.78+.22*Math.cos((player.s||0)*5.2);
   a.kerb.osc.frequency.setTargetAtTime(kerbFreq,t,.025);
   a.kerb.filter.frequency.setTargetAtTime(kerbFreq*2.1,t,.03);
   a.kerb.gain.gain.setTargetAtTime((.026+.052*depth*spdFactor)*pulse,t,.022);
  }else a.kerb.gain.gain.setTargetAtTime(0,t,.025);
 }
 if(a.rival){
  const rivals=audible?findNearestRivals(2):[];
  const nearest=rivals[0]||null;
  if(nearest){
   const [pvS,pvL]=entityVelocity(player),[rvS,rvL]=entityVelocity(nearest.entity);
   const dvS=rvS-pvS,dvL=rvL-pvL,rSpeed=Math.hypot(rvS,rvL);
   const vRel=(nearest.ds*dvS+nearest.dl*dvL)/Math.hypot(nearest.ds,nearest.dl,.8);
   const doppler=Math.max(.78,Math.min(1.28,SOUND_SPEED/Math.max(120,SOUND_SPEED+vRel)));
   const pyaw=player.yaw||0,cy=Math.cos(pyaw),sy=Math.sin(pyaw);
   const relForward=nearest.ds*cy+nearest.dl*sy,relRight=-nearest.ds*sy+nearest.dl*cy;
   const targetPan=Math.max(-.88,Math.min(.88,(relRight/Math.hypot(relRight,relForward*.35,1.15))*.96));
   const panAlpha=a.rival.active?1-Math.exp(-dt*18):1;
   a.rival.pan=Math.max(-.88,Math.min(.88,a.rival.pan+(targetPan-a.rival.pan)*panAlpha));
   a.rival.doppler=doppler;a.rival.distance=nearest.dist;a.rival.active=true;
   const invSq=12.25/(12.25+nearest.dist*nearest.dist),edge=Math.max(0,1-(nearest.dist/RIVAL_RANGE)*(nearest.dist/RIVAL_RANGE));
   const rivalVol=.062*invSq*edge*edge;
   const rivalGear=selectVirtualGear(rSpeed,a.rival.gear||0);a.rival.gear=rivalGear;
   const fRival=56+(gearSteadyRpm(rSpeed,rivalGear,true)-48)*1.06,fShifted=fRival*doppler;
   a.rival.osc1.frequency.setTargetAtTime(fShifted,t,.035);
   a.rival.osc2.frequency.setTargetAtTime(fShifted*1.5,t,.045);
   a.rival.filter.frequency.setTargetAtTime((1800+rSpeed*26)*doppler*(.45+.55*invSq),t,.06);
   a.rival.gain.gain.setTargetAtTime(rivalVol,t,.05);
   if(a.rival.panner)setParamTarget(a.rival.panner.pan,a.rival.pan,t,.05);
   setPanner3dPos(a.rival.panner3d,relRight,.15,-relForward,t);
  }else{
   a.rival.active=false;a.rival.distance=Infinity;a.rival.doppler=1;
   a.rival.gain.gain.setTargetAtTime(0,t,.06);
  }
  if(a.rival2){
   const second=rivals[1]||null;
   if(second){
    const [pvS,pvL]=entityVelocity(player),[rvS,rvL]=entityVelocity(second.entity);
    const dvS=rvS-pvS,dvL=rvL-pvL,rSpeed=Math.hypot(rvS,rvL);
    const vRel=(second.ds*dvS+second.dl*dvL)/Math.hypot(second.ds,second.dl,.8);
    const doppler=Math.max(.78,Math.min(1.28,SOUND_SPEED/Math.max(120,SOUND_SPEED+vRel)));
    const pyaw=player.yaw||0,cy=Math.cos(pyaw),sy=Math.sin(pyaw);
    const relForward=second.ds*cy+second.dl*sy,relRight=-second.ds*sy+second.dl*cy;
    const invSq=12.25/(12.25+second.dist*second.dist),edge=Math.max(0,1-(second.dist/RIVAL_RANGE)*(second.dist/RIVAL_RANGE));
    const rivalGear=selectVirtualGear(rSpeed,a.rival2.gear||0);a.rival2.gear=rivalGear;
    const fShifted=(56+(gearSteadyRpm(rSpeed,rivalGear,true)-48)*1.04)*doppler;
    a.rival2.doppler=doppler;a.rival2.distance=second.dist;a.rival2.active=true;
    a.rival2.osc1.frequency.setTargetAtTime(fShifted,t,.04);
    a.rival2.osc2.frequency.setTargetAtTime(fShifted*1.5,t,.05);
    a.rival2.filter.frequency.setTargetAtTime((1720+rSpeed*24)*doppler*(.45+.55*invSq),t,.06);
    a.rival2.gain.gain.setTargetAtTime(.052*invSq*edge*edge,t,.05);
    setPanner3dPos(a.rival2.panner3d,relRight,.15,-relForward,t);
   }else{
    a.rival2.active=false;a.rival2.distance=Infinity;a.rival2.doppler=1;
    a.rival2.gain.gain.setTargetAtTime(0,t,.06);
   }
  }
 }
 if(a.spatialCoast){
  const onCoastRoad=audible&&(typeof roadDriving==='undefined'||roadDriving)&&(typeof activeTrackId==='undefined'||activeTrackId==='coast-reborn');
  if(onCoastRoad){
   const pyaw=player.yaw||0,cy=Math.cos(pyaw),sy=Math.sin(pyaw),lat=player.l||0;
   const surfSwell=.64+.36*Math.sin(gt*.42+Math.cos(gt*.19)*1.4);
   const seaProximity=Math.max(.25,Math.min(1,(lat+7)/14));
   setPanner3dPos(a.spatialCoast.surfPan,14*cy+3*sy,-1.2,-14*sy+3*cy,t);
   a.spatialCoast.surfFlt.frequency.setTargetAtTime(140+surfSwell*115+speed*1.6,t,.12);
   a.spatialCoast.surfGain.gain.setTargetAtTime(.018*seaProximity*(.68+.32*surfSwell),t,.12);
   if(a.spatialCoast.cliffGain){
    const cliffProx=Math.max(0,1-Math.max(0,lat+6.8)/9.5);
    setPanner3dPos(a.spatialCoast.cliffPan,-8.5*cy-1.5*sy,1.6,8.5*sy-1.5*cy,t);
    a.spatialCoast.cliffGain.gain.setTargetAtTime((.045+.095*cliffProx)*(volume>0?1:0),t,.08);
   }
  }else{
   a.spatialCoast.surfGain.gain.setTargetAtTime(0,t,.06);
   if(a.spatialCoast.cliffGain)a.spatialCoast.cliffGain.gain.setTargetAtTime(0,t,.06);
  }
 }
 a.turbo.gain.gain.setTargetAtTime(running?(player.boostBlend||0)*.075:0,t,.10);a.turbo.filter.frequency.setTargetAtTime(1600+(player.boostBlend||0)*2400,t,.12);
 if(running&&player.boostActive&&!a.oldBoost)tone(340,.17);a.oldBoost=player.boostActive;a.oldSpeed=speed;
}
function jetSound(kind){
 if(!sound||!audio||audio.ctx.state!=='running')return;const {ctx,master,noise}=audio,t=ctx.currentTime,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),long=kind==='nitro'||kind==='combo',duration=long?.48:kind==='drift'?.12:.23;
 src.buffer=noise;filter.type=kind==='land'?'lowpass':'bandpass';filter.Q.value=.75;filter.frequency.setValueAtTime(kind==='land'?300:long?650:1500,t);filter.frequency.exponentialRampToValueAtTime(long?5500:700,t+duration);gain.gain.setValueAtTime(.001,t);gain.gain.linearRampToValueAtTime(long?.19:.10,t+.025);gain.gain.exponentialRampToValueAtTime(.001,t+duration);src.connect(filter);filter.connect(gain);gain.connect(master);src.start();src.stop(t+duration+.03);
 if(kind==='combo'||kind==='small')tone(kind==='combo'?1080:820,.08);
}

// One explicitly selected driving profile; it only consumes existing state.
// Each unavailable layer leaves its original procedural counterpart intact.
function createDrivingAudioProfile(ctx,master,engineFilter,urls,{fetchImpl=globalThis.fetch,timeoutMs=5000}={}){
 const layers={},states={engine:'idle',tire:'idle'},controllers=new Set();let pending=null,disposed=false;
 function load(){if(pending)return pending;pending=Promise.all(['engine','tire'].map(async key=>{
  states[key]='loading';const controller=new AbortController();controllers.add(controller);let timer;
  try{
   const buffer=await Promise.race([(async()=>{
    const url=urls[key];if(typeof url!=='string'||!url.startsWith('/assets/impact-audio/driving-'))throw Error('Missing driving asset');
    const response=await fetchImpl(url,{signal:controller.signal});if(!response.ok)throw Error('Driving HTTP');
    const bytes=await response.arrayBuffer();if(bytes.byteLength>350000)throw Error('Driving size');
    const b=await ctx.decodeAudioData(bytes);if(b.numberOfChannels!==1||!(b.duration>.1&&b.duration<3.1))throw Error('Driving format');return b;
   })(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Driving timeout'))},timeoutMs)})]);
   if(disposed)return;const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;source.loop=true;gain.gain.value=0;
   source.connect(gain);
   if(key==='engine')gain.connect(engineFilter);else{const filter=ctx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=3500;gain.connect(filter);filter.connect(master);layers.tireFilter=filter;}
   source.start();layers[key]={source,gain};states[key]='ready';
  }catch{if(!disposed)states[key]='fallback'}finally{clearTimeout(timer);controllers.delete(controller)}
 }));return pending;}
 function update({running,rpm,gas,scrub}){
  const t=ctx.currentTime;
  if(layers.engine){layers.engine.source.playbackRate.setTargetAtTime(Math.max(.65,Math.min(2,rpm/120))*(gas?1:.85),t,.09);layers.engine.gain.gain.setTargetAtTime(running?1:0,t,.13);}
  if(layers.tire)layers.tire.gain.gain.setTargetAtTime(running?scrub*.075:0,t,.045);
  return {engine:!!layers.engine,tire:!!layers.tire};
 }
 function dispose(){disposed=true;for(const c of controllers)c.abort();for(const key of ['engine','tire']){const l=layers[key];if(l){l.source.stop();l.source.disconnect();l.gain.disconnect();delete layers[key];}}layers.tireFilter?.disconnect();}
 return {load,update,dispose,status:()=>({states:{...states},disposed})};
}

// A single looping coastal ambience bed. It is created only for the /road
// bundle and only when the build selected a valid clip; failures keep the
// layer silent instead of affecting driving. One source per AudioContext.
function coastFade(x){x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
function createCoastAmbience(ctx,master,config,{fetchImpl=globalThis.fetch,timeoutMs=8000}={}){
 const state={status:'idle',last:''};let source=null,gain=null,pending=null,disposed=false,attempted=false;
 function load(){if(config?.profile!=='coast-v1'||typeof config.url!=='string'||!config.url.startsWith('/assets/impact-audio/coast-ambience-')){state.status='off';return Promise.resolve()}
  if(disposed||source||attempted)return pending||Promise.resolve();
  attempted=true;state.status='loading';const controller=new AbortController();let timer;
  pending=Promise.race([(async()=>{
   const response=await fetchImpl(config.url,{signal:controller.signal});if(!response.ok)throw Error('Coast HTTP');
   const bytes=await response.arrayBuffer();if(bytes.byteLength>4000000)throw Error('Coast size');
   const buffer=await ctx.decodeAudioData(bytes);if(buffer.numberOfChannels!==2||!(buffer.duration>6&&buffer.duration<11))throw Error('Coast format');
   if(disposed)return;source=ctx.createBufferSource();gain=ctx.createGain();source.buffer=buffer;source.loop=true;gain.gain.value=0;source.connect(gain);gain.connect(master);source.start();state.status='ready';
  })(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Coast timeout'))},timeoutMs)})]).catch(e=>{if(!disposed)state.status='fallback';state.last=e.message}).finally(()=>{clearTimeout(timer);pending=null});
  return pending}
 function update({running,mix}){
  if(!gain||disposed)return;const level=running?Math.max(0,Math.min(.2,Number(mix)||0)):0;
  gain.gain.setTargetAtTime(level,ctx.currentTime,.18);
 }
 function dispose(){disposed=true;try{source?.stop()}catch(e){}source?.disconnect();gain?.disconnect();source=null;gain=null;state.status='disposed'}
 return {load,update,dispose,status:()=>({...state})};
}
