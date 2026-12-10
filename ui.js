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
function syncRoadTelemetryVisibility(){
 if(!roadTelemetryEl)return;
 roadTelemetryEl.hidden=!(roadDriving&&!captureRuntime.active);
}
function resetTelemetryState(){
 telemetryThr=0;telemetryBrk=0;telemetrySteer=0;telemetryGrip=0;
 syncRoadTelemetryVisibility();
 if(roadTelemetryEl&&!roadTelemetryEl.hidden){
  thrBarEl.style.width='0.0%';
  brkBarEl.style.width='0.0%';
  steerTickEl.style.left='50.0%';
  steerTickEl.dataset.dir='center';
  gripBadgeEl.textContent='GRIP';
  gripBadgeEl.dataset.grip='grip';
  gripBadgeEl.dataset.usage='0%';
 }
}
function readPedalTargets(){
 const pad=!captureRuntime.active?navigator.getGamepads?.()?.[0]:null;
 const padGas=Number(pad?.buttons?.[7]?.value)||0,padBrk=Number(pad?.buttons?.[6]?.value)||0;
 const keyGas=heldCodes.has('KeyW')||heldCodes.has('ArrowUp')||[...touchPointers.values()].includes('gas');
 const keyBrk=heldCodes.has('KeyS')||heldCodes.has('ArrowDown')||[...touchPointers.values()].includes('brake');
 const activeGas=input.gas||(state==='running'&&(settings.autoGas||demoDriving)&&!input.brake);
 const rawThr=clamp(padGas>.05&&!keyGas?padGas:keyGas||activeGas?1:0,0,1);
 const rawBrk=clamp(padBrk>.05&&!keyBrk?padBrk:keyBrk||input.brake?1:0,0,1);
 return {rawThr,rawBrk};
}
function computeRoadGripUsage(rawThr,rawBrk){
 const speed=Math.max(0,Number(player.speed)||0);
 const slip=speed>.4?Math.abs(wrapAngle((Number(player.yaw)||0)-(Number(player.velocityYaw)||0))):0;
 const cfg=powerTiresCandidate?RoadVehicleModel.powerConfig:RoadVehicleModel.config;
 const gripAcc=RoadVehicleModel.config.gripAcceleration;
 const latAcc=speed>.4?Math.abs(powerTiresCandidate&&Number.isFinite(player.roadAy)?player.roadAy:speed*(Number(player.turnRate)||Number(player.spin)||0)):0;
 const latUsage=Math.max(slip/.08,latAcc/gripAcc);
 const driveAcc=rawBrk>.05?0:rawThr*Math.min(cfg.driveAcceleration,Math.max(0,(cfg.cruise-speed)*1.5));
 const brakeAcc=speed>.4?rawBrk*RoadVehicleModel.config.brakeAcceleration:0;
 const longAcc=powerTiresCandidate&&Number.isFinite(player.roadAx)?Math.max(Math.abs(player.roadAx),driveAcc,brakeAcc):Math.max(driveAcc,brakeAcc);
 return Math.hypot(latUsage,longAcc/gripAcc);
}
function syncRoadTelemetry(dt){
 syncRoadTelemetryVisibility();
 if(!roadTelemetryEl||roadTelemetryEl.hidden)return;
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
 const gripLabel=gripState==='slip'?'SLIP':gripState==='edge'?'EDGE':'GRIP';
 if(gripBadgeEl.textContent!==gripLabel)gripBadgeEl.textContent=gripLabel;
 if(gripBadgeEl.dataset.grip!==gripState)gripBadgeEl.dataset.grip=gripState;
 gripBadgeEl.dataset.usage=Math.round(clamp(telemetryGrip,0,1.5)*100)+'%';
}
function sampleGhostTimeAtS(points,targetS){
 const n=points.length;if(!n)return null;
 if(targetS<=points[0][1])return points[0][1]>1e-6?points[0][0]*clamp(targetS/points[0][1],0,1):points[0][0];
 const last=points[n-1];
 if(targetS>=last[1]){
  const totalDist=raceDistance();
  if(Number.isFinite(ghostRun?.time)&&totalDist>last[1]+1e-3&&ghostRun.time>=last[0]){
   return mix(last[0],ghostRun.time,clamp((targetS-last[1])/(totalDist-last[1]),0,1));
  }
  if(n>=2){
   const prev=points[n-2],ds=last[1]-prev[1],dt=last[0]-prev[0];
   if(ds>1e-3&&dt>0)return last[0]+(targetS-last[1])*(dt/ds);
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
 if(state!=='running'||raceMode!=='circuit'||!(ghostRun?.points?.length>2)||!(player.s>8))return;
 const ghostTime=sampleGhostTimeAtS(ghostRun.points,player.s);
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
 for(let lapIndex=0;lapIndex<recordedLaps;lapIndex++){
  const sectors=[];let lapSum=0,complete=true;
  for(let sec=0;sec<3;sec++){
   const idx=lapIndex*3+sec;
   if(idx<raceSplits.length&&Number.isFinite(raceSplits[idx])){
    const prev=idx===0?0:raceSplits[idx-1];
    const net=Math.max(0,raceSplits[idx]-(Number.isFinite(prev)?prev:0));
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
 summary.append(bestStat,consStat);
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
 sectorBreakdownEl.replaceChildren(head,table);
 sectorBreakdownEl.hidden=false;
}
const baseReset=reset;
reset=function(newSeed=false){
 baseReset(newSeed);
 spatialGhostCursor=0;
 resetTelemetryState();
 clearSectorBreakdown();
};
const basePrepareRaceFeatures=prepareRaceFeatures;
prepareRaceFeatures=function(){
 basePrepareRaceFeatures();
 spatialGhostCursor=0;
 preRaceGhostSnapshot=ghostRun?{time:ghostRun.time,splits:Array.isArray(ghostRun.splits)?[...ghostRun.splits]:[]}:null;
 resetTelemetryState();
 clearSectorBreakdown();
};
const baseUpdateRaceFeatures=updateRaceFeatures;
updateRaceFeatures=function(dt){
 baseUpdateRaceFeatures(dt);
 syncSpatialGhostDelta();
};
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
