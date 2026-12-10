const defaultSettings={quality:'auto',sensitivity:1,fov:62,autoGas:false,line:true,ghost:true};
let settings={...defaultSettings},profile={name:'车手'+Math.floor(100+captureRuntime.random()*900),paint:'#83cde4',car:'Mint Comet'},eventType='race';
const settingsKey=roadDriving?'star-rush-settings-'+drivingRevision:'star-rush-settings-reborn';
let settingsReadFailed=false,settingsSaveFailed=false;
try{
 const rawSettings=localStorage.getItem(settingsKey);
 if(rawSettings!==null){
  const parsed=JSON.parse(rawSettings);
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('invalid settings');
  Object.assign(settings,parsed);
 }
}catch(e){settingsReadFailed=true;}
const garagePaints=[['Mint Comet','#83cde4','薄荷彗星'],['Sakura Bloom','#efabc8','樱花绽放'],['Violet Hour','#b1a0df','暮色紫'],['Solar Flare','#edc784','日光金']];
const profileKey='star-rush-profile',nicknameKey='star-rush-name';
let garageNicknameOptions=null;
function readProfile(){
 let rawName=null,nameReadFailed=false;
 try{rawName=localStorage.getItem(nicknameKey)}catch(e){nameReadFailed=true}
 const name=typeof rawName==='string'?rawName.trim().slice(0,16):'';
 if(name)profile.name=name;
 try{
  const raw=localStorage.getItem(profileKey);
  if(raw===null){
   if(nameReadFailed)return 'unreadable';
   return rawName===null?'empty':name?'loaded':'incomplete';
  }
  const stored=JSON.parse(raw);
  if(!stored||typeof stored!=='object'||Array.isArray(stored))return 'unreadable';
  const garageName=typeof stored.name==='string'?stored.name.trim().slice(0,16):'';
  const matchedPaint=garagePaints.find(([c,p])=>c===stored.car&&p===stored.paint)||garagePaints.find(([c,p])=>c===stored.car||p===stored.paint);
  if(matchedPaint){profile.car=matchedPaint[0];profile.paint=matchedPaint[1];}
  // Standalone names also come from legitimate leaderboard and room actions.
  if(name&&garageName&&garageName!==name)garageNicknameOptions={current:name,garage:garageName};
  profile.name=name||garageName||profile.name;
  if(nameReadFailed)return 'unreadable';
  return name&&rawName===name&&stored.name===name?'loaded':'incomplete';
 }catch(e){return 'unreadable';}
}
const profileLoad=readProfile();
let confirmProfileName=profileLoad==='incomplete'||profileLoad==='unreadable';
function renderSettingsStatus(){
 const isSoftware=typeof software!=='undefined'&&software,suffix=roadDriving?' 公路驾驶：无喷射连招。':'';
 if(settingsSaveFailed){
  $('settingsStatus').textContent=(isSoftware?'当前浏览器使用兼容显示模式':'Three.js 3D 渲染')+' · 本次设置已生效，但未能保存在此设备，请检查存储后重试。'+suffix;
  return;
 }
 if(settingsReadFailed){
  $('settingsStatus').textContent=(isSoftware?'当前浏览器使用兼容显示模式':'Three.js 3D 渲染')+' · 未能读取已保存设置，当前使用本次设置。'+suffix;
  return;
 }
 $('settingsStatus').textContent=(isSoftware?'当前浏览器使用兼容显示模式，比赛逻辑和操作保持一致。':'Three.js 3D 渲染 · 设置会自动保存在此设备。')+suffix;
}
function saveSettings(){
 try{localStorage.setItem(settingsKey,JSON.stringify(settings));settingsSaveFailed=false;settingsReadFailed=false;}
 catch(e){settingsSaveFailed=true;}
 renderSettingsStatus();
}
function nicknameChoice(id){
 const button=document.createElement('button');
 button.type='button';button.id=id;button.className='secondary';button.hidden=true;
 button.onclick=()=>{
  const name=garageNicknameOptions?.[id==='useCurrentNickname'?'current':'garage'];
  if(!name)return;
  const input=$('profileName');input.value=name;input.focus();
  $('profileStatus').textContent='已填入昵称，点击保存确认。';
 };
 return button;
}
const currentNicknameChoice=nicknameChoice('useCurrentNickname'),garageNicknameChoice=nicknameChoice('useGarageNickname');
$('profileStatus').after(currentNicknameChoice,garageNicknameChoice);
function renderProfile(note,updateNames=true){
 $('carName').textContent=profile.car;
 if(updateNames)for(const id of ['roomName','racerName','profileName'])$(id).value=profile.name;
 $('profileStatus').textContent=note;car.tint=profile.paint;
 currentNicknameChoice.hidden=garageNicknameChoice.hidden=!garageNicknameOptions;
 currentNicknameChoice.textContent=garageNicknameOptions?'填回本机昵称：'+garageNicknameOptions.current:'';
 garageNicknameChoice.textContent=garageNicknameOptions?'填入车库昵称：'+garageNicknameOptions.garage:'';
}
function saveProfile(){
 profile.name=$('profileName').value.trim().slice(0,16)||profile.name;
 let saved=false;
 try{
  localStorage.setItem(profileKey,JSON.stringify(profile));
  // Once replaced, the prior garage nickname is no longer a stored alternative.
  garageNicknameOptions=null;
  localStorage.setItem(nicknameKey,profile.name);saved=true;
 }catch(e){}
 if(saved)confirmProfileName=false;
 renderProfile(saved?'已保存 · '+profile.name:'本次已应用 · 未完整保存，请重试');
}
function syncSettingsUI(){for(const [id,key] of [['autoGasSetting','autoGas'],['lineSetting','line'],['ghostSetting','ghost']])$(id).checked=!!settings[key];$('qualitySetting').value=settings.quality;$('steeringSetting').value=settings.sensitivity*100;$('fovSetting').value=settings.fov;renderSettingsStatus()}
$('settingsBtn').onclick=()=>{syncSettingsUI();openPanel('settingsPanel')};$('closeSettings').onclick=()=>closePanel('settingsPanel');
for(const [id,key] of [['autoGasSetting','autoGas'],['lineSetting','line'],['ghostSetting','ghost']])$(id).onchange=e=>{settings[key]=e.target.checked;saveSettings()};$('qualitySetting').onchange=e=>{settings.quality=e.target.value;saveSettings()};$('steeringSetting').oninput=e=>{settings.sensitivity=Number(e.target.value)/100;saveSettings()};$('fovSetting').oninput=e=>{settings.fov=Number(e.target.value);saveSettings()};$('resetSettings').onclick=()=>{settings={...defaultSettings};saveSettings();syncSettingsUI()};
for(const [name,paint,chinese] of garagePaints){const b=document.createElement('button');b.type='button';b.style.setProperty('--paint',paint);b.setAttribute('aria-label',chinese+'涂装');const icon=document.createElement('i'),title=document.createElement('b'),sub=document.createElement('small');title.textContent=name;sub.textContent=chinese;b.append(icon,title,sub);b.onclick=()=>{profile.paint=paint;profile.car=name;for(const el of $('garageGrid').children)el.classList.toggle('selected',el===b);if(confirmProfileName)renderProfile('涂装仅在本次生效。请确认昵称后保存。',false);else saveProfile()};if(profile.paint===paint)b.classList.add('selected');$('garageGrid').appendChild(b)}
$('garageBtn').onclick=()=>openPanel('garagePanel');$('closeGarage').onclick=()=>closePanel('garagePanel');$('saveProfile').onclick=saveProfile;
if(profileLoad==='empty'){$('profileName').value=profile.name;saveProfile();}
else if(profileLoad==='incomplete')renderProfile(garageNicknameOptions
 ?'本机昵称与车库记录不同。请确认昵称后保存。'
 :'本机昵称记录不完整或不一致。请确认昵称后保存。');
