// Real assembled client and real result/ranking/ghost consumers in happy-dom.
// Completion state is controlled; canvas/audio/network are stubs, not browser QA.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {clientSource} from '../build.mjs';
const track='coast-reborn';
const run={id:'old',mode:'circuit',track,seed:73121,distance:4800,timeMs:140000,score:0,name:'Old driver'};
const ghost={time:140,points:[[0,0,0,0,0],[130,4800,0,0,0]],splits:[40,80,140],laps:[140],date:1};
const hooks=`window.saveQA={start,finish,goHome,reset,loadBoard,getBestGhost,frame,physics,updateRaceFeatures,updateDrivingAssists,
 get profileName(){return profile.name},get attempt(){return localSaveAttempt},get state(){return state},get pending(){return pendingRun},get ghost(){return ghostRun},get origin(){return runOrigin},set origin(v){runOrigin=v},get demo(){return demoDriving},set demo(v){demoDriving=v},get ghostCount(){return ghostPoints.length},get bests(){return {highScore,bestScore}},
 get race(){return {dnf:raceDNF,dnfReason:raceDNFReason,elapsed,firstFinish,seed:routeSeed,playerS:player.s,distance:raceDistance(),botFinishes:raceBots.map(b=>b.finishAt)}},
 complete(dnf=false,reason=''){start();state='running';elapsed=120;player.s=raceDistance();player.timePenalty=0;raceDNF=dnf;raceDNFReason=reason;
  ghostPoints=Array.from({length:12},(_,i)=>[i*10,i*400,0,0,0]);raceSplits=[40,80,120];lapTimes=[120];finish()},
 finishCurrent({time=80,score=9500,dnf=false}={}){state='running';elapsed=time;player.s=dnf?120:raceDistance();player.score=score;player.timePenalty=0;raceDNF=dnf;raceSplits=[time/3,time*2/3,time];lapTimes=[time];finish()},
 mutateAfterFinish(){ghostPoints[0][1]=999999;raceSplits[0]=999999;profile.name='Changed after finish';try{localStorage.setItem('star-rush-name','Changed stored name after finish')}catch(e){}},localBoard(){boardLocal=true;return loadBoard()}};`;
