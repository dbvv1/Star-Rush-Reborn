let boardTrack=activeTrackId;
let pendingRun=null,boardMode='circuit',boardLocal=false,boardRequest=0;
const raceSave=createLocalRaceSave({storage:()=>localStorage,roadDriving,drivingRevision,trackIds:Object.keys(TRACKS)});
function localRuns(){return raceSave.readRuns().value}
function clearLocalSaveAttempt(){localSaveAttempt=null;$('retryLocalSave').hidden=true}
function saveFinishedRun(run,origin=runOrigin){
 const ghost=origin==='player'&&!net.room&&raceMode==='circuit'&&ghostPoints.length>10
  ?{time:raceClock(),points:ghostPoints.map(p=>[...p]),splits:[...raceSplits],laps:[...lapTimes],date:gameClock.wallNow()}:null;
 let name='本机车手';if(origin==='player')try{name=localStorage.getItem('star-rush-name')||name}catch(e){}
 const input={run:{...run},name,dnf:raceDNF,ghost,origin};
 localSaveAttempt={input,receipt:raceSave.finish(input),note:''};
}
function retryableLocalSave(result){return !result.ok&&(result.status==='read-failed'||result.status==='write-failed')}
function showLocalSaveReceipt(){
 if(!localSaveAttempt)return;
 $('resultNote').textContent=localSaveAttempt.note+' '+localRaceSaveMessage(localSaveAttempt.receipt);
 $('resultNote').classList.toggle('save-failed',Object.values(localSaveAttempt.receipt).some(result=>!result.ok));
 const button=$('retryLocalSave'),focused=document.activeElement===button;
 button.hidden=!Object.values(localSaveAttempt.receipt).some(retryableLocalSave);
 if(focused&&button.hidden)$('retryBtn').focus();
}
function retryLocalSave(){
 if(state!=='finished'||!localSaveAttempt||localSaveAttempt.input.origin!=='player')return;
 const {input,receipt}=localSaveAttempt;
 // Successful items are never rewritten; keep the original completion snapshot.
 if(retryableLocalSave(receipt.record))receipt.record=raceSave.appendRun(input.run,input.name,input.origin);
 if(retryableLocalSave(receipt.ghost))receipt.ghost=raceSave.saveBestGhost(input.run.track,input.ghost,input.origin);
 showLocalSaveReceipt();
}
$('retryLocalSave').onclick=retryLocalSave;
function rankRow(i,r){const tr=document.createElement('tr'),result=r.mode==='circuit'?formatTime(r.timeMs/1000):r.distance.toLocaleString()+' m';for(const text of [String(i+1).padStart(2,'0'),r.name,result,Math.round(r.score).toLocaleString()]){const td=document.createElement('td');td.textContent=text;tr.appendChild(td)}return tr}
const retryBoardBtn=document.createElement('button');retryBoardBtn.type='button';retryBoardBtn.id='retryBoard';retryBoardBtn.className='secondary';retryBoardBtn.hidden=true;retryBoardBtn.textContent='重试加载';
$('rankStatus').after(retryBoardBtn);
function syncRoadBoardNote(){if(!roadDriving)return;const note=$('rankPanel')?.querySelector('.board-note');if(note)note.textContent='当前赛道独立排名 · 仅显示本机已保存的成绩';}
syncRoadBoardNote();
function normalizeOnlineRuns(data,expectedMode){
 if(!data||typeof data!=='object'||!Array.isArray(data.runs))throw new Error('榜单数据异常');
 return data.runs.slice(0,20).map(entry=>{
  if(!entry||typeof entry!=='object'||Array.isArray(entry))throw new Error('榜单条目格式异常');
  const {distance,timeMs,score}=entry;
  if(![distance,timeMs,score].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0))throw new Error('榜单数值异常');
  const rawName=typeof entry.name==='string'?entry.name.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,16):'';
  return {name:rawName||'匿名车手',mode:entry.mode==='endless'?'endless':expectedMode,distance,timeMs,score};
 });
}
async function loadBoard(){
 if(roadDriving){boardLocal=true;boardMode='circuit';syncRoadBoardNote();}
 if(!TRACKS[boardTrack])boardTrack=TRACKS[activeTrackId]?activeTrackId:Object.keys(TRACKS)[0];
 const request=++boardRequest,rows=$('rankRows'),modeSnap=boardMode,trackSnap=boardTrack,localSnap=boardLocal;
 if($('rankTrack')){$('rankTrack').hidden=modeSnap!=='circuit';$('rankTrack').value=trackSnap;}
 retryBoardBtn.hidden=true;
 rows.replaceChildren();
 $('rankStatus').textContent=localSnap?'本机记录':'正在获取在线成绩…';
 for(const [id,mode] of [['boardCircuit','circuit'],['boardEndless','endless']])$(id).classList.toggle('selected',!localSnap&&modeSnap===mode);
 $('boardLocal').classList.toggle('selected',localSnap);
 try{
  let results;
  if(localSnap){
   const saved=raceSave.readRuns();
   if(request!==boardRequest)return;
   if(!saved.ok){
    retryBoardBtn.hidden=saved.status==='invalid-data';
    $('rankStatus').textContent=saved.status==='invalid-data'?'本机记录数据异常，原记录未覆盖。':'本机记录暂时无法读取；请稍后重试。';
    return;
   }
   results=saved.value.filter(r=>r.mode===modeSnap&&(r.mode==='endless'||r.track===trackSnap)).sort((a,b)=>modeSnap==='circuit'?a.timeMs-b.timeMs:b.distance-a.distance).slice(0,20);
  }else{
   const init=typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(5000)}:undefined;
   const response=await fetch('/api/leaderboard?mode='+modeSnap+'&track='+encodeURIComponent(trackSnap),init);
   if(request!==boardRequest)return;
   if(!response||!response.ok)throw new Error('榜单服务暂不可用');
   const data=await response.json();
   if(request!==boardRequest)return;
   results=normalizeOnlineRuns(data,modeSnap);
  }
  if(request!==boardRequest)return;
  for(let i=0;i<results.length;i++)rows.appendChild(rankRow(i,results[i]));
  $('rankStatus').textContent=results.length?(localSnap?'当前设备 · ':'在线 · ')+(modeSnap==='circuit'?TRACKS[trackSnap].name+' / '+TRACKS[trackSnap].laps+' 圈 / 按最快用时':'无尽模式 / 按最远里程'):'还没有成绩，来跑第一圈。';
 }catch(e){
  if(request!==boardRequest)return;
  rows.replaceChildren();
  retryBoardBtn.hidden=false;
  const timedOut=e?.name==='TimeoutError'||e?.name==='AbortError';
  $('rankStatus').textContent=timedOut?'在线榜加载超时，可点击重试或切换“本机记录”。':'在线榜暂时未能加载，可点击重试或切换“本机记录”。';
 }
}
retryBoardBtn.onclick=()=>loadBoard();
function showBoard(){syncRoadBoardNote();boardTrack=activeTrackId;if($('rankTrack'))$('rankTrack').value=boardTrack;boardMode=raceMode;boardLocal=false;openPanel('rankPanel');loadBoard()}
$('rankBtn').onclick=showBoard;$('closeRank').onclick=()=>{++boardRequest;closePanel('rankPanel')};
$('boardCircuit').onclick=()=>{boardMode='circuit';boardLocal=false;loadBoard()};$('boardEndless').onclick=()=>{boardMode='endless';boardLocal=false;loadBoard()};$('boardLocal').onclick=()=>{boardMode=raceMode;boardLocal=true;loadBoard()};
function chooseMode(mode){if(roadDriving&&mode!=='circuit')return;raceMode=mode;for(const [id,value] of [['circuitMode','circuit'],['endlessMode','endless']]){$(id).classList.toggle('selected',mode===value);$(id).setAttribute('aria-pressed',String(mode===value))}reset(true);$('trackPicker').hidden=mode!=='circuit';$('trackDescription').hidden=mode!=='circuit'}
$('circuitMode').onclick=()=>chooseMode('circuit');$('endlessMode').onclick=()=>chooseMode('endless');
try{$('racerName').value=localStorage.getItem('star-rush-name')||''}catch(e){}
$('submitRun').onclick=async()=>{
 if(roadDriving||runOrigin!=='player'||!pendingRun||!localSaveAttempt||localSaveAttempt.input.origin!=='player')return;
 const name=$('racerName').value.trim().slice(0,16)||'匿名车手',run={...pendingRun},attempt=localSaveAttempt;
 const current=()=>state==='finished'&&localSaveAttempt===attempt&&pendingRun?.id===run.id;
 try{localStorage.setItem('star-rush-name',name)}catch(e){}
 $('submitRun').disabled=true;$('uploadStatus').textContent='正在上传成绩…';
 try{
  const response=await fetch('/api/leaderboard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...run,name})});
  if(!response.ok)throw new Error();if(!current())return;
  $('submitRun').textContent='已上传';$('uploadStatus').textContent='上传成功！点击右上角“榜”查看和朋友的排名。';
 }catch(e){
  if(!current())return;
  $('submitRun').disabled=false;
  $('uploadStatus').textContent='暂时未能上传，可以重试上传。';
 }
};

function chooseTrack(id){if(!TRACKS[id])return;if(typeof net!=='undefined'&&net.room){announce('已在联机房间','退出房间后可更换地图',1.5);return}activeTrackId=id;reset(false);refreshTrackUI()}
function refreshTrackUI(){for(const b of document.querySelectorAll('[data-track]')){b.classList.toggle('selected',b.dataset.track===activeTrackId);b.setAttribute('aria-pressed',String(b.dataset.track===activeTrackId))}$('trackDescription').textContent=trackInfo().description;$('modeDistance').textContent=Math.round(CIRCUIT_LENGTH)+' m / 圈 · '+trackInfo().laps+' 圈'}
for(const b of document.querySelectorAll('[data-track]'))b.onclick=()=>chooseTrack(b.dataset.track);refreshTrackUI();

const rankTrackSelect=document.createElement('select');rankTrackSelect.id='rankTrack';rankTrackSelect.setAttribute('aria-label','排行榜赛道');for(const [id,t] of Object.entries(TRACKS)){const o=document.createElement('option');o.value=id;o.textContent=t.name;rankTrackSelect.appendChild(o)}$('rankStatus').before(rankTrackSelect);rankTrackSelect.onchange=()=>{boardTrack=rankTrackSelect.value;loadBoard()};
