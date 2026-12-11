import * as THREE from 'three';
import {createSkyPanorama} from './sky-panorama.js';
import {createS1CoastLayer} from './s1-coast-layer.mjs';
// `scene=coast-island-v1` backend: multi-tier (high/medium/low) Physical PBR + 32-bit Radiance .hdr PMREM IBL
// + ACES Filmic tone mapping + world-anchored static InstancedMesh caching + Lambert/contact-shadow low path.
export function createIslandThreeBackend(canvas,{shading='standard',hemisphereIntensity=1.05,skyPanorama=null,pbrCoast=null,capture=false,makeQualityGovernor=null}={}){
 if(!['toon','lambert','standard'].includes(shading))throw new Error('Unknown shading model: '+shading);
 if(!Number.isFinite(hemisphereIntensity)||hemisphereIntensity<0)throw new Error('Invalid hemisphere intensity');
 let renderer,phase='context';
 try{
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'high-performance',...(capture?{preserveDrawingBuffer:true}:{})});
  if(!context)throw new Error('WebGL2 context unavailable');
  phase='renderer';renderer=new THREE.WebGLRenderer({canvas,context,antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:capture});
 }catch(e){console.warn('[Star Rush WebGL] '+phase+' initialization failed; returning null for fallback handling:',e?.message||String(e));return null}
 const useAaaPbr=Boolean(pbrCoast&&shading==='standard');
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=useAaaPbr?THREE.ACESFilmicToneMapping:THREE.NeutralToneMapping;
 renderer.toneMappingExposure=useAaaPbr?1.04:1.03;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.setPixelRatio(capture?1:Math.min(devicePixelRatio||1,1.5));
 const scene=new THREE.Scene();scene.fog=new THREE.Fog(useAaaPbr?'#cbe0f2':'#cfe2ef',useAaaPbr?380:150,useAaaPbr?1320:560);
 function gradientEnvironment(){
  if(typeof document==='undefined')return null;
  try{
   const surface=document.createElement('canvas');surface.width=128;surface.height=64;
   const ctx=surface.getContext('2d');if(!ctx)return null;
   const gradient=ctx.createLinearGradient(0,0,0,64);
   if(useAaaPbr){
    gradient.addColorStop(0,'#2e5f96');gradient.addColorStop(.34,'#7da5c8');gradient.addColorStop(.49,'#ffd9a0');gradient.addColorStop(.58,'#d49b5e');gradient.addColorStop(1,'#1e242b');
   }else{
    gradient.addColorStop(0,'#5ea9df');gradient.addColorStop(.34,'#a9dcf6');gradient.addColorStop(.52,'#fff3df');gradient.addColorStop(.64,'#efd6ad');gradient.addColorStop(1,'#7f9274');
   }
   ctx.fillStyle=gradient;ctx.fillRect(0,0,128,64);
   const glow=ctx.createRadialGradient(30,27,2,30,27,25);
   glow.addColorStop(0,'rgba(255,238,195,.98)');glow.addColorStop(1,'rgba(255,238,195,0)');
   ctx.fillStyle=glow;ctx.fillRect(0,0,128,64);
   const texture=new THREE.CanvasTexture(surface);texture.mapping=THREE.EquirectangularReflectionMapping;texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;return texture;
  }catch{return null}
 }
 const fallbackEnvironment=gradientEnvironment();
 let activeEnvironment=fallbackEnvironment,pmremTarget=null;
 if(activeEnvironment){scene.environment=activeEnvironment;scene.environmentIntensity=.45;}
 const camera=new THREE.PerspectiveCamera(62,1,.4,useAaaPbr?3800:850);
 const hemi=new THREE.HemisphereLight(useAaaPbr?'#eed9bf':'#dff1ff',useAaaPbr?'#6b5037':'#e3c79b',useAaaPbr?hemisphereIntensity*.27:hemisphereIntensity);
 const sun=new THREE.DirectionalLight(useAaaPbr?'#ffe1ab':'#fff3df',useAaaPbr?4.85:(shading==='standard'?2.45:2.4));
 sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-36,right:36,top:26,bottom:-26,near:2,far:165});sun.shadow.camera.updateProjectionMatrix();sun.shadow.bias=-.00025;sun.shadow.normalBias=.035;sun.shadow.radius=2.6;sun.position.set(-30,60,25);
 scene.add(hemi,sun,sun.target);
 const tones=shading==='toon'?new THREE.DataTexture(new Uint8Array([95,145,195,245]),4,1,THREE.RedFormat):null;if(tones){tones.minFilter=THREE.NearestFilter;tones.magFilter=THREE.NearestFilter;tones.needsUpdate=true;}
 const batches=new Map(),materials=new Map(),geometries=new Map(),groupPool=new Map(),activeGroups=[];
 const stripeTextures=new Map(),pbrTextures=new Map(),ownedTextures=[],seaMaterials=[];
 const worldOriginU={value:new THREE.Vector3()},seaTimeU={value:0},seaFogColorU={value:new THREE.Color('#6899c4')},seaFogRangeU={value:new THREE.Vector2(880,3200)};
 const shoreSdfU={value:null},shoreHasSdfU={value:0},shoreBoundsU={value:new THREE.Vector4(-465,345,-365,253)};
 let pbrDisposed=false,pbrLoaded=false,pbrPrewarmed=false,lastQuality='';
 const lightForward=new THREE.Vector3(),lightLeft=new THREE.Vector3(),worldUp=new THREE.Vector3(0,1,0),lookTarget=new THREE.Vector3(),lastShadowPos=new THREE.Vector3(Infinity,Infinity,Infinity);
 let sphereCap=64,sphereCx=new Float64Array(sphereCap),sphereCy=new Float64Array(sphereCap),sphereCz=new Float64Array(sphereCap),sphereR=new Float64Array(sphereCap);

 function parseRadianceHdrToEquirectTexture(buffer,expectedW,expectedH){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<32)return null;
  const bytes=new Uint8Array(buffer);
  if(bytes[0]!==35||bytes[1]!==63)return null;
  let pos=0,sep=-1;
  for(let i=0;i+1<bytes.length&&i<1024;i++){
   if(bytes[i]===10&&bytes[i+1]===10){sep=i+2;break;}
  }
  if(sep<0)return null;
  let le=sep;
  while(le<bytes.length&&bytes[le]!==10)le++;
  if(le>=bytes.length)return null;
  let resLine='';
  for(let i=sep;i<le;i++)resLine+=String.fromCharCode(bytes[i]);
  const resParts=resLine.trim().split(/\s+/);
  if(resParts.length!==4||resParts[0]!=='-Y'||resParts[2]!=='+X')return null;
  const h=Number(resParts[1])|0,w=Number(resParts[3])|0;
  if(w<=0||h<=0||(expectedW&&w!==expectedW)||(expectedH&&h!==expectedH))return null;
  pos=le+1;
  const scan=new Uint8Array(4*w);
  const toHalf=THREE.DataUtils?.toHalfFloat;
  const useHalf=typeof toHalf==='function';
  const dst=useHalf?new Uint16Array(w*h*4):new Float32Array(w*h*4);
  const halfOne=useHalf?toHalf(1):1;
  let out=0;
  for(let y=0;y<h;y++){
   if(pos+4>bytes.length||bytes[pos]!==2||bytes[pos+1]!==2||((bytes[pos+2]<<8)|bytes[pos+3])!==w)return null;
   pos+=4;
   let ptr=0;
   while(ptr<4*w){
    if(pos>=bytes.length)return null;
    const cnt=bytes[pos++];
    if(cnt>128){
     const run=cnt-128;
     if(pos>=bytes.length||ptr+run>4*w)return null;
     const val=bytes[pos++];
     scan.fill(val,ptr,ptr+run);
     ptr+=run;
    }else{
     if(cnt===0||pos+cnt>bytes.length||ptr+cnt>4*w)return null;
     scan.set(bytes.subarray(pos,pos+cnt),ptr);
     ptr+=cnt;pos+=cnt;
    }
   }
   for(let x=0;x<w;x++){
    const e=scan[x+3*w];
    if(e>0){
     const scale=Math.pow(2,e-128)/255;
     const r=Math.min(65504,scan[x]*scale),g=Math.min(65504,scan[x+w]*scale),b=Math.min(65504,scan[x+2*w]*scale);
     if(useHalf){dst[out]=toHalf(r);dst[out+1]=toHalf(g);dst[out+2]=toHalf(b);dst[out+3]=halfOne;}
     else{dst[out]=r;dst[out+1]=g;dst[out+2]=b;dst[out+3]=1;}
    }else{
     dst[out]=0;dst[out+1]=0;dst[out+2]=0;dst[out+3]=halfOne;
    }
    out+=4;
   }
  }
  const hdrTex=new THREE.DataTexture(dst,w,h,THREE.RGBAFormat,useHalf?THREE.HalfFloatType:THREE.FloatType);
  hdrTex.colorSpace=THREE.LinearSRGBColorSpace||THREE.NoColorSpace;
  hdrTex.mapping=THREE.EquirectangularReflectionMapping;
  hdrTex.minFilter=THREE.LinearFilter;
  hdrTex.magFilter=THREE.LinearFilter;
  hdrTex.generateMipmaps=false;
  hdrTex.flipY=true;
  hdrTex.wrapS=THREE.RepeatWrapping;hdrTex.wrapT=THREE.ClampToEdgeWrapping;
  hdrTex.needsUpdate=true;
  return hdrTex;
 }

 const pbrReady=(()=>{
  if(!useAaaPbr||!pbrCoast?.materials)return Promise.resolve({status:'disabled'});
  const loader=new THREE.TextureLoader();
  const tasks=[];
  const loadMap=(key,url,isSrgb)=>new Promise(resolve=>{
   if(typeof url!=='string'){resolve(false);return;}
   let tex;
   tex=loader.load(url,loaded=>{
    if(pbrDisposed){loaded.dispose?.();resolve(false);return;}
    loaded.colorSpace=isSrgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
    loaded.wrapS=THREE.RepeatWrapping;loaded.wrapT=THREE.RepeatWrapping;
    loaded.anisotropy=Math.min(16,renderer.capabilities?.getMaxAnisotropy?.()||8);loaded.needsUpdate=true;
    pbrTextures.set(key,loaded);ownedTextures.push(loaded);
    resolve(true);
   },undefined,()=>{tex?.dispose?.();resolve(false);});
  });
  for(const [matName,pack] of Object.entries(pbrCoast.materials)){
   tasks.push(loadMap(matName+':albedo',pack.albedo,true));
   tasks.push(loadMap(matName+':normal',pack.normal,false));
   tasks.push(loadMap(matName+':orm',pack.orm,false));
  }
  if(pbrCoast.waterNormal)tasks.push(loadMap('water:normal',pbrCoast.waterNormal,false));
  if(pbrCoast.hdri?.url&&typeof fetch==='function'){
   tasks.push(
    fetch(pbrCoast.hdri.url)
     .then(res=>(res&&res.ok?res.arrayBuffer():null))
     .then(buf=>{
      if(pbrDisposed||!buf)return false;
      const hdrEquirect=parseRadianceHdrToEquirectTexture(buf,pbrCoast.hdri.width,pbrCoast.hdri.height);
      if(!hdrEquirect)return false;
      let envTex=hdrEquirect;
      if(typeof THREE.PMREMGenerator==='function'){
       try{
        const pmrem=new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader?.();
        pmremTarget=pmrem.fromEquirectangular(hdrEquirect);
        pmrem.dispose();
        hdrEquirect.dispose();
        envTex=pmremTarget.texture;
       }catch{ownedTextures.push(hdrEquirect);}
      }else ownedTextures.push(hdrEquirect);
      activeEnvironment=envTex;
      if(lastQuality!=='low')scene.environment=activeEnvironment;
      return true;
     })
     .catch(()=>false)
   );
  }
  return Promise.all(tasks).then(results=>{
   if(!pbrDisposed&&results.some(Boolean)){
    pbrLoaded=true;
    for(const mat of materials.values())mat.dispose?.();
    materials.clear();seaMaterials.length=0;
   }
   return {status:results.every(Boolean)?'ready':'fallback'};
  });
 })();

 function updateBatchSphere(batch,count){
  const gs=batch.geometry.boundingSphere||(batch.geometry.computeBoundingSphere(),batch.geometry.boundingSphere);
  if(batch.boundingSphere===null)batch.boundingSphere=new THREE.Sphere();
  if(count<=0){batch.boundingSphere.center.set(0,0,0);batch.boundingSphere.radius=0;return;}
  const gx=gs.center.x,gy=gs.center.y,gz=gs.center.z,gr=gs.radius,arr=batch.instanceMatrix.array;
  if(count===1){
   const cx=arr[0]*gx+arr[4]*gy+arr[8]*gz+arr[12],cy=arr[1]*gx+arr[5]*gy+arr[9]*gz+arr[13],cz=arr[2]*gx+arr[6]*gy+arr[10]*gz+arr[14];
   const sx2=arr[0]*arr[0]+arr[1]*arr[1]+arr[2]*arr[2],sy2=arr[4]*arr[4]+arr[5]*arr[5]+arr[6]*arr[6],sz2=arr[8]*arr[8]+arr[9]*arr[9]+arr[10]*arr[10];
   batch.boundingSphere.center.set(cx,cy,cz);batch.boundingSphere.radius=gr*Math.sqrt(Math.max(sx2,sy2,sz2));return;
  }
  if(count>sphereCap){sphereCap=Math.max(count,sphereCap*2);sphereCx=new Float64Array(sphereCap);sphereCy=new Float64Array(sphereCap);sphereCz=new Float64Array(sphereCap);sphereR=new Float64Array(sphereCap);}
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(let i=0,o=0;i<count;i++,o+=16){
   const cx=arr[o]*gx+arr[o+4]*gy+arr[o+8]*gz+arr[o+12],cy=arr[o+1]*gx+arr[o+5]*gy+arr[o+9]*gz+arr[o+13],cz=arr[o+2]*gx+arr[o+6]*gy+arr[o+10]*gz+arr[o+14];
   const sx2=arr[o]*arr[o]+arr[o+1]*arr[o+1]+arr[o+2]*arr[o+2],sy2=arr[o+4]*arr[o+4]+arr[o+5]*arr[o+5]+arr[o+6]*arr[o+6],sz2=arr[o+8]*arr[o+8]+arr[o+9]*arr[o+9]+arr[o+10]*arr[o+10];
   const r=gr*Math.sqrt(Math.max(sx2,sy2,sz2));
   sphereCx[i]=cx;sphereCy[i]=cy;sphereCz[i]=cz;sphereR[i]=r;
   if(cx-r<minX)minX=cx-r;if(cx+r>maxX)maxX=cx+r;
   if(cy-r<minY)minY=cy-r;if(cy+r>maxY)maxY=cy+r;
   if(cz-r<minZ)minZ=cz-r;if(cz+r>maxZ)maxZ=cz+r;
  }
  const mx=(minX+maxX)*.5,my=(minY+maxY)*.5,mz=(minZ+maxZ)*.5;let radius=0;
  for(let i=0;i<count;i++){const dx=sphereCx[i]-mx,dy=sphereCy[i]-my,dz=sphereCz[i]-mz,d=Math.hypot(dx,dy,dz)+sphereR[i];if(d>radius)radius=d;}
  batch.boundingSphere.center.set(mx,my,mz);batch.boundingSphere.radius=radius;
 }

 function stripeTexture(mesh){
  if(!mesh.stripeTexture)return null;
  const key=mesh.stripeTexture.join('|')+'|'+(mesh.stripePattern||'vertical');if(stripeTextures.has(key))return stripeTextures.get(key);
  if(typeof document==='undefined'){stripeTextures.set(key,null);return null}
  try{
   const surface=document.createElement('canvas');surface.width=256;surface.height=64;
   const ctx=surface.getContext('2d');if(!ctx)throw Error('2d unavailable');
   ctx.fillStyle=mesh.stripeTexture[0];ctx.fillRect(0,0,256,64);
   ctx.fillStyle=mesh.stripeTexture[1];
   if(mesh.stripePattern==='diagonal'){
    ctx.save();ctx.translate(0,32);ctx.rotate(-Math.PI/4);
    for(let i=-5;i<10;i++)ctx.fillRect(i*54-12,-96,27,192);
    ctx.restore();
   }else for(let i=0;i<4;i++)ctx.fillRect(i*64,0,32,64);
   const texture=new THREE.CanvasTexture(surface);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=THREE.RepeatWrapping;texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=4;texture.needsUpdate=true;
   stripeTextures.set(key,texture);return texture;
  }catch{stripeTextures.set(key,null);return null}
 }

 function foamTexture(mesh){
  if(!mesh.foamTexture)return null;
  const key='foam'+(mesh.foamVariant||'');if(stripeTextures.has(key))return stripeTextures.get(key);
  if(typeof document==='undefined'){stripeTextures.set(key,null);return null}
  try{
   const surface=document.createElement('canvas');surface.width=256;surface.height=256;
   const ctx=surface.getContext('2d');if(!ctx)throw Error('2d unavailable');
   ctx.clearRect(0,0,256,256);ctx.lineCap='round';ctx.strokeStyle='#f7ffff';
   const arcs=[[-24,188,142,192,86],[36,142,178,118,58],[126,226,244,198,74],[188,86,318,116,64],[-38,64,88,40,52],[172,232,282,244,44]];
   for(let i=0;i<arcs.length;i++){const [x0,y0,x1,y1,r]=arcs[i];ctx.globalAlpha=i%3===0?.78:.5;ctx.lineWidth=i%2===0?15:10;ctx.beginPath();ctx.moveTo(x0,y0);ctx.quadraticCurveTo((x0+x1)*.5,y0-r,x1,y1);ctx.stroke()}
   ctx.globalAlpha=.34;ctx.lineWidth=5;for(let i=0;i<4;i++){const x=24+i*64;ctx.beginPath();ctx.moveTo(x,250);ctx.quadraticCurveTo(x+22,216,x+46,250);ctx.stroke()}
   const texture=new THREE.CanvasTexture(surface);texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=THREE.RepeatWrapping;texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=4;texture.needsUpdate=true;
   stripeTextures.set(key,texture);return texture;
  }catch{stripeTextures.set(key,null);return null}
 }

 function roadSurfaceY(list,kx,ky,kz){
  let bestY=Infinity;
  for(let r=0;r<list.length;r++){
   const rd=list[r],rm=rd.mesh;
   if(rm.role!=='road')continue;
   const t=rd.m,tx=t[12],ty=t[13],tz=t[14],cdx=tx-kx,cdz=tz-kz;
   if(cdx*cdx+cdz*cdz>3136)continue;
   const data=rm.sourceData,idx=rm.sourceIndices;
   for(let j=0;j+2<idx.length;j+=3){
    const a=idx[j]*10,b=idx[j+1]*10,c=idx[j+2]*10;
    if(data[a+4]+data[b+4]+data[c+4]<2.1)continue;
    const ax=tx+data[a],az=tz+data[a+2],bx=tx+data[b],bz=tz+data[b+2],cx=tx+data[c],cz=tz+data[c+2];
    if(kx<Math.min(ax,bx,cx)-.08||kx>Math.max(ax,bx,cx)+.08||kz<Math.min(az,bz,cz)-.08||kz>Math.max(az,bz,cz)+.08)continue;
    const det=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
    if(Math.abs(det)<1e-6)continue;
    const u=((bz-cz)*(kx-cx)+(cx-bx)*(kz-cz))/det,v=((cz-az)*(kx-cx)+(ax-cx)*(kz-cz))/det,w=1-u-v;
    if(u<-.03||v<-.03||w<-.03)continue;
    const ry=ty+u*data[a+1]+v*data[b+1]+w*data[c+1];
    if(ry<=ky+.25&&ry<bestY)bestY=ry;
   }
  }
  return bestY<Infinity?bestY:ky;
 }

 function meshRoughness(mesh){
  if(Number.isFinite(mesh.roughness))return mesh.roughness;
  if(!Number.isFinite(mesh.autoRoughness)){let sum=0,count=0;for(let i=9;i<mesh.sourceData.length;i+=10){sum+=mesh.sourceData[i];count++}mesh.autoRoughness=Math.min(.92,Math.max(.42,1-(sum/(count||1))*2.1))}
  return mesh.autoRoughness;
 }

 function getMaterial(tierShading,sample,opacity){
  if(sample.unlit){
   const materialKey='unlit|'+opacity;
   let material=materials.get(materialKey);
   if(!material){
    material=new THREE.MeshBasicMaterial({vertexColors:true,transparent:opacity<1,opacity,depthWrite:opacity>=1});
    materials.set(materialKey,material);
   }
   return material;
  }
  const roughness=meshRoughness(sample),foam=Boolean(sample.foamTexture),pbrRole=sample.pbrRole||'';
  const special=sample.stripeTexture?sample.stripeTexture.join('|')+'|'+(sample.stripePattern||'vertical'):foam?'waves'+(sample.foamVariant||''):pbrRole;
  const materialKey=tierShading+'|'+opacity+'|'+(tierShading==='standard'?roughness.toFixed(2):'d')+'|'+special+'|'+(pbrLoaded?1:0);
  let material=materials.get(materialKey);
  if(!material){
   const params={vertexColors:true,transparent:opacity<1,opacity,depthWrite:opacity>=1};
   const map=sample.stripeTexture?stripeTexture(sample):foam?foamTexture(sample):null;
   if(map)params.map=map;
   if(foam){params.transparent=true;params.alphaTest=.025;params.depthWrite=false;}
   if(tierShading==='standard'){
    if(pbrRole==='carpaint'&&typeof THREE.MeshPhysicalMaterial==='function'){
     material=new THREE.MeshPhysicalMaterial({...params,metalness:.54,roughness:.17,clearcoat:1.0,clearcoatRoughness:.016,ior:1.68,reflectivity:1.0,specularIntensity:1.42,envMapIntensity:2.80});
    }else if(pbrRole==='carglass'&&typeof THREE.MeshPhysicalMaterial==='function'){
     material=new THREE.MeshPhysicalMaterial({...params,metalness:.18,roughness:.016,clearcoat:1.0,clearcoatRoughness:.008,ior:2.15,reflectivity:1.0,specularIntensity:2.35,specularColor:new THREE.Color('#e4f2ff'),envMapIntensity:4.20});
     material.customProgramCacheKey=()=>'aaa-carglass-v3';
     material.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader
       .replace('#include <common>','#include <common>\nvarying vec3 vGlassWorldPos;\nvarying vec3 vGlassWorldNorm;')
       .replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvec4 gWp=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\ngWp=instanceMatrix*gWp;\n#endif\ngWp=modelMatrix*gWp;\nvGlassWorldPos=gWp.xyz;\nvec3 gWn=objectNormal;\n#ifdef USE_INSTANCING\ngWn=mat3(instanceMatrix)*gWn;\n#endif\nvGlassWorldNorm=normalize(mat3(modelMatrix)*gWn);');
      shader.fragmentShader=shader.fragmentShader
       .replace('#include <common>','#include <common>\nvarying vec3 vGlassWorldPos;\nvarying vec3 vGlassWorldNorm;')
       .replace('#include <dithering_fragment>','vec3 gN=normalize(vGlassWorldNorm);\nvec3 gV=normalize(cameraPosition-vGlassWorldPos);\nvec3 gR=reflect(-gV,gN);\nfloat gNdotV=clamp(dot(gN,gV),0.0,1.0);\nfloat gFres=0.10+0.82*pow(1.0-gNdotV,2.8);\nvec3 gSunDir=normalize(vec3(-0.2214,0.2120,-0.9519));\nfloat gSunAlign=pow(max(dot(gR,gSunDir),0.0),5.0);\nvec3 gSkyCol=mix(vec3(0.46,0.56,0.72),vec3(0.14,0.34,0.64),clamp(gR.y*1.3,0.0,1.0));\ngSkyCol=mix(gSkyCol,vec3(1.02,0.76,0.44),clamp((1.0-abs(gR.y))*0.52+gSunAlign*0.86,0.0,1.0));\nfloat gSpec=pow(max(dot(gN,normalize(gV+gSunDir)),0.0),88.0);\ngl_FragColor.rgb=mix(gl_FragColor.rgb,gSkyCol*0.86,gFres*0.66)+vec3(1.0,0.88,0.68)*gSpec*1.20;\n#include <dithering_fragment>');
     };
    }else if(pbrRole==='carcarbon'&&typeof THREE.MeshPhysicalMaterial==='function'){
     material=new THREE.MeshPhysicalMaterial({...params,metalness:.30,roughness:.22,clearcoat:.82,clearcoatRoughness:.06,envMapIntensity:2.05});
    }else if(pbrRole==='caralloy'){
     material=typeof THREE.MeshPhysicalMaterial==='function'
      ?new THREE.MeshPhysicalMaterial({...params,metalness:.88,roughness:.12,clearcoat:.72,clearcoatRoughness:.035,envMapIntensity:3.35})
      :new THREE.MeshStandardMaterial({...params,metalness:.86,roughness:.15,envMapIntensity:2.45});
    }else if(pbrRole==='cartire'){
     material=new THREE.MeshStandardMaterial({...params,metalness:.03,roughness:.66,envMapIntensity:.50});
    }else if(pbrRole==='carlamp'){
     material=new THREE.MeshStandardMaterial({...params,metalness:.08,roughness:.06,envMapIntensity:1.45});
     material.customProgramCacheKey=()=>'aaa-carlamp-v1';
     material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace(
       '#include <emissivemap_fragment>',
       '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*4.4;'
      );
     };
    }else if(pbrRole==='carrotor'){
     material=typeof THREE.MeshPhysicalMaterial==='function'
      ?new THREE.MeshPhysicalMaterial({...params,metalness:.86,roughness:.24,clearcoat:.35,clearcoatRoughness:.08,envMapIntensity:2.35})
      :new THREE.MeshStandardMaterial({...params,metalness:.84,roughness:.26,envMapIntensity:2.10});
     material.customProgramCacheKey=()=>'aaa-carrotor-v1';
     material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace(
       '#include <emissivemap_fragment>',
       '#include <emissivemap_fragment>\nfloat rHeat=clamp((diffuseColor.r-diffuseColor.b)*1.65,0.0,1.0);\ntotalEmissiveRadiance+=vec3(1.0,0.26,0.04)*(rHeat*rHeat*6.8);'
      );
     };
    }else if(pbrRole==='contact-ao'&&typeof THREE.ShaderMaterial==='function'){
     material=new THREE.ShaderMaterial({
      transparent:true,
      depthWrite:false,
      polygonOffset:true,
      polygonOffsetFactor:-2,
      polygonOffsetUnits:-2,
      uniforms:{uOpacity:{value:opacity}},
      vertexShader:`varying vec2 vAoUv;
void main(){
 vAoUv=uv;
 vec4 wp=vec4(position,1.0);
 #ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
 #endif
 gl_Position=projectionMatrix*viewMatrix*modelMatrix*wp;
}`,
      fragmentShader:`uniform float uOpacity;varying vec2 vAoUv;
void main(){
 float lx=(vAoUv.x-0.5)*3.94;
 float lz=(vAoUv.y-0.5)*2.36;
 vec2 q=abs(vec2((lx+0.04)/1.48,lz/0.82))-vec2(0.42,0.44);
 float dHull=length(max(q,0.0))+min(max(q.x,q.y),0.0);
 float hullAo=smoothstep(0.62,-0.18,dHull)*0.64;
 float tireAo=0.0;
 tireAo=max(tireAo,smoothstep(1.0,0.05,length(vec2((lx-1.06)/0.44,(abs(lz)-0.755)/0.24)))*0.86);
 tireAo=max(tireAo,smoothstep(1.0,0.05,length(vec2((lx+1.02)/0.46,(abs(lz)-0.755)/0.25)))*0.88);
 float a=max(hullAo,tireAo)*uOpacity;
 if(a<0.008)discard;
 gl_FragColor=vec4(0.006,0.009,0.016,a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
     });
    }else if(pbrRole==='tailtrail'&&typeof THREE.ShaderMaterial==='function'){
     material=new THREE.ShaderMaterial({
      transparent:true,
      blending:THREE.AdditiveBlending,
      depthWrite:false,
      side:THREE.DoubleSide,
      uniforms:{uOpacity:{value:opacity}},
      vertexShader:`varying vec2 vTrUv;
void main(){
 vTrUv=uv;
 vec4 wp=vec4(position,1.0);
 #ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
 #endif
 gl_Position=projectionMatrix*viewMatrix*modelMatrix*wp;
}`,
      fragmentShader:`uniform float uOpacity;varying vec2 vTrUv;
void main(){
 float fade=pow(clamp(1.0-vTrUv.x,0.0,1.0),1.85);
 float core=pow(clamp(1.0-abs(vTrUv.y*2.0-1.0),0.0,1.0),1.7);
 float a=fade*core*uOpacity;
 if(a<0.006)discard;
 vec3 c=mix(vec3(2.8,0.05,0.14),vec3(4.6,0.22,0.18),core*fade)*a;
 gl_FragColor=vec4(c,a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
     });
    }else if(pbrRole==='driftsmoke'&&typeof THREE.ShaderMaterial==='function'){
     material=new THREE.ShaderMaterial({
      transparent:true,
      depthWrite:false,
      side:THREE.DoubleSide,
      uniforms:{uOpacity:{value:opacity}},
      vertexShader:`varying vec2 vSmUv;varying float vSmUp;
void main(){
 vSmUv=uv;
 vec4 wp=vec4(position,1.0);
 #ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
 #endif
 vSmUp=clamp(position.y*0.5+0.5,0.0,1.0);
 gl_Position=projectionMatrix*viewMatrix*modelMatrix*wp;
}`,
      fragmentShader:`uniform float uOpacity;varying vec2 vSmUv;varying float vSmUp;
float smH(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float smN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(smH(i),smH(i+vec2(1.0,0.0)),f.x),mix(smH(i+vec2(0.0,1.0)),smH(i+vec2(1.0,1.0)),f.x),f.y);}
void main(){
 vec2 d=vSmUv*2.0-1.0;
 float r=length(d);
 float n=smN(vSmUv*4.8)*0.6+smN(vSmUv*11.0)*0.4;
 float mask=smoothstep(1.0,0.18,r+(n-0.5)*0.34);
 float a=mask*uOpacity;
 if(a<0.008)discard;
 vec3 warmSun=mix(vec3(0.32,0.34,0.38),vec3(0.76,0.70,0.62),vSmUp*0.7+n*0.3);
 gl_FragColor=vec4(warmSun,a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
     });
    }else if(pbrRole==='sea'&&typeof THREE.ShaderMaterial==='function'){
     material=new THREE.ShaderMaterial({
      uniforms:{uTime:seaTimeU,uWorldOrigin:worldOriginU,uFogColor:seaFogColorU,uFogRange:seaFogRangeU,uShoreSdf:shoreSdfU,uHasShoreSdf:shoreHasSdfU,uShoreBounds:shoreBoundsU},
      vertexShader:`uniform vec3 uWorldOrigin;varying vec3 vWorldPos;varying vec3 vCamPos;
void main(){
 vec4 wp=vec4(position,1.0);
 #ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
 #endif
 wp=modelMatrix*wp;
 vWorldPos=wp.xyz+uWorldOrigin;
 vCamPos=cameraPosition+uWorldOrigin;
 gl_Position=projectionMatrix*viewMatrix*wp;
}`,
      fragmentShader:`uniform float uTime;uniform vec3 uFogColor;uniform vec2 uFogRange;
uniform sampler2D uShoreSdf;uniform float uHasShoreSdf;uniform vec4 uShoreBounds;
varying vec3 vWorldPos;varying vec3 vCamPos;
vec2 hash2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}
vec3 vnoiseGrad(vec2 p){
 vec2 i=floor(p),f=fract(p);
 vec2 u=f*f*(3.0-2.0*f),du=6.0*f*(1.0-f);
 float a=fract(sin(dot(i,vec2(127.1,311.7)))*43758.5453);
 float b=fract(sin(dot(i+vec2(1.0,0.0),vec2(127.1,311.7)))*43758.5453);
 float c=fract(sin(dot(i+vec2(0.0,1.0),vec2(127.1,311.7)))*43758.5453);
 float d=fract(sin(dot(i+vec2(1.0,1.0),vec2(127.1,311.7)))*43758.5453);
 float k0=a,k1=b-a,k2=c-a,k3=a-b-c+d;
 return vec3(k0+k1*u.x+k2*u.y+k3*u.x*u.y,du*(vec2(k1,k2)+k3*u.yx));
}
void main(){
 vec3 V=vCamPos-vWorldPos;
 float dist=length(V);
 V/=max(dist,0.001);
 float swellFade=1.0/(1.0+dist*0.0016);
 float chopFade=1.0/(1.0+dist*0.0058);
 vec2 xz=vWorldPos.xz;
 mat2 R1=mat2(0.80,0.60,-0.60,0.80);
 mat2 R2=mat2(-0.36,0.93,-0.93,-0.36);
 // Domain-warped non-commensurate multi-directional Pacific swells + analytic wind-chop (ZERO radial rings, ZERO grid striping!)
 vec3 w0=vnoiseGrad(xz*0.0085+vec2(uTime*0.025,-uTime*0.018));
 vec2 wxz=xz+w0.yz*14.0;
 vec2 g=vec2(0.0);
 float hCrest=0.0;
 float p1=dot(wxz,vec2(0.068,0.043))+uTime*0.58; g+=vec2(0.068,0.043)*cos(p1)*0.155*swellFade; hCrest+=sin(p1)*0.38;
 float p2=dot(wxz,vec2(-0.114,0.092))-uTime*0.74; g+=vec2(-0.114,0.092)*cos(p2)*0.125*swellFade; hCrest+=sin(p2)*0.30;
 float p3=dot(wxz,vec2(0.195,-0.168))+uTime*0.98; g+=vec2(0.195,-0.168)*cos(p3)*0.085*swellFade; hCrest+=sin(p3)*0.20;
 float p4=dot(xz,vec2(-0.37,0.29))-uTime*1.32; g+=vec2(-0.37,0.29)*cos(p4)*0.052*chopFade;
 vec3 n1=vnoiseGrad(R1*xz*0.095+vec2(uTime*0.21,-uTime*0.14));
 vec3 n2=vnoiseGrad(R2*xz*0.27+vec2(-uTime*0.34,uTime*0.27));
 g+=(transpose(R1)*n1.yz)*0.115*swellFade+(transpose(R2)*n2.yz)*0.085*chopFade;
 vec3 N=normalize(vec3(-g.x,1.0,-g.y));
 vec3 sunDir=normalize(vec3(-0.2214,0.2120,-0.9519));
 // Organic aperiodic bathymetry & emerald wave-crest forward scatter (no radial island circle!)
 float bathy=clamp(w0.x*0.65+n1.x*0.35,0.0,1.0);
 vec3 deepWater=vec3(0.008,0.046,0.116);
 vec3 crestEmerald=vec3(0.016,0.136,0.174);
 float crest=clamp(0.45+0.45*hCrest,0.0,1.0);
 vec3 waterBody=mix(deepWater,crestEmerald,bathy*0.32+crest*0.24);
 float sss=pow(clamp(dot(V,-sunDir+N*0.45),0.0,1.0),3.0)*(0.35+0.65*crest);
 waterBody+=vec3(0.015,0.115,0.125)*sss*0.38;
 float NdotV=clamp(dot(N,V),0.03,1.0);
 // Rough-water energy-conserving grazing Fresnel: prevents white/gray sheet glare at low camera angles!
 float fresnel=clamp(0.024+0.225*pow(1.0-NdotV,4.4),0.024,0.25);
 vec3 R=reflect(-V,N);
 vec3 skyZenith=vec3(0.075,0.21,0.44);
 vec3 skyHoriz=vec3(0.14,0.31,0.52);
 vec3 skyRefl=mix(skyHoriz,skyZenith,clamp(pow(max(R.y,0.0),0.55),0.0,1.0));
 float sunCorridor=pow(max(dot(normalize(vec2(R.x,R.z)),normalize(vec2(sunDir.x,sunDir.z))),0.0),7.0);
 float sunGlow=pow(max(dot(R,sunDir),0.0),8.0);
 skyRefl=mix(skyRefl,vec3(0.96,0.62,0.28),clamp(sunGlow*0.75+sunCorridor*0.28,0.0,0.85));
 vec3 H=normalize(V+sunDir);
 float NdotH=max(dot(N,H),0.0);
 float sunTight=pow(NdotH,160.0)*3.5;
 float sunMed=pow(NdotH,24.0)*0.45;
 float facetSparkle=pow(clamp(0.50+hCrest*0.54+n2.x*0.60,0.0,1.0),2.6);
 float sunPath=pow(max(dot(R,sunDir),0.0),2.6)*facetSparkle*2.95;
 vec3 spec=vec3(1.18,0.82,0.40)*(sunTight+sunMed+sunPath);
 float diff=0.44+0.56*max(dot(N,sunDir),0.0);
 float whitecap=smoothstep(0.68,0.92,hCrest*0.55+n2.x*0.45)*swellFade*0.16;
 float shoreFoam=0.0;
 if(uHasShoreSdf>0.5){
  vec2 sUv=vec2((xz.x-uShoreBounds.x)/(uShoreBounds.y-uShoreBounds.x),(xz.y-uShoreBounds.z)/(uShoreBounds.w-uShoreBounds.z));
  if(sUv.x>0.002&&sUv.x<0.998&&sUv.y>0.002&&sUv.y<0.998){
   vec3 sh=texture2D(uShoreSdf,sUv).rgb;
   float fTurb=vnoiseGrad(xz*0.048+vec2(uTime*0.09,-uTime*0.07)).x*0.58+vnoiseGrad(R2*xz*0.16-vec2(uTime*0.18,0.0)).x*0.42;
   float fLace=vnoiseGrad(R1*xz*0.42+vec2(uTime*0.32,-uTime*0.24)).x;
   float shallowT=1.0-smoothstep(0.02,0.34,sh.r+(fTurb-0.5)*0.10);
   waterBody=mix(waterBody,vec3(0.018,0.108,0.128),shallowT*0.55);
   waterBody=mix(waterBody,vec3(0.15,0.16,0.13),smoothstep(0.09,0.005,sh.r)*0.48);
   float edgeDist=abs(sh.g-0.505)+(fTurb-0.5)*0.075+(fLace-0.5)*0.038;
   float swash=smoothstep(0.078,0.010,edgeDist)*(0.55+0.45*fLace);
   float breakerBand=smoothstep(0.19,0.05,sh.r)*smoothstep(0.012,0.055,sh.r);
   float breakerPatch=smoothstep(0.56,0.82,fTurb*0.62+fLace*0.48+0.14*sin(uTime*1.8+fTurb*6.2));
   shoreFoam=clamp(swash*0.92+breakerBand*breakerPatch*0.68,0.0,1.0);
  }
 }
 vec3 col=mix(waterBody*diff,skyRefl,fresnel)+spec+vec3(0.75,0.80,0.84)*whitecap;
 col=mix(col,vec3(0.96,0.93,0.88)*(0.52+0.52*diff),shoreFoam);
 float fogF=smoothstep(uFogRange.x,uFogRange.y,dist);
 col=mix(col,uFogColor*vec3(0.68,0.66,0.68),fogF*0.76);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
     });
     seaMaterials.push(material);
    }else if(pbrLoaded&&pbrRole==='foliage'){
     const hasCutoutUv=Boolean(sample.sourceUvs&&sample.sourceUvs.length>0&&pbrTextures.get('foliage:albedo'));
     const alb=hasCutoutUv?pbrTextures.get('foliage:albedo'):null;
     const nrm=hasCutoutUv?pbrTextures.get('foliage:normal'):pbrTextures.get('turf:normal');
     const orm=hasCutoutUv?pbrTextures.get('foliage:orm'):pbrTextures.get('turf:orm');
     material=new THREE.MeshStandardMaterial({
      ...params,
      ...(hasCutoutUv?{map:alb,alphaTest:.42,alphaToCoverage:true,side:THREE.DoubleSide}:{}),
      ...(nrm?{normalMap:nrm,normalScale:new THREE.Vector2(hasCutoutUv?.52:.30,hasCutoutUv?.52:.30)}:{}),
      ...(orm?{roughnessMap:orm,aoMap:orm,aoMapIntensity:hasCutoutUv?.68:.55}:{}),
      roughness:.80,
      metalness:.0,
      envMapIntensity:.66,
     });
     if(hasCutoutUv){
      material.customProgramCacheKey=()=>'aaa-foliage-cutout-v4';
      material.onBeforeCompile=shader=>{
       shader.vertexShader=shader.vertexShader
        .replace('#include <common>','#include <common>\nvarying vec3 vFolWorldPos;')
        .replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvec4 fWp=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nfWp=instanceMatrix*fWp;\n#endif\nfWp=modelMatrix*fWp;\nvFolWorldPos=fWp.xyz;');
       shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>','#include <common>\nvarying vec3 vFolWorldPos;')
        .replace('#include <opaque_fragment>','#include <opaque_fragment>\nvec3 fSun=normalize(vec3(-0.2214,0.2120,-0.9519));\nvec3 fView=normalize(vFolWorldPos-cameraPosition);\nfloat fBack=pow(max(dot(fView,fSun),0.0),2.2);\ngl_FragColor.rgb+=diffuseColor.rgb*vec3(0.46,0.36,0.16)*(0.18+0.64*fBack);');
      };
     }
    }else if(pbrLoaded&&pbrRole==='asphalt'&&typeof THREE.MeshPhysicalMaterial==='function'){
     const alb=pbrTextures.get('asphalt:albedo'),nrm=pbrTextures.get('asphalt:normal'),orm=pbrTextures.get('asphalt:orm');
     material=new THREE.MeshPhysicalMaterial({
      ...params,
      ...(alb?{map:alb}:{}),
      ...(nrm?{normalMap:nrm,normalScale:new THREE.Vector2(.46,.46)}:{}),
      ...(orm?{roughnessMap:orm,aoMap:orm,aoMapIntensity:.86}:{}),
      roughness:orm?.84:roughness,
      metalness:.0,
      clearcoat:.34,
      clearcoatRoughness:.24,
      ior:1.48,
      reflectivity:.46,
      specularIntensity:.58,
      specularColor:new THREE.Color('#ffdca4'),
      envMapIntensity:.76,
     });
     material.customProgramCacheKey=()=>'aaa-asphalt-v4';
     material.onBeforeCompile=shader=>{
      shader.uniforms.uWorldOrigin=worldOriginU;
      shader.vertexShader=shader.vertexShader
       .replace('#include <common>','#include <common>\nuniform vec3 uWorldOrigin;\nvarying vec3 vAspWorldPos;')
       .replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvec4 aWp=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\naWp=instanceMatrix*aWp;\n#endif\naWp=modelMatrix*aWp;\nvAspWorldPos=aWp.xyz+uWorldOrigin;');
      shader.fragmentShader=shader.fragmentShader
       .replace('#include <common>','#include <common>\nvarying vec3 vAspWorldPos;\nfloat aspHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat aspNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(aspHash(i),aspHash(i+vec2(1.0,0.0)),f.x),mix(aspHash(i+vec2(0.0,1.0)),aspHash(i+vec2(1.0,1.0)),f.x),f.y);}')
       .replace('#include <map_fragment>','#include <map_fragment>\nfloat aChip=aspNoise(vAspWorldPos.xz*26.0)*0.58+aspNoise(vAspWorldPos.xz*58.0)*0.42;\nfloat aFine=aspNoise(vAspWorldPos.xz*6.8)*0.52+aspNoise(vAspWorldPos.xz*16.8)*0.48;\nfloat aMacro=aspNoise(vAspWorldPos.xz*0.24)*0.6+aspNoise(vAspWorldPos.xz*0.72)*0.4;\ndiffuseColor.rgb*=mix(0.76,1.24,aChip)*mix(0.88,1.10,aFine)*mix(0.92,1.06,aMacro)*vec3(1.06,0.99,0.91);')
       .replace('#include <opaque_fragment>','#include <opaque_fragment>\nfloat aOutLum=dot(gl_FragColor.rgb,vec3(0.2126,0.7152,0.0722));\nfloat aShadowW=1.0-smoothstep(0.045,0.28,aOutLum);\nvec3 aWarmBounce=diffuseColor.rgb*vec3(0.34,0.25,0.15)*(0.48+0.88*aChip);\ngl_FragColor.rgb+=aWarmBounce*aShadowW;\nfloat aCold=max(0.0,gl_FragColor.b-gl_FragColor.r*0.96);\ngl_FragColor.b-=aCold*0.72;\ngl_FragColor.r+=aCold*0.24;');
     };
    }else if(pbrLoaded&&(pbrRole==='concrete'||pbrRole==='rock'||pbrRole==='cliff')){
     const alb=pbrTextures.get(pbrRole+':albedo')||pbrTextures.get('rock:albedo');
     const nrm=pbrTextures.get(pbrRole+':normal')||pbrTextures.get('rock:normal');
     const orm=pbrTextures.get(pbrRole+':orm')||pbrTextures.get('rock:orm');
     const nScale=pbrRole==='cliff'?.92:(pbrRole==='rock'?.72:.32);
     const envInt=pbrRole==='cliff'?.72:(pbrRole==='rock'?.64:.54);
     material=new THREE.MeshStandardMaterial({
      ...params,
      ...((pbrRole==='rock'||pbrRole==='cliff')?{side:THREE.DoubleSide}:{}),
      ...(alb?{map:alb}:{}),
      ...(nrm?{normalMap:nrm,normalScale:new THREE.Vector2(nScale,nScale)}:{}),
      ...(orm?{roughnessMap:orm,aoMap:orm,aoMapIntensity:.84}:{}),
      roughness:orm?1.0:roughness,
      metalness:.0,
      envMapIntensity:envInt,
     });
    }else if(pbrLoaded&&(pbrRole==='terrain-detail'||pbrRole==='turf')){
     const alb=pbrTextures.get('turf:albedo'),nrm=pbrTextures.get('turf:normal'),orm=pbrTextures.get('turf:orm');
     const rockAlb=pbrTextures.get('rock:albedo')||alb;
     material=new THREE.MeshStandardMaterial({
      ...params,
      ...(alb?{map:alb}:{}),
      ...(nrm?{normalMap:nrm,normalScale:new THREE.Vector2(.40,.40)}:{}),
      ...(orm?{roughnessMap:orm,aoMap:orm,aoMapIntensity:.80}:{}),
      roughness:orm?1.0:roughness,
      metalness:.0,
      envMapIntensity:.46,
     });
     if(rockAlb){
      material.customProgramCacheKey=()=>'aaa-splat-v3';
      material.onBeforeCompile=shader=>{
       shader.uniforms.uWorldOrigin=worldOriginU;
       shader.uniforms.uRockMap={value:rockAlb};
       shader.vertexShader=shader.vertexShader
        .replace('#include <common>','#include <common>\nuniform vec3 uWorldOrigin;\nvarying vec3 vTerWorldPos;\nvarying vec3 vTerWorldNorm;')
        .replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvec4 tWp=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\ntWp=instanceMatrix*tWp;\n#endif\ntWp=modelMatrix*tWp;\nvTerWorldPos=tWp.xyz+uWorldOrigin;\nvec3 tWn=objectNormal;\n#ifdef USE_INSTANCING\ntWn=mat3(instanceMatrix)*tWn;\n#endif\nvTerWorldNorm=normalize(mat3(modelMatrix)*tWn);');
       shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>','#include <common>\nuniform sampler2D uRockMap;\nvarying vec3 vTerWorldPos;\nvarying vec3 vTerWorldNorm;\nfloat terHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat terNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(terHash(i),terHash(i+vec2(1.0,0.0)),f.x),mix(terHash(i+vec2(0.0,1.0)),terHash(i+vec2(1.0,1.0)),f.x),f.y);}')
        .replace('#include <map_fragment>','#include <map_fragment>\nfloat tFbm=terNoise(vTerWorldPos.xz*0.072)*0.65+terNoise(vTerWorldPos.xz*0.23)*0.35;\nvec3 tRock=texture2D(uRockMap,vTerWorldPos.xz*0.16).rgb;\nfloat tShore=smoothstep(0.95,-0.25,vTerWorldPos.y+(tFbm-0.5)*0.55);\nfloat tSlope=smoothstep(0.88,0.68,vTerWorldNorm.y+(tFbm-0.5)*0.12);\nfloat hMeadow=0.52+(tFbm-0.5)*0.22;\nfloat hRock=max(tShore,tSlope)*0.92+(1.0-tFbm)*0.18;\nfloat maxH=max(hMeadow,hRock);\nfloat wM=exp((hMeadow-maxH)/0.085),wR=exp((hRock-maxH)/0.085);\nfloat rockW=wR/(wM+wR);\nvec3 tMeadow=diffuseColor.rgb*mix(vec3(1.12,1.16,0.90),vec3(1.36,1.24,0.94),tFbm);\nvec3 tBasalt=tRock*mix(vec3(1.06,0.98,0.88),vec3(0.54,0.50,0.45),tShore);\ndiffuseColor.rgb=mix(tMeadow,tBasalt,rockW);');
      };
     }
    }else{
     const envStrength=roughness<.45?1.5:roughness<.72?.85:.38;
     material=new THREE.MeshStandardMaterial({...params,roughness,metalness:roughness<.4?.10:.015,envMapIntensity:envStrength});
    }
   }else{
    material=tierShading==='lambert'?new THREE.MeshLambertMaterial(params):new THREE.MeshToonMaterial({...params,gradientMap:tones});
   }
   materials.set(materialKey,material);
  }
  return material;
 }

 const sky=new THREE.Mesh(new THREE.SphereGeometry(650,16,8),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{top:{value:new THREE.Color(useAaaPbr?'#3a6fa3':'#8fbee6')},bottom:{value:new THREE.Color(useAaaPbr?'#f2cfa0':'#f0e8f0')}},vertexShader:'varying vec3 vDirection;void main(){vDirection=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'varying vec3 vDirection;uniform vec3 top,bottom;void main(){float h=smoothstep(-.05,.8,normalize(vDirection).y);gl_FragColor=vec4(mix(bottom,top,h),1.0);}'}));sky.renderOrder=-100;scene.add(sky);
 const contactShadow=(()=>{
  const size=64,hx=1.92,hz=1.24,rgba=new Uint8Array(size*size*4);
  const wheelCenters=[[-1.06,-.76],[-1.06,.86],[.96,-.76],[.96,.86]];
  for(let y=0,p=0;y<size;y++){
   const v=(y+.5)/size,lz=(v-.5)*(hz*2);
   for(let x=0;x<size;x++,p+=4){
    const u=(x+.5)/size,lx=(u-.5)*(hx*2);
    const dc=Math.hypot((lx+.08)/1.62,(lz-.05)/.92);
    let a=dc<1?Math.pow(1-dc*dc,1.35)*.56:0;
    for(let w=0;w<4;w++){
     const wc=wheelCenters[w],dw=Math.hypot((lx-wc[0])/.46,(lz-wc[1])/.28);
     if(dw<1){const aw=Math.pow(1-dw*dw,1.1)*.84;if(aw>a)a=aw;}
    }
    rgba[p]=14;rgba[p+1]=22;rgba[p+2]=36;rgba[p+3]=Math.min(255,Math.round(a*255));
   }
  }
  const tex=new THREE.DataTexture(rgba,size,size,THREE.RGBAFormat);
  tex.colorSpace=THREE.SRGBColorSpace;tex.minFilter=THREE.LinearFilter;tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array([-hx,0,-hz, hx,0,-hz, -hx,0,hz, hx,0,hz]),3));
  geo.setAttribute('normal',new THREE.BufferAttribute(new Float32Array([0,1,0, 0,1,0, 0,1,0, 0,1,0]),3));
  geo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array([0,0, 1,0, 0,1, 1,1]),2));
  geo.setIndex([0,2,1,2,3,1]);geo.computeBoundingSphere();
  const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:.88,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
  const mesh=new THREE.InstancedMesh(geo,mat,16);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled=false;mesh.castShadow=false;mesh.receiveShadow=false;mesh.renderOrder=1;mesh.visible=false;
  return {mesh,tex,geo,mat,inScene:false};
 })();
 const panorama=createSkyPanorama(scene,skyPanorama);
 const qualityGovernor=capture?null:makeQualityGovernor?.(renderer.getContext());
 const glCtx=renderer.getContext?.();
 const glDbg=glCtx?.getExtension?.('WEBGL_debug_renderer_info');
 const isSoftwareGl=Boolean(glDbg&&/SwiftShader|llvmpipe|Software/i.test(String(glCtx.getParameter?.(glDbg.UNMASKED_RENDERER_WEBGL)||'')));
 const s1Layer=useAaaPbr?createS1CoastLayer({
  renderer,
  scene,
  isSoftwareGl,
  parseRadianceHdr:parseRadianceHdrToEquirectTexture,
  onEnvReady(hdrEquirect){
   if(pbrDisposed){hdrEquirect.dispose?.();return;}
   let envTex=hdrEquirect;
   if(typeof THREE.PMREMGenerator==='function'){
    try{
     const pmrem=new THREE.PMREMGenerator(renderer);
     pmrem.compileEquirectangularShader?.();
     const nextTarget=pmrem.fromEquirectangular(hdrEquirect);
     pmrem.dispose();
     hdrEquirect.dispose();
     pmremTarget?.dispose?.();
     pmremTarget=nextTarget;
     envTex=pmremTarget.texture;
    }catch{ownedTextures.push(hdrEquirect);}
   }else ownedTextures.push(hdrEquirect);
   activeEnvironment=envTex;
   if(lastQuality!=='low')scene.environment=activeEnvironment;
  },
  onSkyReady(skyTex){
   if(pbrDisposed||!panorama?.mesh?.material)return;
   panorama.mesh.scale.setScalar(4.2);
   panorama.mesh.material.map=skyTex;
   panorama.mesh.material.needsUpdate=true;
  },
  onAsphaltMapsReady({albedo,normal,orm}){
   if(pbrDisposed)return;
   if(albedo)pbrTextures.set('asphalt:albedo',albedo);
   if(normal)pbrTextures.set('asphalt:normal',normal);
   if(orm)pbrTextures.set('asphalt:orm',orm);
   for(const mat of materials.values())mat.dispose?.();
   materials.clear();seaMaterials.length=0;
  },
  onShoreSdfReady(sdfTex,bounds){
   if(pbrDisposed||!sdfTex)return;
   shoreSdfU.value=sdfTex;
   shoreHasSdfU.value=1;
   if(bounds)shoreBoundsU.value.set(bounds.x0,bounds.x1,bounds.z0,bounds.z1);
  },
 }):null;
 const canPost=Boolean(
  useAaaPbr&&!isSoftwareGl&&
  typeof renderer.setRenderTarget==='function'&&
  typeof THREE.WebGLRenderTarget==='function'&&
  typeof THREE.DepthTexture==='function'&&
  glCtx&&typeof glCtx.createFramebuffer==='function'
 );
 const post=(()=>{
  if(!canPost)return null;
  const quadGeo=new THREE.BufferGeometry();
  quadGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array([-1,-1,0, 3,-1,0, -1,3,0]),3));
  quadGeo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array([0,0, 2,0, 0,2]),2));
  const quadScene=new THREE.Scene(),quadCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const vs=`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`;
  const prefilterMat=new THREE.ShaderMaterial({
   depthTest:false,depthWrite:false,toneMapped:false,
   uniforms:{tHdr:{value:null},uTexel:{value:new THREE.Vector2(1/1280,1/720)}},
   vertexShader:vs,
   fragmentShader:`uniform sampler2D tHdr;uniform vec2 uTexel;varying vec2 vUv;
vec3 tapBright(vec2 uv){
 vec3 c=min(texture2D(tHdr,uv).rgb,vec3(8.5));
 float br=max(c.r,max(c.g,c.b));
 float knee=0.45,thr=1.68;
 float soft=clamp(br-thr+knee,0.0,2.0*knee);
 soft=(soft*soft)/(4.0*knee+1e-5);
 float contrib=max(soft,br-thr)/max(br,1e-4);
 return c*clamp(contrib,0.0,1.0);
}
void main(){
 vec2 h=uTexel*0.5;
 vec3 acc=tapBright(vUv+vec2(-h.x,-h.y))+tapBright(vUv+vec2(h.x,-h.y))+tapBright(vUv+vec2(-h.x,h.y))+tapBright(vUv+vec2(h.x,h.y));
 gl_FragColor=vec4(acc*0.25,1.0);
}`,
  });
  const blurMat=new THREE.ShaderMaterial({
   depthTest:false,depthWrite:false,toneMapped:false,
   uniforms:{tSrc:{value:null},uDir:{value:new THREE.Vector2(1/640,0)}},
   vertexShader:vs,
   fragmentShader:`uniform sampler2D tSrc;uniform vec2 uDir;varying vec2 vUv;
void main(){
 vec3 c=texture2D(tSrc,vUv).rgb*0.227027;
 c+=(texture2D(tSrc,vUv+uDir*1.384615).rgb+texture2D(tSrc,vUv-uDir*1.384615).rgb)*0.316216;
 c+=(texture2D(tSrc,vUv+uDir*3.230769).rgb+texture2D(tSrc,vUv-uDir*3.230769).rgb)*0.070270;
 gl_FragColor=vec4(c,1.0);
}`,
  });
  const compMat=new THREE.ShaderMaterial({
   depthTest:false,depthWrite:false,toneMapped:false,
   uniforms:{
    tHdr:{value:null},tDepth:{value:null},tBloom:{value:null},
    uTexel:{value:new THREE.Vector2(1/1280,1/720)},
    uNearFar:{value:new THREE.Vector2(0.4,2800)},
    uProjScale:{value:new THREE.Vector2(1,1)},
    uExposure:{value:renderer.toneMappingExposure},
    uAoStrength:{value:0.52},
   },
   vertexShader:vs,
   fragmentShader:`uniform sampler2D tHdr;uniform sampler2D tDepth;uniform sampler2D tBloom;
uniform vec2 uTexel;uniform vec2 uNearFar;uniform vec2 uProjScale;uniform float uExposure;uniform float uAoStrength;
varying vec2 vUv;
float viewZ(vec2 uv){
 float d=texture2D(tDepth,uv).x;
 float zNdc=d*2.0-1.0;
 float n=uNearFar.x,f=uNearFar.y;
 return (2.0*n*f)/max(f+n-zNdc*(f-n),1e-4);
}
vec3 viewPos(vec2 uv,float vz){
 vec2 ndc=uv*2.0-1.0;
 return vec3(ndc*uProjScale*vz,-vz);
}
vec3 RRTAndODTFit(vec3 v){
 vec3 a=v*(v+0.0245786)-0.000090537;
 vec3 b=v*(0.983729*v+0.4329510)+0.238081;
 return a/b;
}
vec3 applyACES(vec3 color,float exposure){
 const mat3 ACESIn=mat3(vec3(0.59719,0.07600,0.02840),vec3(0.35458,0.90834,0.13383),vec3(0.04823,0.01566,0.83777));
 const mat3 ACESOut=mat3(vec3(1.60475,-0.10208,-0.00327),vec3(-0.53108,1.10813,-0.07276),vec3(-0.07367,-0.00605,1.07602));
 color*=exposure/0.6;
 return clamp(ACESOut*RRTAndODTFit(ACESIn*color),0.0,1.0);
}
vec3 toSRGB(vec3 c){
 c=clamp(c,0.0,1.0);
 return mix(c*12.92,1.055*pow(c,vec3(0.41666))-0.055,step(vec3(0.0031308),c));
}
vec3 evalPixel(vec2 uv,bool withAo){
 float rawD=texture2D(tDepth,uv).x;
 vec3 hdr=max(texture2D(tHdr,uv).rgb,vec3(0.0));
 vec3 bloom=max(texture2D(tBloom,uv).rgb,vec3(0.0));
 if(rawD>=0.99997){
  return toSRGB(clamp(hdr+bloom*0.18,0.0,1.0));
 }
 float ao=1.0;
 if(withAo&&uAoStrength>0.01){
  float vz=viewZ(uv);
  if(vz<95.0){
   vec3 P=viewPos(uv,vz);
   float vzR=viewZ(uv+vec2(uTexel.x,0.0)),vzL=viewZ(uv-vec2(uTexel.x,0.0));
   float vzU=viewZ(uv+vec2(0.0,uTexel.y)),vzD=viewZ(uv-vec2(0.0,uTexel.y));
   vec3 dpx=(abs(vzR-vz)<abs(vz-vzL))?(viewPos(uv+vec2(uTexel.x,0.0),vzR)-P):(P-viewPos(uv-vec2(uTexel.x,0.0),vzL));
   vec3 dpy=(abs(vzU-vz)<abs(vz-vzD))?(viewPos(uv+vec2(0.0,uTexel.y),vzU)-P):(P-viewPos(uv-vec2(0.0,uTexel.y),vzD));
   vec3 N=normalize(cross(dpx,dpy));
   float radPx=clamp(0.46/(vz*uProjScale.y*2.0)* (1.0/max(uTexel.y,1e-4)),2.5,24.0);
   float rot=fract(52.9829189*fract(dot(floor(uv/uTexel),vec2(0.06711056,0.00583715))))*6.2831853;
   float occ=0.0;
   for(int i=0;i<10;i++){
    float fi=(float(i)+0.5)/10.0;
    float ang=float(i)*2.3999632+rot;
    vec2 suv=uv+vec2(cos(ang),sin(ang))*(sqrt(fi)*radPx)*uTexel;
    float svz=viewZ(suv);
    vec3 S=viewPos(suv,svz);
    vec3 V=S-P;
    float dist=length(V);
    if(dist>0.015&&dist<0.85){
     float ndv=dot(N,V/dist)-0.11;
     float atten=smoothstep(0.85,0.08,dist);
     occ+=clamp(ndv,0.0,1.0)*atten;
    }
   }
   float distFade=1.0-smoothstep(48.0,95.0,vz);
   ao=clamp(1.0-(occ/10.0)*uAoStrength*1.85*distFade,0.48,1.0);
   float lum=dot(hdr,vec3(0.2126,0.7152,0.0722));
   ao=mix(ao,1.0,smoothstep(0.38,1.25,lum));
  }
 }
 vec3 composed=hdr*ao+bloom*0.26;
 return toSRGB(applyACES(composed,uExposure));
}
void main(){
 vec3 cM=evalPixel(vUv,true);
 vec3 cN=evalPixel(vUv+vec2(0.0,uTexel.y),false);
 vec3 cS=evalPixel(vUv-vec2(0.0,uTexel.y),false);
 vec3 cE=evalPixel(vUv+vec2(uTexel.x,0.0),false);
 vec3 cW=evalPixel(vUv-vec2(uTexel.x,0.0),false);
 const vec3 lumaW=vec3(0.299,0.587,0.114);
 float lM=dot(cM,lumaW),lN=dot(cN,lumaW),lS=dot(cS,lumaW),lE=dot(cE,lumaW),lW=dot(cW,lumaW);
 float lMin=min(lM,min(min(lN,lS),min(lE,lW)));
 float lMax=max(lM,max(max(lN,lS),max(lE,lW)));
 float range=lMax-lMin;
 if(range<max(0.035,lMax*0.12)){
  gl_FragColor=vec4(cM,1.0);
  return;
 }
 vec2 dir=vec2(-(lN-lS),(lE-lW));
 float dirReduce=max((lN+lS+lE+lW)*0.03125,0.0078125);
 float rcpDir=1.0/(min(abs(dir.x),abs(dir.y))+dirReduce);
 dir=clamp(dir*rcpDir,vec2(-4.0),vec2(4.0))*uTexel;
 vec3 cA=0.5*(evalPixel(vUv-dir*0.1667,false)+evalPixel(vUv+dir*0.1667,false));
 vec3 cB=cA*0.5+0.25*(evalPixel(vUv-dir*0.5,false)+evalPixel(vUv+dir*0.5,false));
 float lB=dot(cB,lumaW);
 gl_FragColor=vec4((lB<lMin||lB>lMax)?cA:cB,1.0);
}`,
  });
  const quadMesh=new THREE.Mesh(quadGeo,compMat);quadMesh.frustumCulled=false;quadScene.add(quadMesh);
  let hdrRt=null,bloomA=null,bloomB=null,pw=0,ph=0;
  function ensureSize(w,h){
   if(hdrRt&&pw===w&&ph===h)return;
   pw=w;ph=h;
   hdrRt?.dispose();hdrRt?.depthTexture?.dispose();bloomA?.dispose();bloomB?.dispose();
   const dt=new THREE.DepthTexture(w,h);dt.format=THREE.DepthFormat;dt.type=THREE.UnsignedIntType;
   hdrRt=new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:true,stencilBuffer:false});
   hdrRt.depthTexture=dt;
   const bw=Math.max(1,w>>1),bh=Math.max(1,h>>1);
   bloomA=new THREE.WebGLRenderTarget(bw,bh,{type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false,stencilBuffer:false});
   bloomB=new THREE.WebGLRenderTarget(bw,bh,{type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false,stencilBuffer:false});
  }
  function dispose(){
   hdrRt?.dispose();hdrRt?.depthTexture?.dispose();bloomA?.dispose();bloomB?.dispose();
   hdrRt=bloomA=bloomB=null;pw=ph=0;
   quadGeo.dispose();prefilterMat.dispose();blurMat.dispose();compMat.dispose();
  }
  return {quadScene,quadCam,quadMesh,prefilterMat,blurMat,compMat,ensureSize,get hdrRt(){return hdrRt;},get bloomA(){return bloomA;},get bloomB(){return bloomB;},dispose};
 })();
 const releaseSky=()=>{
  pbrDisposed=true;
  s1Layer?.dispose?.();
  qualityGovernor?.dispose();panorama?.dispose();post?.dispose();
  fallbackEnvironment?.dispose?.();pmremTarget?.dispose?.();
  for(const t of ownedTextures)t.dispose?.();
  ownedTextures.length=0;pbrTextures.clear();seaMaterials.length=0;
  contactShadow.tex.dispose();contactShadow.geo.dispose();contactShadow.mat.dispose();
  globalThis.removeEventListener?.('pagehide',onPageHide);canvas.removeEventListener?.('webglcontextlost',releaseSky);
 };
 const onPageHide=event=>{if(!event.persisted)releaseSky();};
 if(panorama||qualityGovernor||fallbackEnvironment||useAaaPbr){globalThis.addEventListener?.('pagehide',onPageHide);canvas.addEventListener?.('webglcontextlost',releaseSky);}

 let nextId=1,frameEpoch=0,shadowFrame=0,lastW=0,lastH=0,lastScale=0,lastFrame=0,frameAverage=16.7,slowFrames=0,fastFrames=0,autoTier=2;const tiers=['low','medium','high'];
 const pbrSurfaceRoles=new Set(['asphalt','concrete','rock','cliff','turf','terrain-detail','foliage','sea']);
 function geometry(mesh,paint){
  if(!mesh.renderId)mesh.renderId=nextId++;const key=mesh.renderId+':'+(mesh.paintable&&paint?paint:'');if(geometries.has(key))return geometries.get(key);
  const data=mesh.sourceData,verts=(data.length/10)|0;
  const positions=new Float32Array(verts*3),normals=new Float32Array(verts*3),colors=new Float32Array(verts*3);
  const hasExplicitUv=Boolean(mesh.sourceUvs&&mesh.sourceUvs.length===verts*2);
  const hasPbrUv=pbrSurfaceRoles.has(mesh.pbrRole||'');
  const hasUv=Boolean(hasExplicitUv||hasPbrUv||mesh.stripeTexture||mesh.foamTexture);
  const uv=hasUv?new Float32Array(verts*2):null;
  if(hasExplicitUv)uv.set(mesh.sourceUvs);
  const su=mesh.uvScale?mesh.uvScale[0]:.26,sv=mesh.uvScale?mesh.uvScale[1]:.34;
  const aaaLiveryMap={'#83cde4':'#0e6fd4','#f0a7c8':'#c9182b','#efabc8':'#c9182b','#b6a7e6':'#a8b4c4','#b1a0df':'#a8b4c4','#f1cd90':'#df5812','#edc784':'#df5812'};
  const mappedPaint=(useAaaPbr&&mesh.pbrRole==='carpaint'&&paint)?(aaaLiveryMap[String(paint).toLowerCase()]||paint):paint;
  const tint=mesh.paintable&&mappedPaint?new THREE.Color(mappedPaint):null;
  const isBrakeFlare=mesh.pbrRole==='carlamp'&&String(mappedPaint).toLowerCase()==='#ff2240';
  const isRotorTint=mesh.pbrRole==='carrotor'&&Boolean(tint);
  for(let v=0,i=0,p=0,u=0;v<verts;v++,i+=10,p+=3,u+=2){
   const px=data[i],py=data[i+1],pz=data[i+2];
   const nx=data[i+3],ny=data[i+4],nz=data[i+5];
   positions[p]=px;positions[p+1]=py;positions[p+2]=pz;
   normals[p]=nx;normals[p+1]=ny;normals[p+2]=nz;
   const r=data[i+6],gg=data[i+7],b=data[i+8];
   if(isRotorTint){colors[p]=tint.r;colors[p+1]=tint.g;colors[p+2]=tint.b;}
   else if(isBrakeFlare&&px<0&&r>.45&&gg<.15){colors[p]=r*1.85;colors[p+1]=gg*1.4;colors[p+2]=b*1.4;}
   else if(mesh.pbrRole!=='carlamp'&&tint&&gg-r>.14&&b-r>.2){colors[p]=tint.r;colors[p+1]=tint.g;colors[p+2]=tint.b;}
   else if(useAaaPbr&&hasExplicitUv&&(mesh.pbrRole==='foliage'||mesh.pbrRole==='cliff')){const vL=0.2126*r+0.7152*gg+0.0722*b,vAo=Math.min(1.08,0.68+Math.sqrt(Math.max(0,vL))*0.90);colors[p]=vAo*1.03;colors[p+1]=vAo;colors[p+2]=vAo*0.95;}
   else{colors[p]=r;colors[p+1]=gg;colors[p+2]=b;}
   if(uv&&!hasExplicitUv){
    if(hasPbrUv){
     const pr=mesh.pbrRole||'';
     if(pr==='sea'||pr==='terrain-detail'||pr==='turf'){
      uv[u]=px*su;uv[u+1]=pz*sv;
     }else{
      uv[u]=(px*.78+pz*.62)*su;uv[u+1]=(py*.84+(pz*.78-px*.62)*.32)*sv;
     }
    }else{
     uv[u]=(px+pz)*su;uv[u+1]=py*sv;
    }
   }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));
  if(uv){
   const uvAttr=new THREE.BufferAttribute(uv,2);
   g.setAttribute('uv',uvAttr);
   g.setAttribute('uv1',uvAttr);
  }
  g.setIndex(mesh.sourceIndices instanceof Uint32Array||mesh.sourceIndices instanceof Uint16Array?new THREE.BufferAttribute(mesh.sourceIndices,1):Array.from(mesh.sourceIndices));
  g.computeBoundingSphere();geometries.set(key,g);
  const previous=mesh.onDispose;
  mesh.onDispose=()=>{
   previous?.();
   for(const [id,geo] of geometries)if(id.startsWith(mesh.renderId+':')){
    for(const [bk,batch] of batches)if(batch.geometry===geo){scene.remove(batch);batch.dispose();batches.delete(bk);}
    for(const [gk,grp] of groupPool)if(grp.geometry===geo)groupPool.delete(gk);
    geo.dispose();geometries.delete(id);
   }
  };
  return g;
 }

 function render(list,view,width,height,fov,options={},now=performance.now()){
  let quality;
  if(qualityGovernor)quality=qualityGovernor.update(options.quality,now,width,height,devicePixelRatio);
  else{if(lastFrame){const frame=now-lastFrame;if(frame<100)frameAverage+=(frame-frameAverage)*.035}lastFrame=now;if(options.quality==='auto'){if(frameAverage>23){slowFrames++;fastFrames=0}else if(frameAverage<16.9){fastFrames++;slowFrames=0}else {slowFrames=0;fastFrames=0}if(slowFrames>90&&autoTier>0){autoTier--;slowFrames=0}if(fastFrames>360&&autoTier<2){autoTier++;fastFrames=0}}quality=options.quality==='auto'?tiers[autoTier]:options.quality;}
  if(capture){width=1280;height=720;}
  const scale=capture?1:qualityGovernor&&options.quality==='auto'?qualityGovernor.pixelRatio(quality,devicePixelRatio):quality==='low'?1:quality==='medium'?1.2:Math.min(devicePixelRatio||1,1.5);if(scale!==lastScale){renderer.setPixelRatio(scale);lastScale=scale}
  if(width!==lastW||height!==lastH||canvas.width!==Math.floor(width*scale)||canvas.height!==Math.floor(height*scale)){renderer.setSize(width,height,false);lastW=width;lastH=height}
  camera.aspect=width/height;camera.fov=fov;camera.updateProjectionMatrix();camera.position.fromArray(view.eye);
  lookTarget.set(view.target[0],view.target[1],view.target[2]);camera.lookAt(lookTarget);

  const vo=Array.isArray(view?.origin)?view.origin:[0,0,0];
  const origin=!capture&&Array.isArray(view?.origin)?view.origin:null;
  const ox=origin?origin[0]:0,oy=origin?origin[1]:0,oz=origin?origin[2]:0;
  const highView=Math.abs(view.eye[1])>45,isLow=quality==='low',isMed=quality==='medium',isHigh=!isLow&&!isMed;
  let isCoastTrack=false;
  for(let ci=0;ci<list.length;ci++){const cm=list[ci].mesh;if(cm&&(cm.isCoastTrackChunk||cm.pbrRole==='terrain-detail')){isCoastTrack=true;break;}}
  const s1Active=Boolean(s1Layer?.active&&isCoastTrack);
  if(activeEnvironment){
   const wantEnv=isLow?null:activeEnvironment,wantEnvInt=isLow?0:isMed?.45:(s1Active?.58:.62);
   if(scene.environment!==wantEnv)scene.environment=wantEnv;
   if(scene.environmentIntensity!==wantEnvInt)scene.environmentIntensity=wantEnvInt;
  }
  const wantHemi=isLow?hemisphereIntensity*1.18:(useAaaPbr?hemisphereIntensity*(highView?.15:.24):hemisphereIntensity);
  if(hemi.intensity!==wantHemi)hemi.intensity=wantHemi;

  if(!capture&&seaMaterials.length>0){
   const wn=pbrTextures.get('water:normal');
   if(wn){wn.offset.x=(now*.000020)%1;wn.offset.y=(now*.000014)%1;}
  }

  lightForward.copy(lookTarget).sub(camera.position);if(lightForward.lengthSq()<1e-6)lightForward.set(0,0,-1);else lightForward.normalize();
  lightLeft.crossVectors(worldUp,lightForward);if(lightLeft.lengthSq()<1e-6)lightLeft.set(1,0,0);else lightLeft.normalize();
  if(useAaaPbr){
   const wantSun=isLow?2.45:(highView?12.4:(s1Active?6.0:4.85));
   if(sun.intensity!==wantSun)sun.intensity=wantSun;
   if(highView){
    // Full-island coherent raking golden-hour shadow box (eliminates clipped dark disc blob in Shot 4!)
    sun.target.position.set(117-vo[0],-vo[1],3-vo[2]);
    sun.position.set(sun.target.position.x-106.27,sun.target.position.y+101.76,sun.target.position.z-456.91);
   }else{
    sun.target.position.copy(camera.position).addScaledVector(lightForward,s1Active?62:76);
    // Exact world-locked Pacific golden-hour sun vector (-0.2214, +0.2120, -0.9519), cos = 0.99999 with skybox & Radiance .hdr IBL
    sun.position.set(sun.target.position.x-57.56,sun.target.position.y+55.12,sun.target.position.z-247.49);
   }
  }else{
   sun.position.copy(camera.position).addScaledVector(lightLeft,34).addScaledVector(lightForward,30).addScaledVector(worldUp,62);
   sun.target.position.copy(camera.position).addScaledVector(lightForward,10);
  }
  sun.target.updateMatrixWorld();

  if(!isLow){
   const wantMap=isMed?1024:(s1Active&&!isSoftwareGl?4096:2048);
   if(sun.shadow.mapSize.x!==wantMap){
    sun.shadow.mapSize.set(wantMap,wantMap);
    if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
   }
   sun.shadow.radius=highView&&useAaaPbr?1.35:(isMed?1.6:(s1Active?1.85:2.2));
   sun.shadow.bias=highView&&useAaaPbr?-.00045:(s1Active?-.00018:-.00025);
   sun.shadow.normalBias=s1Active?.020:.035;
   const shadowHalfW=highView?(isMed?220:(useAaaPbr?380:215)):(isMed?30:(s1Active?82:(useAaaPbr?98:38))),shadowHalfH=highView?(isMed?175:(useAaaPbr?310:165)):(isMed?22:(s1Active?68:(useAaaPbr?80:28))),shadowNear=highView&&useAaaPbr?10:2,shadowFar=highView?(isMed?720:(useAaaPbr?960:560)):(isMed?290:(useAaaPbr?490:350));
   const shadowCamera=sun.shadow.camera;
   if(shadowCamera.right!==shadowHalfW||shadowCamera.top!==shadowHalfH||shadowCamera.far!==shadowFar||shadowCamera.near!==shadowNear){
    Object.assign(shadowCamera,{left:-shadowHalfW,right:shadowHalfW,top:shadowHalfH,bottom:-shadowHalfH,near:shadowNear,far:shadowFar});
    shadowCamera.updateProjectionMatrix();
   }
  }
  renderer.shadowMap.enabled=!isLow;
  if(isLow){
   renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=false;
  }else if(isMed&&!capture){
   renderer.shadowMap.autoUpdate=false;
   shadowFrame++;
   const wx=camera.position.x+ox,wy=camera.position.y+oy,wz=camera.position.z+oz;
   const sdx=wx-lastShadowPos.x,sdy=wy-lastShadowPos.y,sdz=wz-lastShadowPos.z;
   const moved=sdx*sdx+sdy*sdy+sdz*sdz>6.25||lastQuality!==quality;
   if(moved||shadowFrame%2===1){renderer.shadowMap.needsUpdate=true;lastShadowPos.set(wx,wy,wz);}
   else renderer.shadowMap.needsUpdate=false;
  }else{
   renderer.shadowMap.autoUpdate=true;
   if(lastQuality!==quality)renderer.shadowMap.needsUpdate=true;
  }
  lastQuality=quality;

  if(useAaaPbr)scene.fog.color.set(s1Active?(highView?'#c49572':'#dba87e'):(highView?'#4c82b0':'#6899c4'));
  scene.fog.near=s1Active?(highView?360:155):(highView?(useAaaPbr?2400:900):isLow?125:isMed?(useAaaPbr?650:148):(useAaaPbr?880:150));scene.fog.far=s1Active?(highView?2100:1150):(highView?(useAaaPbr?5600:1400):isLow?460:isMed?(useAaaPbr?2200:540):(useAaaPbr?3200:560));
  worldOriginU.value.set(vo[0],vo[1],vo[2]);
  seaTimeU.value=capture?0:(now*.001);
  seaFogColorU.value.copy(scene.fog.color);
  seaFogRangeU.value.set(scene.fog.near,scene.fog.far);
  sky.position.copy(camera.position);panorama?.update(camera);sky.visible=!panorama?.active;

  const epoch=++frameEpoch;activeGroups.length=0;
  const cullDecor=!capture&&!highView&&!isHigh;
  const ex=view.eye[0],ey=view.eye[1],ez=view.eye[2];
  const propMax2=isLow?115*115:175*175,smallMax2=isLow?70*70:110*110,petalMax2=32*32;
  let shadowCount=0;
  const shadowArr=contactShadow.mesh.instanceMatrix.array;
  const s1CarBodies=[],s1WheelRims=[],s1BrakeLamps=[],s1BrakeRotors=[];
  let s1FoliageGeo=null,s1FoliageMat=null;

  for(let idx=0;idx<list.length;idx++){
   const d=list[idx],mesh=d.mesh;
   if(!mesh.sourceIndices.length)continue;
   if(s1Active){
    if(mesh.isAaaCarBody&&(d.opacity??1)>=0.85){s1CarBodies.push(d);continue;}
    if(mesh.isAaaCarPart&&(d.opacity??1)>=0.85){if(mesh.pbrRole==='carlamp')s1BrakeLamps.push(d);continue;}
    if(mesh.isAaaWheelRim&&(d.opacity??1)>=0.85){s1WheelRims.push(d);continue;}
    if(mesh.isAaaWheelPart&&(d.opacity??1)>=0.85){if(mesh.pbrRole==='carrotor')s1BrakeRotors.push(d);continue;}
    const pr=mesh.pbrRole||'';
    if(mesh.isLegacyGantry||mesh.role==='guide'||pr==='terrain-detail'||pr==='turf'||pr==='cliff'||pr==='rock')continue;
    if(mesh.role==='prop'&&pr==='concrete')continue;
    if(pr==='foliage'){
     if(!s1FoliageGeo){s1FoliageGeo=geometry(mesh,null);s1FoliageMat=getMaterial('standard',mesh,1);}
     continue;
    }
   }
   if(isLow&&shadowCount<16&&mesh.paintable&&(d.opacity??1)>=1&&mesh.sourceIndices.length>=36){
    const m=d.m,fl=Math.hypot(m[0],m[1],m[2])||1,fx=m[0]/fl,fy=m[1]/fl,fz=m[2]/fl;
    let zx=-fz,zz=fx,zl=Math.hypot(zx,zz);if(zl<1e-5){zx=0;zz=1;zl=1;}zx/=zl;zz/=zl;
    const yx=-zz*fy,yy=zz*fx-zx*fz,yz=zx*fy,o=shadowCount*16;
    const baseY=roadSurfaceY(list,m[12],m[13],m[14]),jumpH=Math.max(0,m[13]-baseY);
    const sc=jumpH>.08?Math.max(.52,1/(1+(jumpH-.06)*.32)):1;
    shadowArr[o]=fx*sc;shadowArr[o+1]=fy*sc;shadowArr[o+2]=fz*sc;shadowArr[o+3]=0;
    shadowArr[o+4]=yx;shadowArr[o+5]=yy;shadowArr[o+6]=yz;shadowArr[o+7]=0;
    shadowArr[o+8]=zx*sc;shadowArr[o+9]=0;shadowArr[o+10]=zz*sc;shadowArr[o+11]=0;
    shadowArr[o+12]=m[12]+yx*.024;shadowArr[o+13]=baseY+yy*.024;shadowArr[o+14]=m[14]+yz*.024;shadowArr[o+15]=1;
    shadowCount++;
   }
   const role=mesh.role;
   if(!capture){
    if(isLow&&(role==='foam'||mesh.foamTexture||role==='petal'))continue;
    if(isMed&&role==='petal'){
     if(((d.petalIndex??idx)&1)!==0)continue;
     const m=d.m,dx=m[12]-ex,dy=m[13]-ey,dz=m[14]-ez;
     if(dx*dx+dy*dy+dz*dz>petalMax2)continue;
    }
    if(cullDecor&&(role==='prop'||d.decorProp)){
     const m=d.m,dx=m[12]-ex,dy=m[13]-ey,dz=m[14]-ez;
     if(dx*dx+dy*dy+dz*dz>(mesh.smallDecor?smallMax2:propMax2))continue;
    }
   }
   const unlit=Boolean(mesh.unlit);
   const highShadow=Boolean(useAaaPbr&&highView&&(role==='prop'||mesh.pbrRole==='rock'||mesh.pbrRole==='cliff'||mesh.pbrRole==='concrete'||mesh.pbrRole==='foliage'));
   const baseShadow=!unlit&&(Boolean(d.shadow)||highShadow);
   const effShadow=baseShadow&&!isLow&&!(isMed&&(role==='road'||mesh.smallDecor));
   const g=geometry(mesh,d.tint),opacity=d.opacity??1,key=g.id+':'+(baseShadow?1:0)+':'+opacity+(unlit?':u':'');
   let group=groupPool.get(key);
   if(!group){group={key,geometry:g,sample:mesh,shadow:effShadow,opacity,unlit,items:[],epoch:0};groupPool.set(key,group);}
   if(group.epoch!==epoch){group.epoch=epoch;group.items.length=0;group.sample=mesh;group.shadow=effShadow;activeGroups.push(group);}
   group.items.push(d);
  }

  for(const b of batches.values())b.visible=false;
  const tierShading=isLow&&shading==='standard'?'lambert':shading;

  for(let gi=0;gi<activeGroups.length;gi++){
   const g=activeGroups[gi],items=g.items,count=items.length,key=g.key;
   const material=getMaterial(tierShading,g.sample,g.opacity);
   let batch=batches.get(key);
   if(!batch||batch.instanceMatrix.count<count){
    if(batch){scene.remove(batch);batch.dispose();}
    const cap=Math.max(8,count<=4?count+4:Math.ceil(count*1.5)+8);
    batch=new THREE.InstancedMesh(g.geometry,material,cap);
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.frustumCulled=true;
    batch.receiveShadow=!g.unlit&&g.opacity>=1;
    batch._prevCount=0;
    batch._worldAnchored=false;
    batch._prevRefs=new Array(cap);
    scene.add(batch);
    batches.set(key,batch);
   }else if(batch.material!==material){
    batch.material=material;
   }
   batch.count=count;
   batch.castShadow=!g.unlit&&g.shadow&&!isLow;
   batch.receiveShadow=!g.unlit&&g.opacity>=1&&!isLow;
   batch.visible=true;
   const seaDrop=(s1Active&&g.sample?.pbrRole==='sea')?(s1Layer.seaLevelY-(-0.32)):0;
   batch.position.set(-ox,-oy+seaDrop,-oz);

   const anchored=Boolean(origin),arr=batch.instanceMatrix.array,refs=batch._prevRefs;
   let dirty=batch._prevCount!==count||batch._worldAnchored!==anchored;
   if(!dirty){
    for(let i=0;i<count;i++){
     const item=items[i],wm=anchored?item.worldM:null;
     if(wm&&refs[i]===wm)continue;
     const m=wm||item.m,o=i*16;
     const tx=wm||!anchored?m[12]:m[12]+ox,ty=wm||!anchored?m[13]:m[13]+oy,tz=wm||!anchored?m[14]:m[14]+oz;
     if(
      arr[o]!==m[0]||arr[o+1]!==m[1]||arr[o+2]!==m[2]||arr[o+3]!==m[3]||
      arr[o+4]!==m[4]||arr[o+5]!==m[5]||arr[o+6]!==m[6]||arr[o+7]!==m[7]||
      arr[o+8]!==m[8]||arr[o+9]!==m[9]||arr[o+10]!==m[10]||arr[o+11]!==m[11]||
      Math.abs(arr[o+12]-tx)>1e-4||Math.abs(arr[o+13]-ty)>1e-4||Math.abs(arr[o+14]-tz)>1e-4||
      arr[o+15]!==m[15]
     ){dirty=true;break;}
    }
   }
   if(dirty){
    for(let i=0,o=0;i<count;i++,o+=16){
     const item=items[i],wm=anchored?item.worldM:null,m=wm||item.m;
     refs[i]=wm||null;
     arr[o]=m[0];arr[o+1]=m[1];arr[o+2]=m[2];arr[o+3]=m[3];
     arr[o+4]=m[4];arr[o+5]=m[5];arr[o+6]=m[6];arr[o+7]=m[7];
     arr[o+8]=m[8];arr[o+9]=m[9];arr[o+10]=m[10];arr[o+11]=m[11];
     if(wm||!anchored){arr[o+12]=m[12];arr[o+13]=m[13];arr[o+14]=m[14];}
     else{arr[o+12]=m[12]+ox;arr[o+13]=m[13]+oy;arr[o+14]=m[14]+oz;}
     arr[o+15]=m[15];
    }
    batch._prevCount=count;
    batch._worldAnchored=anchored;
    batch.instanceMatrix.needsUpdate=true;
    updateBatchSphere(batch,count);
   }
  }
  if(s1Layer){
   s1Layer.updateFrame({
    isCoastTrack,
    viewOrigin:vo,
    carBodies:s1CarBodies,
    wheelRims:s1WheelRims,
    brakeLamps:s1BrakeLamps,
    brakeRotors:s1BrakeRotors,
    anchored:Boolean(origin),
    ox,oy,oz,
    foliageGeo:s1FoliageGeo,
    foliageMat:s1FoliageMat,
    isLow,
   });
  }
  if(pbrLoaded&&!pbrPrewarmed){pbrPrewarmed=true;try{renderer.compile(scene,camera);}catch{}}
  if(isLow&&shadowCount>0){
   contactShadow.mesh.count=shadowCount;
   contactShadow.mesh.visible=true;
   contactShadow.mesh.instanceMatrix.needsUpdate=true;
   if(!contactShadow.inScene){scene.add(contactShadow.mesh);contactShadow.inScene=true;}
  }else{
   if(contactShadow.inScene){scene.remove(contactShadow.mesh);contactShadow.inScene=false;}
   contactShadow.mesh.visible=false;
   contactShadow.mesh.count=0;
  }
  if(!isLow&&post){
   const pw=Math.max(1,canvas.width||Math.floor(width*scale)),ph=Math.max(1,canvas.height||Math.floor(height*scale));
   post.ensureSize(pw,ph);
   renderer.setRenderTarget(post.hdrRt);
   renderer.render(scene,camera);
   const mainCalls=renderer.info.render.calls,mainTris=renderer.info.render.triangles;
   const bw=Math.max(1,pw>>1),bh=Math.max(1,ph>>1);
   const prevAuto=renderer.shadowMap.autoUpdate;renderer.shadowMap.autoUpdate=false;
   post.prefilterMat.uniforms.tHdr.value=post.hdrRt.texture;
   post.prefilterMat.uniforms.uTexel.value.set(1/pw,1/ph);
   post.quadMesh.material=post.prefilterMat;
   renderer.setRenderTarget(post.bloomA);
   renderer.render(post.quadScene,post.quadCam);
   post.blurMat.uniforms.tSrc.value=post.bloomA.texture;
   post.blurMat.uniforms.uDir.value.set(1/bw,0);
   post.quadMesh.material=post.blurMat;
   renderer.setRenderTarget(post.bloomB);
   renderer.render(post.quadScene,post.quadCam);
   post.blurMat.uniforms.tSrc.value=post.bloomB.texture;
   post.blurMat.uniforms.uDir.value.set(0,1/bh);
   renderer.setRenderTarget(post.bloomA);
   renderer.render(post.quadScene,post.quadCam);
   const tanHalf=Math.tan((fov*Math.PI)/360);
   post.compMat.uniforms.tHdr.value=post.hdrRt.texture;
   post.compMat.uniforms.tDepth.value=post.hdrRt.depthTexture;
   post.compMat.uniforms.tBloom.value=post.bloomA.texture;
   post.compMat.uniforms.uTexel.value.set(1/pw,1/ph);
   post.compMat.uniforms.uNearFar.value.set(camera.near,camera.far);
   post.compMat.uniforms.uProjScale.value.set(tanHalf*camera.aspect,tanHalf);
   post.compMat.uniforms.uExposure.value=renderer.toneMappingExposure;
   post.compMat.uniforms.uAoStrength.value=highView?0:(isMed?.38:.54);
   post.quadMesh.material=post.compMat;
   renderer.setRenderTarget(null);
   renderer.render(post.quadScene,post.quadCam);
   renderer.shadowMap.autoUpdate=prevAuto;
   renderer.info.render.calls=mainCalls;
   renderer.info.render.triangles=mainTris;
   return {drawCalls:mainCalls,triangles:mainTris,effectiveQuality:quality};
  }
  renderer.render(scene,camera);
  return {drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,effectiveQuality:quality};
 }
 const s1Ready=s1Layer?s1Layer.ready:Promise.resolve({status:'disabled'});
 const combinedReady=panorama?Promise.all([panorama.ready,pbrReady,s1Ready]).then(([skyStatus])=>skyStatus):Promise.all([pbrReady,s1Ready]).then(([p])=>p);
 return {render,renderer,scene,geometries,materials,batches,contactShadow:contactShadow.mesh,assetsReady:combinedReady,get skyReady(){return Boolean(panorama?.active);},get pbrReady(){return pbrLoaded;},disposeSky:releaseSky};
}