const compiled=new Map();
async function environment(model,{data=new Map(),failRead=new Set()}={}){
 if(!compiled.has(model))compiled.set(model,(await build({stdin:{contents:clientSource(hooks,model),resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022',logLevel:'silent'})).outputFiles[0].text);
 const w=new Window({url:'https://save.test/'+(model==='road'?'':'legacy'),settings:{disableIframePageLoading:true,handleDisabledFileLoadingAsSuccess:true}}),errors=[],writes=[],failWrite=new Set();
 let getterFails=false;
 const storage={getItem:k=>{if(failRead.has(k))throw Error('unavailable read');return data.get(k)??null},setItem(k,v){if(failWrite.has(k))throw Error('quota');data.set(k,String(v));writes.push(k)}};
 Object.defineProperty(w,'localStorage',{configurable:true,get(){if(getterFails)throw Error('storage unavailable');return storage}});
 w.console.error=(...a)=>errors.push(a.join(' '));w.requestAnimationFrame=()=>1;
 w.fetch=async()=>{throw Error('offline')};
 const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:()=>({width:10})},{get:(o,k)=>k in o?o[k]:()=>{}});
 w.HTMLCanvasElement.prototype.getContext=t=>t==='2d'?ctx:null;
 Object.defineProperties(w.HTMLElement.prototype,{clientWidth:{get(){return 1280}},clientHeight:{get(){return 720}}});
 w.document.write(readFileSync('game-shell.html','utf8').replace('<!--GAME_SCRIPT-->','').replace(/<iframe[^>]*id="spotifyPlayer"[^>]*><\/iframe>/g,'<div id="spotifyPlayer"></div>'));
 w.eval(compiled.get(model));assert.deepEqual(errors,[]);assert(w.saveQA,'real client must initialize');
 const q=w.saveQA,$=id=>w.document.getElementById(id),runsKey=model==='road'?'star-rush-runs-road-v2':'star-rush-runs-reborn',ghostKey='star-rush-best-reborn-'+(model==='road'?'road-v2-':'')+track;
 const seed=(best=ghost)=>{q.goHome();getterFails=false;failRead.clear();failWrite.clear();data.clear();writes.length=0;data.set(runsKey,JSON.stringify([run]));data.set(ghostKey,JSON.stringify(best));data.set('star-rush-runs-road-v1','old-v1-untouched');data.set(model==='road'?'star-rush-runs-reborn':'star-rush-runs-road-v2','other-profile-untouched')};
 return {w,q,$,data,writes,failRead,failWrite,runsKey,ghostKey,seed,errors,setGetterFail:v=>{getterFails=v}};
}

for(const model of ['road','legacy'])test(model+' garage reports persistence failures without discarding the current profile',async t=>{
 const e=await environment(model),{w,$,q,data,failWrite}=e;
 t.after(()=>w.happyDOM.close());
 const name='star-rush-name',profile='star-rush-profile';
 const save=value=>{$('profileName').value=value;$('saveProfile').onclick()};
 const saved=()=>$('profileStatus').textContent;
 save('Old driver');assert.equal(saved(),'已保存 · Old driver');
 failWrite.add(profile);
 save('Unstored driver');
 assert.equal(saved(),'本次已应用 · 未完整保存，请重试');
 assert.equal(q.profileName,'Unstored driver');assert.equal($('roomName').value,'Unstored driver');
 assert.equal(data.get(name),'Old driver');assert.equal(JSON.parse(data.get(profile)).name,'Old driver');
 failWrite.clear();failWrite.add(name);
 $('garageGrid').children[1].onclick();
 assert.equal($('carName').textContent,'Sakura Bloom');
 assert.equal(saved(),'本次已应用 · 未完整保存，请重试');
 assert.equal(q.profileName,'Unstored driver');assert.equal($('racerName').value,'Unstored driver');
 assert.equal(data.get(name),'Old driver');assert.equal(JSON.parse(data.get(profile)).car,'Sakura Bloom');
 failWrite.clear();save('Unstored driver');
 assert.equal(saved(),'已保存 · Unstored driver');
 assert.equal(data.get(name),'Unstored driver');assert.equal(JSON.parse(data.get(profile)).name,'Unstored driver');
 assert.deepEqual(e.errors,[]);
});

for(const model of ['road','legacy'])test(model+' garage preserves both nickname keys through a partial save and fresh startup',async t=>{
 const name='star-rush-name',profile='star-rush-profile';
 const data=new Map([[name,'Old driver'],[profile,JSON.stringify({name:'Old driver',car:'Mint Comet',paint:'#83cde4'})]]);
 const open=async()=>{const e=await environment(model,{data});t.after(()=>e.w.happyDOM.close());return e;};
 const first=await open();
 first.failWrite.add(name);first.$('profileName').value='New driver';first.$('garageGrid').children[1].onclick();
 assert.equal(data.get(name),'Old driver');assert.equal(JSON.parse(data.get(profile)).name,'New driver');
 assert.equal(JSON.parse(data.get(profile)).car,'Sakura Bloom');
 const partial=new Map(data);
 const next=await open();
 assert.equal(next.q.profileName,'Old driver','standalone nickname remains effective for record and room consumers');
 assert.equal(next.$('roomName').value,'Old driver');assert.equal(next.$('carName').textContent,'Sakura Bloom');
 assert.deepEqual(data,partial,'boot must not rewrite either nickname key');
 assert.match(next.$('profileStatus').textContent,/请确认昵称/);
 assert.doesNotMatch(next.$('profileStatus').textContent,/保存失败|已保存/);
 const restore=next.$('useGarageNickname'),keep=next.$('useCurrentNickname');
 assert.ok(restore,'offer the distinct stored garage nickname');assert.ok(keep,'keep the active nickname recoverable');
 assert.equal(keep.hidden,false);assert.match(keep.textContent,/Old driver/);
 assert.equal(restore.hidden,false);assert.match(restore.textContent,/New driver/);
 restore.onclick();
 assert.equal(next.$('profileName').value,'New driver');assert.equal(next.q.profileName,'Old driver');
 assert.equal(next.$('roomName').value,'Old driver');assert.deepEqual(data,partial);
 assert.match(next.$('profileStatus').textContent,/点击保存确认/);
 next.$('closeGarage').onclick();next.$('garageBtn').onclick();assert.deepEqual(data,partial);
 assert.match(keep.textContent,/Old driver/);assert.match(restore.textContent,/New driver/);
 keep.onclick();assert.equal(next.$('profileName').value,'Old driver');assert.deepEqual(data,partial);
 restore.onclick();assert.equal(next.$('profileName').value,'New driver');assert.deepEqual(data,partial);

 next.$('profileName').value='New driver';next.$('garageGrid').children[2].onclick();
 assert.equal(next.$('profileName').value,'New driver','paint preview must not reset the unconfirmed edit');
 assert.equal(next.$('carName').textContent,'Violet Hour');
 assert.match(next.$('profileStatus').textContent,/仅在本次生效/);
 assert.match(keep.textContent,/Old driver/);assert.match(restore.textContent,/New driver/);
 assert.deepEqual(data,partial,'a paint click must not implicitly resolve competing names');
 next.failWrite.add(name);next.$('saveProfile').onclick();
 assert.equal(next.$('profileName').value,'New driver');assert.match(next.$('profileStatus').textContent,/未完整保存/);
 assert.equal(restore.hidden,true);assert.doesNotMatch(restore.textContent,/New driver/);
 assert.equal(keep.hidden,true);assert.equal(keep.textContent,'');

 next.failWrite.clear();next.$('saveProfile').onclick();
 assert.equal(data.get(name),'New driver');assert.equal(JSON.parse(data.get(profile)).name,'New driver');
 assert.equal(JSON.parse(data.get(profile)).car,'Violet Hour');assert.match(next.$('profileStatus').textContent,/已保存/);
 next.q.complete();assert.equal(next.q.attempt.input.name,'New driver');
});

for(const model of ['road','legacy'])test(model+' garage boot retains first-run, corrupted storage and honest settings failure behavior',async t=>{
 const name='star-rush-name',profile='star-rush-profile',settingsKey=model==='road'?'star-rush-settings-road-v2':'star-rush-settings-reborn';
 const fresh=await environment(model);t.after(()=>fresh.w.happyDOM.close());
 assert.equal(fresh.data.get(name),fresh.q.profileName);assert.equal(JSON.parse(fresh.data.get(profile)).name,fresh.q.profileName);
 assert.equal(fresh.$('useGarageNickname').hidden,true);assert.equal(fresh.$('useCurrentNickname').hidden,true);
 fresh.q.complete();assert.equal(fresh.q.attempt.input.name,fresh.q.profileName);
 // Honest settings persistence status when storage write fails vs recovers:
 fresh.failWrite.add(settingsKey);
 fresh.$('settingsBtn').onclick();
 fresh.$('autoGasSetting').checked=true;fresh.$('autoGasSetting').onchange({target:fresh.$('autoGasSetting')});
 assert.match(fresh.$('settingsStatus').textContent,/本次设置已生效.*未能保存/);
 assert.doesNotMatch(fresh.$('settingsStatus').textContent,/会自动保存/);
 fresh.failWrite.clear();
 fresh.$('resetSettings').onclick();
 assert.doesNotMatch(fresh.$('settingsStatus').textContent,/未能保存/);
 assert.equal(JSON.parse(fresh.data.get(settingsKey)).autoGas,false);

 const corrupted=new Map([[name,'Kept driver'],[profile,'{corrupted-json'],[settingsKey,'{corrupted-settings']]);
 const broken=await environment(model,{data:corrupted});t.after(()=>broken.w.happyDOM.close());
 assert.equal(broken.q.profileName,'Kept driver');
 assert.equal(corrupted.get(profile),'{corrupted-json','corrupted profile bytes are not silently overwritten on boot');
 assert.match(broken.$('profileStatus').textContent,/未能完整读取本机车库/);
 assert.match(broken.$('settingsStatus').textContent,/未能读取已保存设置/);

 const oldData=new Map([[name,'Legacy driver']]);
 const legacy=await environment(model,{data:oldData});t.after(()=>legacy.w.happyDOM.close());
 assert.equal(legacy.q.profileName,'Legacy driver');assert.equal(legacy.$('roomName').value,'Legacy driver');
 assert.equal(legacy.$('carName').textContent,'Mint Comet');assert.deepEqual(legacy.writes,[]);
 assert.match(legacy.$('profileStatus').textContent,/已载入/);assert.equal(oldData.has(profile),false);
 assert.equal(legacy.$('useGarageNickname').hidden,true);assert.equal(legacy.$('useCurrentNickname').hidden,true);
 legacy.q.complete();assert.equal(legacy.q.attempt.input.name,'Legacy driver');
 // These bytes can also represent a legitimate legacy leaderboard/room name change,
 // not just a failed garage write. Boot and a paint click must preserve both names.
 const rosterBytes=new Map([[name,'Room driver'],[profile,JSON.stringify({name:'Older garage',car:'Solar Flare',paint:'#edc784'})]]);
 const retained=new Map(rosterBytes);
 const cross=await environment(model,{data:rosterBytes});t.after(()=>cross.w.happyDOM.close());
 assert.equal(cross.q.profileName,'Room driver');assert.equal(cross.$('roomName').value,'Room driver');
 cross.$('garageGrid').children[0].onclick();
 assert.deepEqual(rosterBytes,retained);
 const restore=cross.$('useGarageNickname');assert.ok(restore,'offer the stored garage nickname for a legitimate room-name mismatch');assert.equal(restore.hidden,false);assert.match(restore.textContent,/Older garage/);
 cross.q.complete();assert.equal(cross.q.attempt.input.name,'Room driver');
 // If the first key write fails, the saved garage value is still a valid option.
 cross.$('profileName').value='Third driver';cross.failWrite.add(profile);cross.$('saveProfile').onclick();
 assert.equal(restore.hidden,false);assert.match(restore.textContent,/Older garage/);
 cross.failWrite.delete(profile);cross.failWrite.add(name);cross.$('saveProfile').onclick();
 assert.equal(JSON.parse(rosterBytes.get(profile)).name,'Third driver');assert.equal(rosterBytes.get(name),'Room driver');
 assert.equal(restore.hidden,true);assert.doesNotMatch(restore.textContent,/Older garage/);
 assert.match(cross.$('profileStatus').textContent,/未完整保存/);
 // A fresh read offers the newly written value; expressly choosing the unchanged
 // room name still works without the garage record taking precedence on its own.
 const after=await environment(model,{data:rosterBytes});t.after(()=>after.w.happyDOM.close());
 assert.equal(after.q.profileName,'Room driver');assert.match(after.$('useGarageNickname').textContent,/Third driver/);
 after.$('useGarageNickname').onclick();assert.equal(after.$('profileName').value,'Third driver');
 after.$('useCurrentNickname').onclick();assert.equal(after.$('profileName').value,'Room driver');
 assert.equal(after.q.profileName,'Room driver');assert.equal(JSON.parse(rosterBytes.get(profile)).name,'Third driver');
 after.$('saveProfile').onclick();
 assert.equal(JSON.parse(rosterBytes.get(profile)).name,'Room driver');assert.equal(rosterBytes.get(name),'Room driver');
 assert.equal(after.$('useGarageNickname').hidden,true);
});

test('adopted module body retains exact fixed source and MIT notice',()=>{
 const source=readFileSync('local-race-save.mjs','utf8'),body=source.slice(source.indexOf('*/\n')+3);
 assert.equal(createHash('sha256').update(body).digest('hex'),'5e7bbef61bbd2e4c503e4a19f7e9a0e9f0f94d6e736e97b8833e0d3956504de7');
 assert.match(source,/MIT License/);assert.match(source,/Copyright \(c\) 2026 dbvv1/);
});

test('natural road race DNF retains its countdown reason and distinguishes explicit/non-countdown DNF reasons',async t=>{
 const e=await environment('road'),{w,q,$,data,runsKey,ghostKey}=e;
 t.after(()=>w.happyDOM.close());
 // Ordinary start/countdown, then the real fixed-step simulation with idle input.
 // No result, AI finish, elapsed time, player position or control state is written.
 q.start();let frames=0,steps=0;
 while(q.state==='countdown'&&frames<240){frames++;q.frame(frames*1000/60,1/60,false)}
 assert.equal(q.state,'running');
 while(q.state==='running'&&steps<120*240){q.physics(1/120);steps++}
 assert.equal(q.state,'finished');assert.equal(q.race.dnf,true);
 assert(q.race.firstFinish!==null);assert(q.race.elapsed-q.race.firstFinish>30);
 assert(q.race.elapsed-q.race.firstFinish<30+1/120+1e-8);
 assert(q.race.playerS<q.race.distance);
 assert.equal($('resultDistance').textContent,'DNF');assert.equal($('finished').hidden,false);
 assert.equal(q.pending,null);assert.equal($('submitRun').disabled,true);
 assert.equal(q.attempt.receipt.record.status,'skipped');assert.equal(q.attempt.receipt.ghost.status,'skipped');
 assert.equal(data.has(runsKey),false);assert.equal(data.has(ghostKey),false);
 t.diagnostic(JSON.stringify({frames,steps,...q.race,note:$('resultNote').textContent,receiptNote:q.attempt.note}));
 const reason='本局未能在倒计时结束前完赛，可以再挑战一次。';
 assert.equal(q.race.dnfReason,reason);
 assert.equal(q.attempt.note,reason);
 assert.equal($('resultNote').textContent,reason+' 成绩本次不保存；幽灵本次不保存。');
 const finalNote=$('resultNote').textContent;q.finish();assert.equal($('resultNote').textContent,finalNote);

 // Non-countdown DNF without raceDNFReason does not falsely blame the 30s countdown:
 q.complete(true);
 assert.equal(q.attempt.note,'本次未达完赛条件，可重新挑战。');
 assert.equal($('resultNote').textContent,'本次未达完赛条件，可重新挑战。 成绩本次不保存；幽灵本次不保存。');

 // Explicit raceDNFReason is preserved verbatim in both attempt.note and #resultNote:
 q.complete(true,'偏离赛程判定未完赛，请返回赛道重新挑战。');
 assert.equal(q.attempt.note,'偏离赛程判定未完赛，请返回赛道重新挑战。');
 assert.equal($('resultNote').textContent,'偏离赛程判定未完赛，请返回赛道重新挑战。 成绩本次不保存；幽灵本次不保存。');

 // Next fresh race clears raceDNF and raceDNFReason:
 q.start();
 assert.equal(q.race.dnf,false);assert.equal(q.race.dnfReason,'');
 assert.deepEqual(e.errors,[]);
});

for(const model of ['road','legacy'])test(model+' actual completion: receipts, isolated retries, retained bad data and restart',async t=>{
 const e=await environment(model),{w,q,$,data,writes,failRead,failWrite,runsKey,ghostKey,seed}=e;
 t.after(()=>w.happyDOM.close());
 seed();data.set('star-rush-name','Legacy saved name');assert.notEqual(q.profileName,'Legacy saved name');q.complete();assert.equal(q.attempt.input.name,'Legacy saved name');assert.equal(JSON.parse(data.get(runsKey)).at(-1).name,'Legacy saved name');await q.localBoard();assert.match($('rankRows').textContent,/Legacy saved name/);
 for(const savedName of [null,'']){seed();if(savedName!==null)data.set('star-rush-name',savedName);q.complete();assert.equal(q.attempt.input.name,'本机车手');assert.equal(JSON.parse(data.get(runsKey)).at(-1).name,'本机车手')}
 seed();q.complete();assert.equal(q.state,'finished');assert.equal(q.attempt.receipt.record.status,'saved');assert.equal(q.attempt.receipt.ghost.status,'saved');assert.match($('resultNote').textContent,/成绩已保存至本浏览器；幽灵已保存至本浏览器/);assert.equal($('retryLocalSave').hidden,true);
 const id=q.attempt.input.run.id,first=JSON.stringify([...data]);q.finish();assert.equal(JSON.stringify([...data]),first);assert.equal(JSON.parse(data.get(runsKey)).filter(r=>r.id===id).length,1);
 if(model==='road'){assert.equal(q.pending,null);assert.equal($('submitRun').disabled,true);assert.equal(q.attempt.note,'公路记录不参与旧版街机在线榜单。')}
 await q.localBoard();assert.equal($('rankRows').children.length,2);assert.doesNotMatch($('rankStatus').textContent,/还没有成绩/);
 q.start();assert.equal(q.attempt,null);assert.equal(q.ghost.time,120);assert.equal(q.ghost.points[1][1],400);assert.equal($('retryLocalSave').hidden,true);

 for(const failed of [[runsKey],[ghostKey],[runsKey,ghostKey]]){
  seed();for(const key of failed)failWrite.add(key);q.complete();
  assert.equal($('retryLocalSave').hidden,false);assert.match($('resultNote').textContent,/未保存/);assert.equal($('resultNote').classList.contains('save-failed'),true);
  const snapshot=JSON.parse(JSON.stringify(q.attempt.input)),successfulWrites=Object.fromEntries([runsKey,ghostKey].map(k=>[k,writes.filter(x=>x===k).length]));
  q.mutateAfterFinish();failWrite.clear();$('retryLocalSave').focus();$('retryLocalSave').click();
  assert.equal($('retryLocalSave').hidden,true);assert.equal(w.document.activeElement,$('retryBtn'));assert.equal($('resultNote').classList.contains('save-failed'),false);
  assert.equal(JSON.parse(data.get(runsKey)).at(-1).name,snapshot.name);assert.deepEqual(JSON.parse(data.get(ghostKey)),snapshot.ghost);
  for(const key of [runsKey,ghostKey])assert.equal(writes.filter(x=>x===key).length,successfulWrites[key]+(failed.includes(key)?1:0),'only failed key is retried');
  const after=JSON.stringify([...data]);$('retryLocalSave').click();assert.equal(JSON.stringify([...data]),after);
 }
 seed();data.set(runsKey,'{broken');q.complete();assert.equal(data.get(runsKey),'{broken');assert.equal(q.attempt.receipt.record.status,'invalid-data');assert.equal($('retryLocalSave').hidden,true);assert.match($('resultNote').textContent,/现有数据异常，未覆盖/);await q.localBoard();assert.match($('rankStatus').textContent,/数据异常/);assert.equal($('rankRows').children.length,0);
 seed();data.set(ghostKey,'{broken');q.start();assert.equal(q.ghost,null);assert.match($('toastTitle').textContent,/幽灵不可用/);q.complete();assert.equal(data.get(ghostKey),'{broken');assert.equal(q.attempt.receipt.ghost.status,'invalid-data');assert.equal(q.attempt.receipt.record.status,'saved');assert.equal($('retryLocalSave').hidden,true);
 seed({...ghost,time:100,points:[[0,0,0,0,0],[90,4800,0,0,0]]});q.complete();assert.equal(q.attempt.receipt.ghost.status,'not-faster');assert.match($('resultNote').textContent,/幽灵保留原最佳/);assert.equal(writes.filter(k=>k===ghostKey).length,0);
 seed();q.complete(true);assert.equal(q.attempt.receipt.record.status,'skipped');assert.equal(q.attempt.receipt.ghost.status,'skipped');assert.doesNotMatch($('resultNote').textContent,/已保存/);assert.equal(writes.filter(k=>[runsKey,ghostKey].includes(k)).length,0);
 seed();failRead.add(runsKey);await q.localBoard();assert.match($('rankStatus').textContent,/无法读取/);q.complete();assert.equal($('retryLocalSave').hidden,false);failRead.clear();$('retryLocalSave').click();assert.equal(q.attempt.receipt.record.status,'saved');
 seed();e.setGetterFail(true);q.complete();assert.equal(q.attempt.receipt.record.status,'read-failed');assert.equal(q.attempt.receipt.ghost.status,'read-failed');e.setGetterFail(false);$('retryLocalSave').click();assert.equal(q.attempt.receipt.record.status,'saved');assert.equal(q.attempt.receipt.ghost.status,'saved');
 seed();failWrite.add(runsKey);q.complete();q.start();const before=writes.length;failWrite.clear();$('retryLocalSave').click();assert.equal(writes.length,before);assert.equal(q.attempt,null);assert.equal(q.state,'countdown');
 assert.equal(data.get('star-rush-runs-road-v1'),'old-v1-untouched');assert.equal(data.get(model==='road'?'star-rush-runs-reborn':'star-rush-runs-road-v2'),'other-profile-untouched');
 if(model==='legacy'){seed();failWrite.add(runsKey);q.complete();await $('submitRun').onclick();assert.match($('uploadStatus').textContent,/未能上传/);assert.doesNotMatch($('uploadStatus').textContent,/保存/);assert.match($('resultNote').textContent,/成绩未保存/);failWrite.clear();$('retryLocalSave').click();assert.match($('resultNote').textContent,/成绩已保存至本浏览器/);assert.doesNotMatch($('uploadStatus').textContent,/保存/)}
 if(model==='legacy'){
  // A local retry can succeed while an upload awaits; keep one authoritative receipt,
  // and never let a prior result's late response write into the next run.
  seed();failWrite.add(runsKey);q.complete();let rejectUpload;
  w.fetch=()=>new Promise((resolve,reject)=>{rejectUpload=reject});
  let uploading=$('submitRun').onclick();failWrite.clear();$('retryLocalSave').click();rejectUpload(Error('offline'));await uploading;
  assert.doesNotMatch($('uploadStatus').textContent,/保存/);assert.match($('resultNote').textContent,/成绩已保存至本浏览器/);
  uploading=$('submitRun').onclick();q.start();const nextStatus=$('uploadStatus').textContent;rejectUpload(Error('late failure'));await uploading;
  assert.equal($('uploadStatus').textContent,nextStatus);assert.equal(q.state,'countdown');
 }
 assert.deepEqual(e.errors,[]);
});

// Source/cascade contract only; happy-dom does not emulate this media cascade
// or establish pixel layout. Real short-screen scroll/visibility is browser QA.
test('result receipt has a specific visible rule independent of compact intro hiding',async()=>{
 const shell=readFileSync('game-shell.html','utf8'),w=new Window({url:'https://save.test/'});
 try{
  w.document.write(shell.replace('<!--GAME_SCRIPT-->',''));
  assert.match(shell,/@media\(max-height:680px\)[^@]*\.intro\{display:none\}/);
  assert.match(shell,/#finished #resultNote\{display:block;margin:0 0 12px\}/);
  assert.match(shell,/#finished #resultNote\.save-failed\{border-left:3px solid var\(--pink\)/);
  assert.match(shell,/#finished\{overflow:auto;align-items:flex-start\}/);
  assert.match(shell,/#finished \.panel\{margin:auto 0\}/);
  assert.equal(w.document.getElementById('resultNote').getAttribute('role'),'status');
  assert.equal(w.document.getElementById('retryLocalSave').className,'secondary');
  const panel=w.document.querySelector('#finished .panel'),note=w.document.getElementById('resultNote'),retry=w.document.getElementById('retryLocalSave');
  assert.equal(w.document.querySelectorAll('#resultNote').length,1);assert.equal(w.document.querySelectorAll('#retryLocalSave').length,1);
  assert.equal(panel.querySelector('.hero-title').nextElementSibling,note);assert.equal(note.nextElementSibling,retry);assert.equal(retry.nextElementSibling,panel.querySelector('.results'));
  for(const id of ['resultGrid','racerName','submitRun','retryBtn','newRouteBtn'])assert(panel.contains(w.document.getElementById(id)),id+' remains in scrollable result panel');
 }finally{await w.happyDOM.close()}
});

for(const model of ['road','legacy'])test(model+' RunOrigin isolation: full demo, countdown/mid-race takeover, replay, programmatic demo and subsequent player run',async t=>{
 const e=await environment(model),{w,q,$,data,writes,runsKey,ghostKey,seed}=e;
 t.after(()=>w.happyDOM.close());
 const distKey=model==='road'?'star-rush-best-distance-road-v2':'star-rush-best-distance';
 const scoreKey=model==='road'?'star-rush-best-score-road-v2':'star-rush-best-score';
 let frameNo=0,uploads=0;
 w.fetch=async url=>{if(String(url).includes('/api/leaderboard')){uploads++;return new Response('{}',{status:200})}throw Error('offline')};
 const stepFrames=n=>{for(let i=0;i<n;i++)q.frame(++frameNo*1000/60,1/60,false)};
 const pressKey=code=>{
  w.dispatchEvent(new w.KeyboardEvent('keydown',{code,bubbles:true}));
  w.dispatchEvent(new w.KeyboardEvent('keyup',{code,bubbles:true}));
 };
 const prepareSeeded=()=>{
  seed();data.set(distKey,'100');data.set(scoreKey,'200');writes.length=0;uploads=0;
  $('eventType').value='timeTrial';$('eventType').onchange({target:$('eventType')});
  return {beforeData:JSON.stringify([...data]),beforeBests:JSON.parse(JSON.stringify(q.bests))};
 };
 const assertDemoIsolated=(snap,expectedOrigin='attract-demo',notePattern=/自动试驾/)=>{
  assert.equal(q.state,'finished');
  assert.equal(q.origin,expectedOrigin);
  assert.equal(q.ghostCount,0,'non-player run must not retain sampled ghost points');
  assert.equal(q.attempt.input.origin,expectedOrigin);
  assert.equal(q.attempt.input.ghost,null);
  assert.deepEqual(JSON.parse(JSON.stringify(q.attempt.receipt)),{record:{ok:true,status:'skipped'},ghost:{ok:true,status:'skipped'}});
  assert.equal(q.pending,null);
  assert.equal($('submitRun').disabled,true);
  assert.equal($('retryLocalSave').hidden,true);
  assert.equal($('resultNote').classList.contains('save-failed'),false);
  assert.match($('resultNote').textContent,notePattern);
  assert.match($('resultNote').textContent,/成绩本次不保存；幽灵本次不保存。/);
  assert.deepEqual(JSON.parse(JSON.stringify(q.bests)),snap.beforeBests,'in-memory highScore/bestScore must not increase on non-player finish');
  assert.deepEqual(writes,[],'non-player finish must write zero localStorage keys');
  assert.equal(JSON.stringify([...data]),snap.beforeData,'stored runs, best ghost, distance and score remain byte-identical');
 };

 // 1. Full #demoBtn attract-demo run (faster than stored 140s best ghost)
 let snap=prepareSeeded();
 $('demoBtn').click();
 assert.equal(q.state,'countdown');assert.equal(q.demo,true);assert.equal(q.origin,'attract-demo');
 stepFrames(200);assert.equal(q.state,'running');
 stepFrames(30);assert.equal(q.ghostCount,0,'demo frames never sample ghostPoints');
 q.finishCurrent({time:75,score:8888});
 assertDemoIsolated(snap,'attract-demo',/自动试驾/);
 await $('submitRun').onclick();assert.equal(uploads,0);assert.deepEqual(writes,[]);

 // 2. Countdown takeover via keyboard keydown on Window (also exercises e.target?.closest null-safety)
 snap=prepareSeeded();
 $('demoBtn').click();
 assert.equal(q.state,'countdown');
 pressKey('ArrowLeft');
 assert.equal(q.demo,false,'countdown keydown releases demo autopilot');
 assert.equal(q.origin,'attract-demo','countdown takeover stays latched to attract-demo');
 stepFrames(200);assert.equal(q.state,'running');
 stepFrames(30);assert.equal(q.ghostCount,0);
 q.finishCurrent({time:78,score:7777});
 assertDemoIsolated(snap,'attract-demo',/自动试驾/);

 // 3. Mid-race takeover via WASD / arrow key after demo has already driven several frames
 snap=prepareSeeded();
 $('demoBtn').click();
 stepFrames(210);assert.equal(q.state,'running');assert.equal(q.demo,true);
 pressKey('KeyD');
 assert.equal(q.demo,false,'mid-race direction key takes over steering');
 assert.equal(q.origin,'attract-demo','mid-race takeover cannot launder session into player origin');
 stepFrames(40);assert.equal(q.ghostCount,0);
 q.finishCurrent({time:72,score:9999});
 assertDemoIsolated(snap,'attract-demo',/自动试驾/);

 // 4. Explicit 'replay' origin skips recording, purge any prior samples, and skips writes
 snap=prepareSeeded();
 $('startBtn').click();stepFrames(210);assert.equal(q.state,'running');assert.equal(q.origin,'player');
 stepFrames(20);assert(q.ghostCount>0,'ordinary player frames sample ghostPoints');
 q.origin='replay';stepFrames(10);
 assert.equal(q.ghostCount,0,'switching to replay purges ghostPoints and stops sampling');
 q.finishCurrent({time:68,score:9100});
 assertDemoIsolated(snap,'replay',/回放演示/);

 // 5. Programmatic demoDriving=true on any single frame latches attract-demo until reset/start/goHome
 snap=prepareSeeded();
 $('startBtn').click();stepFrames(210);stepFrames(20);assert(q.ghostCount>0);
 q.demo=true;q.updateDrivingAssists(1/60);q.demo=false;stepFrames(15);
 assert.equal(q.origin,'attract-demo','single demoDriving=true frame latches attract-demo');
 assert.equal(q.ghostCount,0,'latched attract-demo purges prior player ghostPoints');
 q.finishCurrent({time:64,score:9600});
 assertDemoIsolated(snap,'attract-demo',/自动试驾/);

 // 6. Subsequent real player runs after goHome(), reset() and start() restore normal persistence
 q.goHome();assert.equal(q.origin,'player');assert.equal(q.demo,false);
 q.demo=true;q.origin='attract-demo';q.reset(false);assert.equal(q.origin,'player');assert.equal(q.demo,false);
 $('startBtn').click();assert.equal(q.origin,'player');assert.equal(q.demo,false);
 stepFrames(210);assert.equal(q.state,'running');
 stepFrames(90);assert(q.ghostCount>10,'real player run samples ghostPoints');
 q.finishCurrent({time:96,score:6400});
 assert.equal(q.state,'finished');assert.equal(q.origin,'player');
 assert.equal(q.attempt.input.origin,'player');
 assert.equal(q.attempt.receipt.record.status,'saved');
 assert.equal(q.attempt.receipt.ghost.status,'saved');
 assert.equal(JSON.parse(data.get(runsKey)).length,2);
 assert.equal(JSON.parse(data.get(runsKey)).at(-1).timeMs,96000);
 assert.equal(JSON.parse(data.get(ghostKey)).time,96);
 assert(Number(data.get(distKey))>=1876,'real player finish updates best distance');
 assert.equal(Number(data.get(scoreKey)),6400,'real player finish updates best score');
 if(model==='legacy'){
  assert.ok(q.pending,'legacy real player run produces uploadable pendingRun');
  assert.equal($('submitRun').disabled,false);
 }else{
  assert.equal(q.pending,null);
  assert.equal($('submitRun').disabled,true);
 }
 assert.deepEqual(e.errors,[]);
});