else if(profileLoad==='unreadable')renderProfile('未能完整读取本机车库。请确认昵称后保存。');
else renderProfile('已载入 · '+profile.name);
$('eventType').onchange=e=>{eventType=e.target.value;if(eventType==='practice')chooseTrack('academy-reborn')};
function goHome(){if(net.room){showRoom();return}demoDriving=false;if(typeof runOrigin!=='undefined')runOrigin='player';state='ready';reset(false);raceBots=[];ghostNode=null;clearKeys();$('welcome').hidden=false;$('paused').hidden=true;$('finished').hidden=true;$('coach').hidden=true;game.classList.add('menu-open');$('countdown').hidden=true}
$('pauseHome').onclick=goHome;$('newRouteBtn').onclick=goHome;
$('demoBtn').onclick=()=>{start(false);demoDriving=true;if(typeof runOrigin!=='undefined')runOrigin='attract-demo';announce('DEMO DRIVE','自动试驾 · 按任意方向键接管',2)};
window.addEventListener('keydown',e=>{if(e.target?.closest?.('input,select,textarea'))return;if(['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)&&demoDriving){if(typeof runOrigin!=='undefined')runOrigin='attract-demo';demoDriving=false;assistedSteer=null;announce('YOUR TURN','已接管赛车',1)}});
function drawCourseCards(){for(const b of document.querySelectorAll('[data-track]')){const t=TRACKS[b.dataset.track],svg=b.querySelector('svg');if(!t||!svg)continue;const xs=t.points.map(p=>p[0]),zs=t.points.map(p=>p[2]),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs),sc=Math.min(140/(maxX-minX),54/(maxZ-minZ));const points=t.points.map(p=>[80+(p[0]-(minX+maxX)/2)*sc,35+(p[2]-(minZ+maxZ)/2)*sc]);const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',points.map((p,i)=>(i?'L':'M')+p.join(',')).join(' ')+'Z');path.setAttribute('fill','none');path.setAttribute('stroke',t.biome?'#eabfd8':'#a9d8ec');path.setAttribute('stroke-width','3');path.setAttribute('stroke-linejoin','round');svg.replaceChildren(path);const start=document.createElementNS('http://www.w3.org/2000/svg','circle');start.setAttribute('cx',points[0][0]);start.setAttribute('cy',points[0][1]);start.setAttribute('r','3');start.setAttribute('fill','#ffe2ac');svg.appendChild(start)}}
$('compatNotice').hidden=!software;drawCourseCards();syncSettingsUI();updateLocalPosition();

for(const id of ['racerName','roomName'])$(id).addEventListener('change',()=>{$('profileName').value=$(id).value;saveProfile()});

const drivingLink=document.createElement('a');drivingLink.id='drivingProfileLink';drivingLink.className='text-btn';drivingLink.href=roadDriving?'/legacy':'/road';drivingLink.textContent=roadDriving?'切换旧版街机驾驶 ↗':'返回公路驾驶 ↗';document.querySelector('#welcome .launch').after(drivingLink);
if(!roadDriving){document.querySelector('#welcome .eyebrow').textContent='旧版街机驾驶 / LEGACY';}
if(roadDriving){
 game.classList.add('road-driving');
 document.querySelector('.right-hud').appendChild($('coach'));
 for(const id of ['roomBtn','welcomeRoom','endlessMode','boardCircuit','boardEndless','submitRun']){$(id).hidden=true;$(id).disabled=true;}
 document.querySelector('#welcome .eyebrow').textContent='公路竞速 / ROAD V2';
 $('rankBtn').textContent='本机';
 for(const id of ['score','coins'])$(id).closest('.stat').hidden=true;
 for(const id of ['resultScore','resultBest'])$(id).parentElement.hidden=true;
 const ready=document.querySelector('.ready-controls');for(const node of [...ready.childNodes])if(node!==$('welcomeHelp'))node.remove();ready.prepend(document.createTextNode('W / ↑ 油门 · S / ↓ 制动 · A D 转向　'));$('welcomeHelp').textContent='驾驶课堂：制动 → 转向 → 恢复 ↗';
 document.querySelector('#settingsPanel .board-note').textContent='W / ↑ 油门，S / ↓ 制动，A D 转向，退格回正。支持标准手柄；F2 打开性能与驾驶数据。';
 document.querySelector('.nitro').hidden=true;
 for(const el of document.querySelectorAll('[data-key=small],[data-key=boost],[data-key=drift]'))el.hidden=true;
 document.querySelector('.guide').textContent='W / ↑ 油门 · S / ↓ 制动 · A D 转向 · 退格回正';
 document.querySelector('#welcome .intro').textContent='入弯前制动，稳定转向，出弯再加油。本机跑圈、计时与练习；旧版街机驾驶可从下方切换。';
 document.querySelector('#helpPanel h2').textContent='先把一段弯道开顺。';
 document.querySelector('#helpPanel .lesson-grid').innerHTML='<article><b>油门与制动</b><p>W / ↑ 加速，S / ↓ 制动。接近停下后继续按 S 可倒车。先在直线上减速，再平顺转向。</p></article><article><b>侧滑与恢复</b><p>A D 或左右方向键控制前轮。抓地有限，过快入弯会转向不足；轮胎侧滑时松油并适量修正，避免连续大幅反打。</p></article><article><b>碰撞与跑圈</b><p>护栏划定真实赛道边界；随机锥桶与路障只在护栏外装饰，赛道内不收集金币。退格回正增加两秒。公路驾驶无氮气、小喷、跳台与加速带；对手使用相同车体／抓地与道路积分，具备空间感知与超车并线避让，单机比赛采用有界二维赛道平面车身接触与动量缓冲（非三维刚体网格碰撞）。</p></article>';
 document.querySelector('#helpPanel .board-note').textContent='参考地平线的驾驶反馈目标；原创轻量模型，并非其物理实现。';
}
const roadTelemetryEl=$('roadTelemetry'),steerTickEl=$('steerTick'),gripBadgeEl=$('gripBadge'),thrBarEl=$('thrBar'),brkBarEl=$('brkBar'),sectorBreakdownEl=$('sectorBreakdown');
let telemetryThr=0,telemetryBrk=0,telemetrySteer=0,telemetryGrip=0,spatialGhostCursor=0,preRaceGhostSnapshot=null;
const gearBadgeEl=$('gearBadge'),rpmStripEl=$('rpmStrip'),rpmLeds=rpmStripEl?[...rpmStripEl.querySelectorAll('i')]:[];
let telemetryGear=0,telemetryRpmRatio=0;
const ggCanvas=$('ggDiagram'),ggValue=$('ggValue'),ggPeakLive=$('ggPeakLive');
const ggTrail=Array.from({length:28},()=>({lat:0,long:0}));
let ggHead=0,ggLength=0,latG=0,longG=0,peakG=0,peakLatG=0,peakBrakeG=0;
let lapTraceSamples=[],traceSampleClock=0,lastMinimapRadar={sectorGates:0,ghostVisible:false,ghostPoint:null};
function syncRoadTelemetryVisibility(){
 if(!roadTelemetryEl)return;
 roadTelemetryEl.hidden=!(roadDriving&&!captureRuntime.active);
}
function resetTelemetryState(){
 telemetryGear=0;telemetryRpmRatio=0;
 telemetryThr=0;telemetryBrk=0;telemetrySteer=0;telemetryGrip=0;
 ggHead=ggLength=latG=longG=peakG=peakLatG=peakBrakeG=0;
 syncRoadTelemetryVisibility();
 if(roadTelemetryEl&&!roadTelemetryEl.hidden){
  renderGearAndRpm('N');
  thrBarEl.style.width='0.0%';
  brkBarEl.style.width='0.0%';
  steerTickEl.style.left='50.0%';
  steerTickEl.dataset.dir='center';
  gripBadgeEl.textContent='GRIP';
  gripBadgeEl.dataset.grip='grip';
  gripBadgeEl.dataset.usage='0%';
  drawGGDiagram('grip');
 }
}
function resolveActiveGamepad(){
 if(captureRuntime.active)return null;
 const rawPads=navigator.getGamepads?.();
 const pads=rawPads?Array.from(rawPads):[];
 const current=typeof gamepadConnected!=='undefined'&&gamepadConnected&&typeof gamepadOwner!=='undefined'&&gamepadOwner?pads[gamepadOwner.index]:null;
 const same=Boolean(current?.connected&&current.id===gamepadOwner.id);
 return same?current:pads[0]?.connected?pads[0]:pads.find(p=>p?.connected&&p.mapping==='standard')||null;
}
function readPedalTargets(){
 const pad=resolveActiveGamepad(),buttons=pad?.buttons||[];
 const readTrig=b=>{const v=Number(b?.value??(b?.pressed?1:0))||0;return v>.13?clamp(v,0,1):0;};
 const heldSet=typeof gamepadHeldOnHandoff!=='undefined'&&gamepadHeldOnHandoff instanceof Set?gamepadHeldOnHandoff:null;
 const padGas=heldSet?.has('gas')?0:readTrig(buttons[7]),padBrk=heldSet?.has('brake')?0:readTrig(buttons[6]);
 const keyGas=heldCodes.has('KeyW')||heldCodes.has('ArrowUp')||[...touchPointers.values()].includes('gas');
 const keyBrk=heldCodes.has('KeyS')||heldCodes.has('ArrowDown')||[...touchPointers.values()].includes('brake');
 const activeGas=input.gas||(state==='running'&&(settings.autoGas||demoDriving)&&!input.brake);
 const rawThr=clamp(padGas>0&&!keyGas?padGas:keyGas||activeGas?1:0,0,1);
 const rawBrk=clamp(padBrk>0&&!keyBrk?padBrk:keyBrk||input.brake?1:0,0,1);
 return {rawThr,rawBrk};
}
function computeRoadGripUsage(rawThr,rawBrk){
 const yaw=Number(player.yaw)||0,cy=Math.cos(yaw),sy=Math.sin(yaw);
 const rawVS=Number(player.vS)||0,rawVL=Number(player.vL)||0,bodyMag=Math.hypot(rawVS,rawVL);
 const speed=Math.max(0,Number(player.speed)||bodyMag);
 const velYaw=Number.isFinite(player.velocityYaw)?player.velocityYaw:yaw;
 const vx=bodyMag>.05?rawVS:speed*Math.cos(velYaw),vy=bodyMag>.05?rawVL:speed*Math.sin(velYaw);
 const u=vx*cy+vy*sy,v=-vx*sy+vy*cy;
 const slip=speed>.4?(u>=.4?Math.abs(Math.atan2(v,u)):Math.atan2(Math.abs(v),Math.max(3,Math.abs(u)))):0;
 const cfg=powerTiresCandidate?RoadVehicleModel.powerConfig:RoadVehicleModel.config;
 const gripAcc=RoadVehicleModel.config.gripAcceleration;
 const latAcc=speed>.4?Math.abs(powerTiresCandidate&&Number.isFinite(player.roadAy)?player.roadAy:speed*(Number(player.turnRate)||Number(player.spin)||0)):0;
 const latUsage=Math.max(slip/.08,latAcc/gripAcc);
 const reversing=rawBrk>.13&&rawThr<=.13&&(u<-.05||speed<1);
 const driveAcc=rawBrk>.13?0:rawThr*Math.min(cfg.driveAcceleration,Math.max(0,(cfg.cruise-Math.max(0,u))*1.5));
 const brakeAcc=reversing?Math.min(2,Math.max(0,(u+3)*2)):speed>.4?rawBrk*RoadVehicleModel.config.brakeAcceleration:0;
 const longAcc=powerTiresCandidate&&Number.isFinite(player.roadAx)?Math.max(Math.abs(player.roadAx),driveAcc,brakeAcc):Math.max(driveAcc,brakeAcc);
 return Math.hypot(latUsage,longAcc/gripAcc);
}
function sampleGGForces(alpha){
 const susp=typeof chassisSusp==='undefined'?null:chassisSusp;
 const ay=susp?.ay||player.roadAy||(player.speed||0)*(player.turnRate||player.spin||0);
 const ax=susp?.ax||player.roadAx||0;
 const rawLat=Number.isFinite(ay)?ay/9.80665:0,rawLong=Number.isFinite(ax)?ax/9.80665:0;
 const lateral=clamp(rawLat,-2.2,2.2),longitudinal=clamp(rawLong,-2.2,2.2);
 latG=mix(latG,lateral,alpha);longG=mix(longG,longitudinal,alpha);
 peakLatG=Math.max(peakLatG,Math.abs(rawLat));
 peakBrakeG=Math.max(peakBrakeG,-rawLong);
 peakG=Math.max(peakG,Math.hypot(rawLat,rawLong));
 ggTrail[ggHead].lat=latG;ggTrail[ggHead].long=longG;
 ggHead=(ggHead+1)%ggTrail.length;ggLength=Math.min(ggLength+1,ggTrail.length);
}
function drawGGDiagram(gripState){
 ggValue.textContent=Math.hypot(latG,longG).toFixed(2)+' G';
 ggPeakLive.textContent='MAX '+peakG.toFixed(2);
 if(typeof window!=='undefined'&&window.innerHeight>0&&window.innerHeight<=500)return;
 const ctx=ggCanvas.getContext('2d');
 if(!ctx)return;
 const center=ggCanvas.width/2,scale=(center-4)/2.2;
 const x=center+latG*scale,y=center-longG*scale;
 ctx.clearRect(0,0,ggCanvas.width,ggCanvas.height);ctx.save();
 ctx.strokeStyle='#8594ad';ctx.lineWidth=.75;
 for(const g of [.5,1,1.5]){
  ctx.beginPath();ctx.arc(center,center,g*scale,0,Math.PI*2);ctx.stroke();
 }
 ctx.beginPath();ctx.moveTo(3,center);ctx.lineTo(2*center-3,center);
 ctx.moveTo(center,3);ctx.lineTo(center,2*center-3);ctx.stroke();
 const color=gripState==='slip'?'#ff6b86':gripState==='edge'?'#ffd479':'#7ce5c8';
 ctx.fillStyle=color;ctx.strokeStyle=color;
 for(let i=0;i<ggLength;i++){
  const p=ggTrail[(ggHead-ggLength+i+ggTrail.length)%ggTrail.length];
  ctx.globalAlpha=.65*(i+1)/ggLength;
  ctx.fillRect(center+p.lat*scale-1,center-p.long*scale-1,2,2);
 }
 ctx.globalAlpha=1;ctx.lineWidth=1.5;
 ctx.beginPath();ctx.moveTo(center,center);ctx.lineTo(x,y);ctx.stroke();
 ctx.shadowColor=color;ctx.shadowBlur=4;
 ctx.beginPath();ctx.arc(x,y,2.5,0,Math.PI*2);ctx.fill();ctx.restore();
}
function renderGearAndRpm(gearLabel){
 if(!gearBadgeEl||!rpmStripEl)return;
 const litCount=Math.round(telemetryRpmRatio*8);
 const redline=String(telemetryRpmRatio>=.88&&gearLabel!=='N');
 if(gearBadgeEl.textContent!==gearLabel)gearBadgeEl.textContent=gearLabel;
 gearBadgeEl.dataset.gear=gearLabel;
 gearBadgeEl.dataset.redline=redline;
 rpmStripEl.dataset.lit=String(litCount);
 rpmStripEl.dataset.redline=redline;
 rpmStripEl.setAttribute('aria-valuenow',String(Math.round(telemetryRpmRatio*100)));
 rpmLeds.forEach((led,i)=>led.classList.toggle('on',i<litCount));
}
function readSignedForwardSpeed(){
 if(Number.isFinite(player.roadU))return player.roadU;
 const vS=Number(player.vS)||0,vL=Number(player.vL)||0;
 if(vS!==0||vL!==0){
  const yaw=Number(player.yaw)||0;
  return vS*Math.cos(yaw)+vL*Math.sin(yaw);
 }
 return Number(player.speed)||0;
}
function syncGearAndRpm(){
 const u=readSignedForwardSpeed();
 const speed=Math.abs(u);
 let gearLabel,rpm;
 if(u<-.25){
  gearLabel='R';telemetryGear=0;
  rpm=typeof gearSteadyRpm==='function'?gearSteadyRpm(speed,0,!!input.brake):50+speed*15.2;
 }else if(speed<.25&&(state!=='running'||!input.gas)){
  gearLabel='N';telemetryGear=0;rpm=50;
 }else{
  telemetryGear=typeof selectVirtualGear==='function'?selectVirtualGear(speed,telemetryGear):Math.min(5,Math.floor(speed/7));
  gearLabel=String(telemetryGear+1);
  rpm=typeof gearSteadyRpm==='function'?gearSteadyRpm(speed,telemetryGear,!!input.gas):50+speed*6;
 }
 telemetryRpmRatio=gearLabel==='N'?0:clamp((rpm-50)/(212-50),0,1);
 renderGearAndRpm(gearLabel);
}
function syncRoadTelemetry(dt){
 syncRoadTelemetryVisibility();
 if(!roadTelemetryEl||roadTelemetryEl.hidden)return;
 syncGearAndRpm();
 const stepDt=clamp(Number(dt)||.06,.001,.5);
 const pedalAlpha=1-Math.exp(-stepDt*24),gripAlpha=1-Math.exp(-stepDt*15);
 const {rawThr,rawBrk}=readPedalTargets();
 const rawSteer=clamp(Number(player.steering)||0,-1,1);
 const rawGrip=computeRoadGripUsage(rawThr,rawBrk);
 telemetryThr=mix(telemetryThr,rawThr,pedalAlpha);if(telemetryThr<.004)telemetryThr=0;else if(telemetryThr>.996)telemetryThr=1;
 telemetryBrk=mix(telemetryBrk,rawBrk,pedalAlpha);if(telemetryBrk<.004)telemetryBrk=0;else if(telemetryBrk>.996)telemetryBrk=1;
 telemetrySteer=mix(telemetrySteer,rawSteer,pedalAlpha);if(Math.abs(telemetrySteer)<.003)telemetrySteer=0;
 telemetryGrip=mix(telemetryGrip,rawGrip,gripAlpha);if(telemetryGrip<.004)telemetryGrip=0;
 thrBarEl.style.width=(telemetryThr*100).toFixed(1)+'%';
 brkBarEl.style.width=(telemetryBrk*100).toFixed(1)+'%';
 steerTickEl.style.left=(50+telemetrySteer*44).toFixed(1)+'%';
 steerTickEl.dataset.dir=Math.abs(telemetrySteer)<.04?'center':telemetrySteer>0?'right':'left';
 const gripState=telemetryGrip>=.98?'slip':telemetryGrip>=.8?'edge':'grip';
 if(state==='running')sampleGGForces(gripAlpha);
 drawGGDiagram(gripState);
 const gripLabel=gripState==='slip'?'SLIP':gripState==='edge'?'EDGE':'GRIP';
 if(gripBadgeEl.textContent!==gripLabel)gripBadgeEl.textContent=gripLabel;
 if(gripBadgeEl.dataset.grip!==gripState)gripBadgeEl.dataset.grip=gripState;
 gripBadgeEl.dataset.usage=Math.round(clamp(telemetryGrip,0,1.5)*100)+'%';
}
const ghostHullCache=new WeakMap();
function getMonotonicGhostPoints(rawPoints,finishTime=NaN,finishDist=NaN){
 if(!Array.isArray(rawPoints)||!rawPoints.length)return [];
 const fT=Number.isFinite(finishTime)?finishTime:-1,fD=Number.isFinite(finishDist)?finishDist:-1;
 const cached=ghostHullCache.get(rawPoints);
 if(cached&&cached.len===rawPoints.length&&cached.fT===fT&&cached.fD===fD)return cached.hull;
 const n=rawPoints.length,ts=new Float64Array(n),ss=new Float64Array(n),prefMax=new Float64Array(n),suffMin=new Float64Array(n);
 let curMax=-Infinity,curT=0;
 for(let i=0;i<n;i++){
  curT=Math.max(curT,Math.max(0,Number(rawPoints[i]?.[0])||0));
  ts[i]=curT;
  ss[i]=Math.max(0,Number(rawPoints[i]?.[1])||0);
  if(ss[i]>curMax)curMax=ss[i];
  prefMax[i]=curMax;
 }
 let curMin=Infinity;
 for(let i=n-1;i>=0;i--){
  if(ss[i]<curMin)curMin=ss[i];
  suffMin[i]=curMin;
 }
 let lastOriginT=0;
 for(let i=0;i<n;i++)if(ss[i]<=1e-4)lastOriginT=ts[i];
 const cands=[[lastOriginT,0]];
 for(let i=0;i<n;i++){
  if(prefMax[i]-suffMin[i]>1e-6)continue;
  const lastC=cands[cands.length-1];
  if(ss[i]>lastC[1]+1e-4&&ts[i]>=lastC[0])cands.push([ts[i],ss[i]]);
 }
 if(curMax>cands[cands.length-1][1]+1e-3&&ts[n-1]>=cands[cands.length-1][0])cands.push([ts[n-1],curMax]);
 if(fD>cands[cands.length-1][1]+1e-3&&fT>=cands[cands.length-1][0])cands.push([fT,fD]);
 let hull;
 if(cands.length<=2){
  hull=cands;
 }else{
  const first=cands[0],last=cands[cands.length-1],spanS=Math.max(1e-4,last[1]-first[1]);
  const maxSlope=Math.max(.28,1.25*(last[0]-first[0])/spanS);
  const phiEnd=last[0]-maxSlope*last[1];
  hull=[first];
  let lastPhi=first[0]-maxSlope*first[1];
  for(let i=1;i<cands.length-1;i++){
   const pt=cands[i],phi=pt[0]-maxSlope*pt[1];
   if(phi<phiEnd-1e-9||phi>lastPhi+1e-9)continue;
   if(pt[1]<=hull[hull.length-1][1]+1e-4)continue;
   hull.push(pt);
   lastPhi=phi;
  }
  hull.push(last);
 }
 ghostHullCache.set(rawPoints,{len:n,fT,fD,hull});
 return hull;
}
function sampleGhostTimeAtS(rawPoints,targetS){
 if(!Array.isArray(rawPoints)||!rawPoints.length)return null;
 const useRunEnd=rawPoints===ghostRun?.points&&Number.isFinite(ghostRun?.time);
 const points=getMonotonicGhostPoints(rawPoints,useRunEnd?ghostRun.time:NaN,useRunEnd?raceDistance():NaN);
 const n=points.length;if(!n)return null;
 if(targetS<=points[0][1])return points[0][0];
 const last=points[n-1];
 if(targetS>=last[1]){
  if(n>=2){
   const first=points[0],spanS=Math.max(1e-4,last[1]-first[1]);
   const maxSlope=Math.max(.28,1.25*(last[0]-first[0])/spanS);
   const prev=points[n-2],ds=last[1]-prev[1],dt=last[0]-prev[0];
   const slope=ds>1e-3&&dt>0?Math.min(maxSlope,dt/ds):0;
   return last[0]+(targetS-last[1])*slope;
  }
  return last[0];
 }
 const idx=clamp(spatialGhostCursor,0,n-2);
 if(points[idx][1]<=targetS&&targetS<=points[idx+1][1]){
  const a=points[idx],b=points[idx+1],ds=b[1]-a[1];
  return ds>1e-6?mix(a[0],b[0],clamp((targetS-a[1])/ds,0,1)):a[0];
 }
 if(idx+2<n&&points[idx+1][1]<=targetS&&targetS<=points[idx+2][1]){
  spatialGhostCursor=idx+1;
  const a=points[idx+1],b=points[idx+2],ds=b[1]-a[1];
  return ds>1e-6?mix(a[0],b[0],clamp((targetS-a[1])/ds,0,1)):a[0];
 }
 let lo=0,hi=n-1;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(points[mid][1]<=targetS)lo=mid;else hi=mid;}
 spatialGhostCursor=lo;
 const a=points[lo],b=points[hi],ds=b[1]-a[1];
 return ds>1e-6?mix(a[0],b[0],clamp((targetS-a[1])/ds,0,1)):a[0];
}
function syncSpatialGhostDelta(){
 if(state!=='running'||raceMode!=='circuit'||!(ghostRun?.points?.length>2))return;
 const ghostTime=sampleGhostTimeAtS(ghostRun.points,Math.max(0,Number(player.s)||0));
 if(!Number.isFinite(ghostTime))return;
 const delta=raceClock()-ghostTime,splitEl=$('splitDelta');
 if(!splitEl)return;
 splitEl.textContent=(delta>0?'+':'−')+Math.abs(delta).toFixed(2)+' s';
 splitEl.style.color=delta>0?'#f1b8c6':'#b9edcf';
}
function clearSectorBreakdown(){
 if(!sectorBreakdownEl)return;
 sectorBreakdownEl.hidden=true;
 sectorBreakdownEl.replaceChildren();
}
function renderSectorBreakdown(){
 if(!sectorBreakdownEl)return;
 if(state!=='finished'||raceMode!=='circuit'||!Array.isArray(raceSplits)||raceSplits.length===0){
  clearSectorBreakdown();
  return;
 }
 const pbSplits=preRaceGhostSnapshot?.splits?.length?preRaceGhostSnapshot.splits:(Array.isArray(ghostRun?.splits)&&ghostRun.splits.length?ghostRun.splits:null);
 const configuredLaps=Math.max(1,Number(trackInfo()?.laps)||1);
 const recordedLaps=Math.min(configuredLaps,Math.max(1,Math.ceil(raceSplits.length/3)));
 const laps=[];
 const bestSectorNet=[Infinity,Infinity,Infinity];
 for(let lapIndex=0;lapIndex<recordedLaps;lapIndex++){
  const sectors=[];let lapSum=0,complete=true;
  for(let sec=0;sec<3;sec++){
   const idx=lapIndex*3+sec;
   const prev=idx===0?0:raceSplits[idx-1];
   if(Number.isFinite(prev)&&Number.isFinite(raceSplits[idx])){
    const net=Math.max(0,raceSplits[idx]-prev);
    bestSectorNet[sec]=Math.min(bestSectorNet[sec],net);
    const hasPb=pbSplits&&idx<pbSplits.length&&Number.isFinite(pbSplits[idx])&&(idx===0||Number.isFinite(pbSplits[idx-1]));
    const pbNet=hasPb?Math.max(0,pbSplits[idx]-(idx===0?0:pbSplits[idx-1])):null;
    const isPB=pbNet!==null&&net<pbNet-1e-4;
    sectors.push({net,pbNet,isPB});
    lapSum+=net;
   }else{
    sectors.push(null);
    complete=false;
   }
  }
  laps.push({lapNumber:lapIndex+1,sectors,total:complete?lapSum:null,complete});
 }
 const completedLaps=laps.filter(l=>l.complete&&Number.isFinite(l.total));
 let bestLapNumber=null,bestLapTime=Infinity,worstLapTime=-Infinity;
 for(const lap of completedLaps){
  if(lap.total<bestLapTime-1e-6){bestLapTime=lap.total;bestLapNumber=lap.lapNumber;}
  if(lap.total>worstLapTime)worstLapTime=lap.total;
 }
 const hasCompleted=completedLaps.length>0;
 const consistency=hasCompleted?Math.max(0,worstLapTime-bestLapTime):null;
 const head=document.createElement('div');head.className='sector-head';
 const title=document.createElement('span');title.className='sector-title';title.textContent='SECTOR PACE · 分段配速';
 const summary=document.createElement('div');summary.className='sector-summary';
 const bestStat=document.createElement('span');bestStat.textContent='BEST LAP';
 const bestVal=document.createElement('b');bestVal.id='bestLapValue';
 bestVal.textContent=hasCompleted?(recordedLaps>1?'L'+bestLapNumber+' '+formatTime(bestLapTime):formatTime(bestLapTime)):'—';
 bestStat.appendChild(bestVal);
 const consStat=document.createElement('span');consStat.textContent='CONSISTENCY';
 const consVal=document.createElement('b');consVal.id='consistencyValue';
 consVal.textContent=consistency!==null?'±'+consistency.toFixed(2)+' s':'—';
 consStat.appendChild(consVal);
 const optLap=bestSectorNet[0]+bestSectorNet[1]+bestSectorNet[2];
 const optStat=document.createElement('span');optStat.textContent='OPT LAP';
 const optVal=document.createElement('b');optVal.id='optLapValue';
 optVal.textContent=Number.isFinite(optLap)?formatTime(optLap):'—';
 const gainCenti=Math.round((bestLapTime-optLap+1e-9)*100);
 if(recordedLaps>1&&hasCompleted&&gainCenti>=1)optVal.textContent+=' (−'+(gainCenti/100).toFixed(2)+'s)';
 optStat.appendChild(optVal);
 summary.append(bestStat,consStat,optStat);
 if(roadTelemetryEl&&!roadTelemetryEl.hidden){
  for(const [label,id,value] of [['PEAK LAT','peakLatGValue',peakLatG],['PEAK BRK','peakBrakeGValue',peakBrakeG]]){
   const stat=document.createElement('span'),reading=document.createElement('b');
   stat.textContent=label;reading.id=id;reading.textContent=value.toFixed(2)+' G';
   stat.appendChild(reading);summary.appendChild(stat);
  }
 }
 head.append(title,summary);
 const table=document.createElement('table');table.className='sector-table';table.setAttribute('aria-label','单圈三段配速分析');
 const thead=document.createElement('thead'),hRow=document.createElement('tr');
 for(const label of ['LAP','S1','S2','S3','TOTAL']){const th=document.createElement('th');th.textContent=label;hRow.appendChild(th);}
 thead.appendChild(hRow);
 const tbody=document.createElement('tbody');
 for(const lap of laps){
  const tr=document.createElement('tr');tr.className='sector-lap-row';tr.dataset.lap=String(lap.lapNumber);
  if(hasCompleted&&lap.lapNumber===bestLapNumber){tr.classList.add('is-best-lap');tr.dataset.bestLap='true';}
  const lapTd=document.createElement('td');lapTd.className='lap-cell';lapTd.textContent='LAP '+lap.lapNumber;tr.appendChild(lapTd);
  for(let sec=0;sec<3;sec++){
   const td=document.createElement('td');td.className='sector-cell';td.dataset.sector='S'+(sec+1);
   const entry=lap.sectors[sec];
   if(entry){
    if(recordedLaps>1&&Math.abs(entry.net-bestSectorNet[sec])<=1e-9){
     td.classList.add('is-session-best');td.dataset.sessionBest='true';
    }
    const timeSpan=document.createElement('span');timeSpan.className='sector-time';timeSpan.textContent=formatTime(entry.net);
    td.appendChild(timeSpan);
    if(entry.isPB){
     td.classList.add('is-pb');td.dataset.pb='true';
     const badge=document.createElement('em');badge.className='pb-badge';badge.textContent='PB';
     td.appendChild(badge);
    }
   }else td.textContent='—';
   tr.appendChild(td);
  }
  const totalTd=document.createElement('td');totalTd.className='lap-total-cell';
  totalTd.textContent=lap.complete?formatTime(lap.total):'—';
  tr.appendChild(totalTd);
  tbody.appendChild(tr);
 }
 table.append(thead,tbody);
 const nodes=[head,table];
 const traceWrap=buildPaceTraceView(bestLapNumber);
 if(traceWrap)nodes.push(traceWrap);
 sectorBreakdownEl.replaceChildren(...nodes);
 sectorBreakdownEl.hidden=false;
}
function sampleLapTelemetryTrace(dt){
 if(state!=='running'||raceMode!=='circuit'||!Number.isFinite(dt)||dt<=0||!(CIRCUIT_LENGTH>1))return;
 traceSampleClock+=dt;
 if(traceSampleClock<.14)return;
 traceSampleClock=0;
 if(lapTraceSamples.length>=1800)return;
 const configuredLaps=Math.max(1,Number(trackInfo()?.laps)||1);
 const lap=clamp(Math.floor(Math.max(0,Number(player.s)||0)/CIRCUIT_LENGTH)+1,1,configuredLaps);
 const sMod=((Number(player.s)||0)%CIRCUIT_LENGTH+CIRCUIT_LENGTH)%CIRCUIT_LENGTH;
 const {rawThr,rawBrk}=readPedalTargets();
 const grip=roadDriving?computeRoadGripUsage(rawThr,rawBrk):(player.drifting?1.02:Math.abs(Number(player.steering)||0)*.65);
 const speedKmh=Math.max(0,(Number(player.speed)||0)*3.6);
 lapTraceSamples.push({
  lap,
  sMod:Number(sMod.toFixed(1)),
  speedKmh:Number(speedKmh.toFixed(1)),
  grip:Number(clamp(grip,0,1.5).toFixed(2)),
  braking:rawBrk>.15&&speedKmh>6,
 });
}
function enhanceCircuitMinimap(){
 lastMinimapRadar={sectorGates:0,ghostVisible:false,ghostPoint:null};
 if((typeof captureRuntime!=='undefined'&&captureRuntime?.active)||typeof mc==='undefined'||!mc||typeof mini==='undefined'||!mini||raceMode!=='circuit'||!Array.isArray(circuitSamples)||circuitSamples.length<6||!circuitBounds||!(CIRCUIT_LENGTH>1))return;
 const w=mini.width,h=mini.height,b=circuitBounds;
 const spanX=Math.max(1,b.maxX-b.minX),spanZ=Math.max(1,b.maxZ-b.minZ);
 if(!Number.isFinite(w)||!Number.isFinite(h)||!Number.isFinite(spanX)||!Number.isFinite(spanZ))return;
 const sc=Math.min((w-45)/spanX,(h-30)/spanZ);
 const cx=(b.minX+b.maxX)*.5,cz=(b.minZ+b.maxZ)*.5;
 const project=p=>[w*.5+(p[0]-cx)*sc,h*.5+(p[2]-cz)*sc];
 mc.save();
 mc.lineCap='round';
 let gates=0;
 for(const frac of [1/3,2/3]){
  const sGate=CIRCUIT_LENGTH*frac,a=project(atRoad(sGate,-10.8,0)),c=project(atRoad(sGate,10.8,0));
  if(Number.isFinite(a[0])&&Number.isFinite(a[1])&&Number.isFinite(c[0])&&Number.isFinite(c[1])){
   mc.strokeStyle='#142038';mc.lineWidth=4.6;
   mc.beginPath();mc.moveTo(a[0],a[1]);mc.lineTo(c[0],c[1]);mc.stroke();
   mc.strokeStyle='#ffd479';mc.lineWidth=2.2;
   mc.beginPath();mc.moveTo(a[0],a[1]);mc.lineTo(c[0],c[1]);mc.stroke();
   gates++;
  }
 }
 mc.restore();
 let ghostVisible=false,ghostPoint=null;
 if(typeof ghostPose!=='undefined'&&ghostPose&&settings?.ghost!==false&&state==='running'){
  const gp=project(atRoad(ghostPose.s,ghostPose.l||0,0));
  if(Number.isFinite(gp[0])&&Number.isFinite(gp[1])){
   mc.save();
   mc.translate(gp[0],gp[1]);
   mc.fillStyle='#7ee8fa';
   mc.strokeStyle='#142038';
   mc.lineWidth=1.4;
   mc.beginPath();
   mc.moveTo(0,-5.2);mc.lineTo(4.6,0);mc.lineTo(0,5.2);mc.lineTo(-4.6,0);
   mc.closePath();
   mc.fill();mc.stroke();
   mc.restore();
   ghostVisible=true;
   ghostPoint=[Number(gp[0].toFixed(2)),Number(gp[1].toFixed(2))];
  }
 }
 lastMinimapRadar={sectorGates:gates,ghostVisible,ghostPoint};
}
function buildPaceTraceView(bestLapNumber){
 if(!Array.isArray(lapTraceSamples)||lapTraceSamples.length<4||!Array.isArray(circuitSamples)||circuitSamples.length<8||!circuitBounds||!(CIRCUIT_LENGTH>1))return null;
 const availLaps=[...new Set(lapTraceSamples.map(s=>s.lap))].sort((a,b)=>a-b);
 if(!availLaps.length)return null;
 let activeLap=bestLapNumber&&availLaps.includes(bestLapNumber)?bestLapNumber:availLaps[0];
 let hoveredSample=null;
 const wrap=document.createElement('div');wrap.id='paceTraceWrap';wrap.className='pace-trace-wrap';
 const head=document.createElement('div');head.className='pace-trace-head';
 const title=document.createElement('span');title.className='pace-trace-title';title.textContent='TELEMETRY TRACE · 速度与制动轨迹';
 head.appendChild(title);
 let lapBtns=[];
 if(availLaps.length>1){
  const lapBar=document.createElement('div');lapBar.className='pace-trace-laps';
  for(const ln of availLaps){
   const btn=document.createElement('button');btn.type='button';btn.className='pace-lap-btn'+(ln===activeLap?' is-active':'');
   btn.dataset.traceLap=String(ln);
   btn.textContent=ln===bestLapNumber?'L'+ln+' ★':'L'+ln;
   btn.onclick=()=>{
    activeLap=ln;hoveredSample=null;
    for(const b of lapBtns)b.classList.toggle('is-active',Number(b.dataset.traceLap)===activeLap);
    renderTraceLap();
   };
   lapBtns.push(btn);lapBar.appendChild(btn);
  }
  head.appendChild(lapBar);
 }
 const kpis=document.createElement('div');kpis.className='pace-trace-kpis';
 const topSpan=document.createElement('span');topSpan.textContent='TOP';const topVal=document.createElement('b');topVal.id='traceTopSpeed';topSpan.appendChild(topVal);
 const minSpan=document.createElement('span');minSpan.textContent='APEX MIN';const minVal=document.createElement('b');minVal.id='traceMinApex';minSpan.appendChild(minVal);
 const limSpan=document.createElement('span');limSpan.textContent='LIMIT';const limVal=document.createElement('b');limVal.id='traceLimitPct';limSpan.appendChild(limVal);
 kpis.append(topSpan,minSpan,limSpan);
 const cvs=document.createElement('canvas');cvs.id='paceTraceCanvas';cvs.className='pace-trace-canvas';cvs.width=420;cvs.height=116;cvs.setAttribute('aria-label','单圈速度与制动轨迹热力图');
 const foot=document.createElement('div');foot.className='pace-trace-foot';
 const readout=document.createElement('span');readout.id='traceInspectReadout';
 const legend=document.createElement('span');legend.className='pace-legend';
 for(const [col,lbl] of [['#8ad8f0','高速'],['#7ce5c8','中速'],['#ffd479','极限'],['#ff6b86','制动']]){
  const item=document.createElement('span'),dotEl=document.createElement('i');dotEl.style.background=col;
  item.append(dotEl,document.createTextNode(lbl));legend.appendChild(item);
 }
 foot.append(readout,legend);
 wrap.append(head,kpis,cvs,foot);
 const cw=cvs.width,ch=cvs.height,b=circuitBounds;
 const spanX=Math.max(1,b.maxX-b.minX),spanZ=Math.max(1,b.maxZ-b.minZ);
 const sc=Math.min((cw-36)/spanX,(ch-26)/spanZ),cx=(b.minX+b.maxX)*.5,cz=(b.minZ+b.maxZ)*.5;
 const proj=p=>[cw*.5+(p[0]-cx)*sc,ch*.5+(p[2]-cz)*sc];
 let plotted=[];
 function renderTraceLap(){
  const samples=lapTraceSamples.filter(s=>s.lap===activeLap);
  if(!samples.length)return;
  let topS=samples[0];
  for(const s of samples)if(s.speedKmh>topS.speedKmh)topS=s;
  let launched=activeLap>1;
  const rollingSamples=samples.filter(s=>{if(s.speedKmh>=topS.speedKmh*.78||s.sMod>=110)launched=true;return launched;});
  const postLaunch=rollingSamples.length?rollingSamples:samples;
  const cornerSamples=postLaunch.filter(s=>Math.abs(road(s.sMod).curv)>=.0028);
  let minS=null;
  for(const s of cornerSamples)if(!minS||s.speedKmh<minS.speedKmh)minS=s;
  const limCount=samples.filter(s=>s.braking||s.grip>=.8).length;
  topVal.textContent=Math.round(topS.speedKmh)+' km/h';
  minVal.textContent=minS?Math.round(minS.speedKmh)+' km/h':'—';
  limVal.textContent=Math.round(limCount/samples.length*100)+'%';
  if(hoveredSample){
   const tag=hoveredSample.braking?'BRK':hoveredSample.grip>=.98?'SLIP':hoveredSample.grip>=.8?'EDGE':'GRIP';
   readout.textContent='s '+Math.round(hoveredSample.sMod)+' m · '+Math.round(hoveredSample.speedKmh)+' km/h · '+tag+' '+Math.round(hoveredSample.grip*100)+'%';
  }else if(minS){
   readout.textContent='弯心 s '+Math.round(minS.sMod)+' m ('+Math.round(minS.speedKmh)+' km/h) · 极速 s '+Math.round(topS.sMod)+' m';
  }else{
   readout.textContent='极速 s '+Math.round(topS.sMod)+' m ('+Math.round(topS.speedKmh)+' km/h)';
  }
  const tc=cvs.getContext('2d');
  if(!tc)return;
  tc.clearRect(0,0,cw,ch);
  tc.lineJoin='round';
  tc.strokeStyle='#24314f';tc.lineWidth=6.5;tc.beginPath();
  for(let i=0;i<circuitSamples.length;i+=5){
   const q=proj(circuitSamples[i].p);
   if(Number.isFinite(q[0])&&Number.isFinite(q[1]))i?tc.lineTo(q[0],q[1]):tc.moveTo(q[0],q[1]);
  }
  tc.closePath();tc.stroke();
  tc.strokeStyle='#7fd6f580';tc.lineWidth=1.8;
  for(const frac of [1/3,2/3]){
   const sg=CIRCUIT_LENGTH*frac,a=proj(atRoad(sg,-11,0)),c=proj(atRoad(sg,11,0));
   if(Number.isFinite(a[0])&&Number.isFinite(a[1])&&Number.isFinite(c[0])&&Number.isFinite(c[1])){
    tc.beginPath();tc.moveTo(a[0],a[1]);tc.lineTo(c[0],c[1]);tc.stroke();
   }
  }
  plotted=samples.map(s=>{const q=proj(road(s.sMod).p);return {s,x:q[0],y:q[1]};}).filter(e=>Number.isFinite(e.x)&&Number.isFinite(e.y));
  const topRef=Math.max(40,topS.speedKmh);
  tc.lineWidth=3.2;
  for(let i=1;i<plotted.length;i++){
   const p0=plotted[i-1],p1=plotted[i];
   if(Math.abs(p1.s.sMod-p0.s.sMod)>CIRCUIT_LENGTH*.45)continue;
   tc.strokeStyle=p1.s.braking?'#ff6b86':p1.s.grip>=.8?'#ffd479':p1.s.speedKmh>=topRef*.84?'#8ad8f0':'#7ce5c8';
   tc.beginPath();tc.moveTo(p0.x,p0.y);tc.lineTo(p1.x,p1.y);tc.stroke();
  }
  const markPin=(sample,col)=>{
   const q=proj(road(sample.sMod).p);
   if(!Number.isFinite(q[0])||!Number.isFinite(q[1]))return;
   tc.fillStyle=col;tc.beginPath();tc.arc(q[0],q[1],3.8,0,TAU);tc.fill();
  };
  if(minS)markPin(minS,'#ffd479');
  markPin(topS,'#8ad8f0');
  if(hoveredSample)markPin(hoveredSample,'#ffffff');
 }
 const inspectAt=ev=>{
  if(!plotted.length)return;
  const rect=cvs.getBoundingClientRect?.()||{left:0,top:0,width:cw,height:ch};
  const rw=rect.width>0?rect.width:cw,rh=rect.height>0?rect.height:ch;
  const mx=((Number(ev.clientX)||0)-rect.left)*(cw/rw),my=((Number(ev.clientY)||0)-rect.top)*(ch/rh);
  if(!Number.isFinite(mx)||!Number.isFinite(my))return;
  let best=null,bestD2=Infinity;
  for(const e of plotted){
   const d2=(e.x-mx)*(e.x-mx)+(e.y-my)*(e.y-my);
   if(d2<bestD2){bestD2=d2;best=e.s;}
  }
  if(best&&best!==hoveredSample){hoveredSample=best;renderTraceLap();}
 };
 cvs.addEventListener('pointermove',inspectAt);
 cvs.addEventListener('click',inspectAt);
 cvs.addEventListener('pointerleave',()=>{if(hoveredSample){hoveredSample=null;renderTraceLap();}});
 renderTraceLap();
 return wrap;
}
const baseReset=reset;
reset=function(newSeed=false){
 baseReset(newSeed);
 spatialGhostCursor=0;
 lapTraceSamples=[];traceSampleClock=0;
 resetTelemetryState();
 clearSectorBreakdown();
};
const basePrepareRaceFeatures=prepareRaceFeatures;
prepareRaceFeatures=function(){
 basePrepareRaceFeatures();
 spatialGhostCursor=0;
 lapTraceSamples=[];traceSampleClock=0;
 preRaceGhostSnapshot=ghostRun?{time:ghostRun.time,splits:Array.isArray(ghostRun.splits)?[...ghostRun.splits]:[]}:null;
 resetTelemetryState();
 clearSectorBreakdown();
};
const baseUpdateRaceFeatures=updateRaceFeatures;
updateRaceFeatures=function(dt){
 baseUpdateRaceFeatures(dt);
 sampleLapTelemetryTrace(dt);
 syncSpatialGhostDelta();
};
if(typeof minimap==='function'){
 const baseMinimap=minimap;
 minimap=function(){
  baseMinimap();
  enhanceCircuitMinimap();
 };
}
const baseUpdateHUD=updateHUD;
updateHUD=function(dt){
 baseUpdateHUD(dt);
 syncRoadTelemetry(dt);
 syncSpatialGhostDelta();
};
const baseCompleteRaceFeatures=completeRaceFeatures;
completeRaceFeatures=function(){
 baseCompleteRaceFeatures();
 renderSectorBreakdown();
};
if(typeof MutationObserver==='function'&&$('finished')){
 new MutationObserver(()=>{
  if($('finished').hidden)clearSectorBreakdown();
  else if(state==='finished'&&sectorBreakdownEl?.hidden)renderSectorBreakdown();
 }).observe($('finished'),{attributes:true,attributeFilter:['hidden']});
}
resetTelemetryState();
clearSectorBreakdown();
