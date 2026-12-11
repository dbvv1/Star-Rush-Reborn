import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const isMainBuild=Boolean(process.argv[1]&&(import.meta.url===pathToFileURL(process.argv[1]).href||Boolean(process.env.STAR_RUSH_SIGNBOARD_VARIANT)));
import {build} from 'esbuild';
import {verifyFixedSource,readFixedSource} from './authoring/coast-street-placement/fixed-source-contract.mjs';
import {loadImpactAssets} from './impact-assets.mjs';
import {loadSkyAssets} from './sky-assets.mjs';
import {loadPbrCoastAssets,loadAaaMeshAssets} from './pbr-coast-assets.mjs';
import {loadDrivingAudioAssets} from './driving-audio-assets.mjs';
import {loadCoastAmbienceAssets} from './coast-ambience-assets.mjs';
import {loadSignboardStyles,selectedSignboardStyle,applySignboardStyle} from './signboard-assets.mjs';
const signboardStyle=selectedSignboardStyle(loadSignboardStyles(),process.env.STAR_RUSH_SIGNBOARD_VARIANT??'baseline');
const drivingModel=process.env.STAR_RUSH_DRIVING_MODEL??'road';
if(!['legacy','road'].includes(drivingModel))throw Error('Unknown driving model: '+drivingModel);
const coastFlow=process.env.STAR_RUSH_COAST_FLOW??'baseline';
if(drivingModel==='road'&&coastFlow!=='baseline')throw Error('Road driving must not be mixed with the historical coast-flow controls');
if(coastFlow!=='baseline')throw Error('Unknown coast corner flow: '+coastFlow);
const read=p=>readFileSync(p,'utf8');if(isMainBuild){mkdirSync('dist/server',{recursive:true});mkdirSync('dist/client',{recursive:true});mkdirSync('dist/.openai',{recursive:true});}
// Only the three decorative course cards use this narrow file route. Source
// PNGs/prompts stay in the repository; only selected WebPs enter the build.
export function loadCourseArtwork(directory='assets/course-art') {
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
 if(!manifest||Array.isArray(manifest)||typeof manifest!=='object')throw Error('Invalid course artwork manifest');
 const client={},assets={};
 for(const [track,entry] of Object.entries(manifest)) {
  const file=entry?.file;
  if(!['coast-reborn','sakura-reborn','academy-reborn'].includes(track)||typeof file!=='string'||! /^(coast|sakura|academy)-v[1-9][0-9]*\.webp$/.test(file))throw Error('Invalid course artwork entry: '+track);
  const bytes=readFileSync(join(directory,file));
  // Our RGB/Pillow recipe emits one simple VP8 image chunk. Check the
  // container and required image block, not only four-byte format markers.
  const chunk=bytes.toString('ascii',12,16),size=bytes.length>=20?bytes.readUInt32LE(16):0;
  const imageHeader=chunk==='VP8 '&&size>=10&&bytes.toString('hex',23,26)==='9d012a';
  if(bytes.length<30||bytes.length>180000||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'||bytes.readUInt32LE(4)+8!==bytes.length||size+20+(size%2)!==bytes.length||!imageHeader)throw Error('Invalid or oversized course artwork: '+file);
  const hash=createHash('sha256').update(bytes).digest('hex').slice(0,12),url='/assets/course-art/'+file.replace('.webp','.'+hash+'.webp');
  client[track]=url;assets[url]=bytes.toString('base64');
 }
 return {client,assets};
}
const courseArtwork=loadCourseArtwork();
const skyChoice=process.env.STAR_RUSH_SKY??'kenney';
if(!['baseline','kenney'].includes(skyChoice))throw Error('Unknown sky source: '+skyChoice);
const skyArtwork=skyChoice==='kenney'?loadSkyAssets():{client:null,assets:{}};
const pbrCoastArtwork=loadPbrCoastAssets();
Object.assign(courseArtwork.assets,skyArtwork.assets,pbrCoastArtwork.webpAssets);
if(isMainBuild){
rmSync('dist/client/assets/sky',{recursive:true,force:true,maxRetries:6,retryDelay:60});mkdirSync('dist/client/assets/sky',{recursive:true});
rmSync('dist/client/assets/pbr-coast',{recursive:true,force:true,maxRetries:6,retryDelay:60});mkdirSync('dist/client/assets/pbr-coast',{recursive:true});
rmSync('dist/client/assets/course-art',{recursive:true,force:true,maxRetries:6,retryDelay:60});mkdirSync('dist/client/assets/course-art',{recursive:true});
for(const [url,base64] of Object.entries(courseArtwork.assets))writeFileSync('dist/client'+url,Buffer.from(base64,'base64'));
for(const [url,base64] of Object.entries(pbrCoastArtwork.hdrAssets))writeFileSync('dist/client'+url,Buffer.from(base64,'base64'));
rmSync('dist/client/assets/s1',{recursive:true,force:true,maxRetries:6,retryDelay:60});
cpSync('assets/s1/runtime','dist/client/assets/s1',{recursive:true});
}
const coastAmbience=process.env.STAR_RUSH_COAST_AMBIENCE??'off';
if(coastAmbience!=='off')throw Error('Coast ambience candidate retired; sources retained for future listening review');
const impactArtwork=loadImpactAssets('assets/impact-audio',process.env.STAR_RUSH_RAIL_SOURCE??'kenney');
const drivingArtwork=loadDrivingAudioAssets('assets/driving-audio',process.env.STAR_RUSH_DRIVING_AUDIO??'procedural');
const coastAmbienceArtwork=loadCoastAmbienceAssets('assets/coast-ambience',coastAmbience);
Object.assign(impactArtwork.assets,drivingArtwork.assets,coastAmbienceArtwork.assets);
if(isMainBuild){
rmSync('dist/client/assets/impact-audio',{recursive:true,force:true,maxRetries:6,retryDelay:60});mkdirSync('dist/client/assets/impact-audio',{recursive:true});
for(const [url,base64] of Object.entries(impactArtwork.assets))writeFileSync('dist/client'+url,Buffer.from(base64,'base64'));
}
const houseAnchors=process.env.STAR_RUSH_CANVAS_HOUSE_ANCHORS??'off';
if(!['off','on'].includes(houseAnchors))throw Error('Unknown Canvas house anchor option: '+houseAnchors);
// Fail the build on source drift; decode only if the existing space candidate is used.
verifyFixedSource();
const coastStreetBase64=readFixedSource('street.glb').toString('base64');
const aaaMeshBase64=loadAaaMeshAssets().base64;
const engine=read('engine.js');
const intro=`import {createCoastStreetPlan,decodeCoastStreetSource} from './coast-street-runtime.mjs';\nimport {decodeAaaMeshPack} from './aaa-meshes-runtime.mjs';\nimport {createSideCandidates} from './side-candidates.mjs';\nimport {createCaptureRuntime,createCaptureController,readRendererInfo,exitCaptureUrl,CAPTURE_SIZE,captureOutput} from './capture-mode.mjs';\nimport {createLocalRaceSave,localRaceSaveMessage} from './local-race-save.mjs';\nimport {RoadVehicleModel} from './road-vehicle-core.js';\nimport {createRailImpactPlayer} from './impact-audio.js';\nimport {initializeRendering} from './render-init.js';\nimport {initCourseArt} from './course-art.js';\n(()=>{'use strict';let canvas=document.getElementById('scene');const error=document.getElementById('error'),loading=document.getElementById('loading');function fail(message){error.hidden=false;document.getElementById('error-text').textContent=message;loading.classList.add('done')}\n`;
const setup=(model,coastAmbience=false)=>`\nconst coastStreetSource=${model==='road'?`()=>decodeCoastStreetSource(${JSON.stringify(coastStreetBase64)})`:'null'};const aaaMeshSource=${model==='road'?`()=>decodeAaaMeshPack(${JSON.stringify(aaaMeshBase64)})`:'null'};const roadDriving=${model==='road'};const sideCandidates=createSideCandidates(window,roadDriving,RoadVehicleModel);let powerTiresCandidate=sideCandidates.power,coastalSpaceCandidate=sideCandidates.space;const coastIslandCandidate=sideCandidates.island;const drivingRevision=powerTiresCandidate?'road-v4':${JSON.stringify('road-v2')};const drivingAudioConfig=${JSON.stringify(drivingArtwork.client)};const coastAmbienceConfig=${JSON.stringify(model==='road'&&coastAmbience?coastAmbienceArtwork.client:{profile:'off',url:null})};const coastFlowCandidate=${model==='legacy'&&coastFlow==='candidate'};const railImpactUrls=${JSON.stringify(impactArtwork.client)};const softwareHouseAnchorsEnabled=${houseAnchors==='on'};\ntry{\nconst captureRuntime=createCaptureRuntime(window.location.search,window),gameClock=captureRuntime.clock,localStorage=captureRuntime.storage;\nif(captureRuntime.active&&!roadDriving)throw Error('Capture is supported only on the road entry');\nif(captureRuntime.active){window.__shot={ready:false,backend:null,shot:captureRuntime.options.shot,image:{...CAPTURE_SIZE}};canvas=document.createElement('canvas');canvas.width=CAPTURE_SIZE.width;canvas.height=CAPTURE_SIZE.height;}\nconst renderingOptions=${JSON.stringify(model==='road'?{shading:'lambert',hemisphereIntensity:.7,skyPanorama:skyArtwork.client}:{shading:'toon',hemisphereIntensity:2.2})};if(captureRuntime.active)renderingOptions.capture=true;else if(sideCandidates.autoQuality)Object.defineProperty(renderingOptions,'autoQuality',{value:true,configurable:true});if(coastIslandCandidate)Object.assign(renderingOptions,${JSON.stringify({shading:'standard',hemisphereIntensity:1.05,look:'coast-island-v1',...(skyChoice==='kenney'?{skyPanorama:pbrCoastArtwork.client.sky}:{}),pbrCoast:pbrCoastArtwork.client})});const rendering=initializeRendering(canvas,renderingOptions);canvas=rendering.canvas;sideCandidates.renderer(rendering.software?'canvas2d':'webgl2');\nlet threeBackend=rendering.threeBackend,software=rendering.software,softwareContext=rendering.softwareContext;\n`;
const files=['racer.js','circuit.js','assets/landscape/coastal-rocks.js','coastal-space.js','scenery.js','audio.js','vehicle-core.js','handling.js','race.js','ranking.js','music.js','network.js','race-features.js','ui.js','aaa-coast-world.js','capture-client.js'];
export function clientSource(tail='',model=drivingModel,coastAmbience=false){if(!['legacy','road'].includes(model))throw Error('Unknown client model');return intro+setup(model,coastAmbience)+read('software-renderer.js')+engine+'\n'+files.map(f=>(f==='scenery.js'?applySignboardStyle(read(f),signboardStyle):read(f)).replace("import {RoadVehicleModel} from './road-vehicle-core.js';",'').replace('export const VehicleModel','const VehicleModel')).join('\n')+'\ninitCourseArt(document,'+JSON.stringify(courseArtwork.client)+');'+tail+"\n}catch(e){console.error(e);if(new URLSearchParams(window.location.search).has('shot'))window.__shot={...window.__shot,pngDataUrl:undefined,ready:false,error:e.message};fail('游戏初始化异常：'+e.message)}\n})();"}
// Preserve shader string values while escaping multiline literals in generated JS.
// https://esbuild.github.io/api/#supported (template-literal)
export const clientSyntaxSupport=Object.freeze({'template-literal':false});
async function bundle(model,coastAmbience=false){const result=await build({stdin:{contents:clientSource('',model,coastAmbience),resolveDir:process.cwd(),loader:'js',sourcefile:'star-rush-'+model+'.js'},bundle:true,minify:true,target:'es2022',supported:clientSyntaxSupport,format:'iife',write:false,legalComments:'eof'});const aaaNotice=model==='road'?'\n/*! CarConcept 3D vehicle geometry: Copyright (c) 2024 Darmstadt Graphics Group GmbH (model & textures by Eric Chadwick), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); trademark logo nodes excluded. Poly Haven rock_09, rock_face_01, coastal_cliff_01, namaqualand_cliff_01, pine_sapling_small, shrub_02, shrub_03: CC0 1.0 Public Domain. */':'';return result.outputFiles[0].text+aaaNotice+'\n/*! Three.js license\n'+read('node_modules/three/LICENSE')+'*/\n';}
if(isMainBuild){
// Explicit arguments, not environment mutation / cached module re-imports.
const game=await bundle(drivingModel),roadGame=await bundle('road',true),legacyGame=drivingModel==='legacy'?game:await bundle('legacy');
const shell=coastFlow==='candidate'?read('game-shell.html').replace('桜と海、走り出そう。 / REBORN 01','同弯控制候选 · 非默认 / COAST FLOW').replace('或松开再按 W。','仅使用这两个主动喷射键；重新踩油门不会触发小喷。'):read('game-shell.html');
const page=shell.replace('<!--GAME_SCRIPT-->','<script src="/game.js?v='+(drivingModel==='road'?'road-v2':'reborn-1')+'"></script>');
const roadPage=read('game-shell.html').replace('<!--GAME_SCRIPT-->','<script src="/road/game.js?v=road-v2"></script>');
const legacyPage=shell.replace('<!--GAME_SCRIPT-->','<script src="/legacy/game.js?v=reborn-1"></script>');
writeFileSync('dist/index.html',page);writeFileSync('dist/client/game.js',game);
mkdirSync('dist/client/road',{recursive:true});writeFileSync('dist/client/road/index.html',roadPage);writeFileSync('dist/client/road/game.js',roadGame);
mkdirSync('dist/client/legacy',{recursive:true});writeFileSync('dist/client/legacy/index.html',legacyPage);writeFileSync('dist/client/legacy/game.js',legacyGame);
// Isolated playable side route: does not replace the road or legacy runtime.
execFileSync(process.execPath,['experiments/rapier-road-comparison/build.mjs'],{stdio:'inherit'});
mkdirSync('dist/client/rapier',{recursive:true});
const rapierFiles={};let rapierGzB64='';
for(const file of ['index.html','comparison.js','THIRD_PARTY_NOTICES.txt']){
 const content=read('experiments/rapier-road-comparison/dist/'+file);
 writeFileSync('dist/client/rapier/'+file,content);
 // comparison.js dominates the size: embed it gzip-compressed and stream-inflate on demand to stay inside the Worker size budget.
 if(file==='comparison.js')rapierGzB64=gzipSync(Buffer.from(content,'utf8'),{level:9}).toString('base64');
 else rapierFiles['/rapier/'+file]=content;
}
const rapierHandler=`const RAPIER_FILES=${JSON.stringify(rapierFiles)};const RAPIER_GZ_B64=${JSON.stringify(rapierGzB64)};let rapierGzBytes=null;
const serveRapier=request=>{const path=new URL(request.url).pathname;if(path==='/rapier')return new Response(null,{status:302,headers:{location:'/rapier/'}});const key=path==='/rapier/'?'/rapier/index.html':path;const compressed=key==='/rapier/comparison.js';if(!compressed&&!Object.hasOwn(RAPIER_FILES,key))return null;if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD'}});const headers={'content-type':key.endsWith('.html')?'text/html; charset=utf-8':key.endsWith('.js')?'text/javascript; charset=utf-8':'text/plain; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'};if(request.method==='HEAD')return new Response(null,{headers});if(!compressed)return new Response(RAPIER_FILES[key],{headers});if(!rapierGzBytes){const bin=atob(RAPIER_GZ_B64);rapierGzBytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)rapierGzBytes[i]=bin.charCodeAt(i);}return new Response(new Blob([rapierGzBytes]).stream().pipeThrough(new DecompressionStream('gzip')),{headers});};\n`;
const gameGzB64=gzipSync(Buffer.from(game,'utf8'),{level:9}).toString('base64');
const roadGameGzB64=roadGame===game?null:gzipSync(Buffer.from(roadGame,'utf8'),{level:9}).toString('base64');
const legacyGameGzB64=drivingModel==='legacy'?null:gzipSync(Buffer.from(legacyGame,'utf8'),{level:9}).toString('base64');
const gzJsHandler=`const jsGzCache=Object.create(null);const serveGzJs=(b64,slot,method)=>{const headers={'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache'};if(method==='HEAD')return new Response(null,{headers});if(!jsGzCache[slot]){const bin=atob(b64),arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);jsGzCache[slot]=arr;}return new Response(new Blob([jsGzCache[slot]]).stream().pipeThrough(new DecompressionStream('gzip')),{headers});};\n`;
const worker='const PAGE='+JSON.stringify(page)+';\nconst GAME_GZ_B64='+JSON.stringify(gameGzB64)+';\nconst ROAD_PAGE='+JSON.stringify(roadPage)+';\nconst ROAD_GAME_GZ_B64='+(roadGame===game?'GAME_GZ_B64':JSON.stringify(roadGameGzB64))+';\nconst LEGACY_PAGE='+JSON.stringify(legacyPage)+';\nconst LEGACY_GAME_GZ_B64='+(drivingModel==='legacy'?'GAME_GZ_B64':JSON.stringify(legacyGameGzB64))+';\nconst COURSE_ARTWORK='+JSON.stringify(courseArtwork.assets)+';\nconst PBR_HDR_ARTWORK='+JSON.stringify(pbrCoastArtwork.hdrAssets)+';\nconst IMPACT_AUDIO='+JSON.stringify(impactArtwork.assets)+';\n'+gzJsHandler+rapierHandler+read('worker/rooms.js')+'\n'+read('worker/api.js').replace('async fetch(request,env){','async fetch(request,env){const side=serveRapier(request);if(side)return side;');writeFileSync('dist/server/index.js',worker);writeFileSync('worker/index.js',worker);cpSync('.openai/hosting.json','dist/.openai/hosting.json');cpSync('drizzle','dist/drizzle',{recursive:true});console.log('Reborn built: '+Math.round(game.length/1024)+' KB client ('+Math.round(Buffer.byteLength(worker,'utf8')/1024)+' KB worker), '+Object.keys(courseArtwork.client).length+' course illustrations');

}
