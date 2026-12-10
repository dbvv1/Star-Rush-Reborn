import * as THREE from 'three';
import {createSkyPanorama} from './sky-panorama.js';
export function createThreeBackend(canvas,{shading='toon',hemisphereIntensity=2.2,skyPanorama=null,capture=false,makeQualityGovernor=null}={}){
 if(!['toon','lambert'].includes(shading))throw new Error('Unknown shading model: '+shading);
 if(!Number.isFinite(hemisphereIntensity)||hemisphereIntensity<0)throw new Error('Invalid hemisphere intensity');
 let renderer,phase='context';
 try{
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false,...(capture?{preserveDrawingBuffer:true}:{})});
  if(!context){console.warn('[Star Rush WebGL] webgl2 context unavailable; returning null for fallback handling');return null}
  phase='renderer';renderer=new THREE.WebGLRenderer({canvas,context,antialias:true,alpha:false,powerPreference:'default',preserveDrawingBuffer:capture});
 }catch(e){console.warn('[Star Rush WebGL] '+phase+' initialization failed; returning null for fallback handling:',e?.message||String(e));return null}
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.setPixelRatio(capture?1:Math.min(devicePixelRatio||1,1.5));
 const scene=new THREE.Scene();scene.fog=new THREE.Fog('#cbddec',125,460);
 const camera=new THREE.PerspectiveCamera(62,1,.12,850),hemi=new THREE.HemisphereLight('#e7f4ff','#a08ba5',hemisphereIntensity),sun=new THREE.DirectionalLight('#fff0de',2.4);sun.position.set(-30,60,25);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-55,right:55,top:45,bottom:-45,near:1,far:160});sun.shadow.bias=-.0004;scene.add(hemi,sun,sun.target);
 const tones=shading==='toon'?new THREE.DataTexture(new Uint8Array([95,145,195,245]),4,1,THREE.RedFormat):null;if(tones){tones.minFilter=THREE.NearestFilter;tones.magFilter=THREE.NearestFilter;tones.needsUpdate=true;}
 const batches=new Map(),materials=new Map(),geometries=new Map(),groupPool=new Map(),activeGroups=[],lookTarget=new THREE.Vector3();
 let sphereCap=64,sphereCx=new Float64Array(sphereCap),sphereCy=new Float64Array(sphereCap),sphereCz=new Float64Array(sphereCap),sphereR=new Float64Array(sphereCap);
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
 const sky=new THREE.Mesh(new THREE.SphereGeometry(650,16,8),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{top:{value:new THREE.Color('#8fbee6')},bottom:{value:new THREE.Color('#f0e8f0')}},vertexShader:'varying vec3 vDirection;void main(){vDirection=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'varying vec3 vDirection;uniform vec3 top,bottom;void main(){float h=smoothstep(-.05,.8,normalize(vDirection).y);gl_FragColor=vec4(mix(bottom,top,h),1.0);}'}));sky.renderOrder=-100;scene.add(sky);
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
 const releaseSky=()=>{qualityGovernor?.dispose();panorama?.dispose();contactShadow.tex.dispose();contactShadow.geo.dispose();contactShadow.mat.dispose();globalThis.removeEventListener?.('pagehide',onPageHide);canvas.removeEventListener?.('webglcontextlost',releaseSky);};
 const onPageHide=event=>{if(!event.persisted)releaseSky();};
 if(panorama||qualityGovernor){globalThis.addEventListener?.('pagehide',onPageHide);canvas.addEventListener?.('webglcontextlost',releaseSky);}
 let nextId=1,frameEpoch=0,lastW=0,lastH=0,lastScale=0,lastFrame=0,frameAverage=16.7,slowFrames=0,fastFrames=0,autoTier=2;const tiers=['low','medium','high'];
 function geometry(mesh,paint){
  if(!mesh.renderId)mesh.renderId=nextId++;const key=mesh.renderId+':'+(mesh.paintable&&paint?paint:'');if(geometries.has(key))return geometries.get(key);
  const data=mesh.sourceData,verts=(data.length/10)|0;
  const positions=new Float32Array(verts*3),normals=new Float32Array(verts*3),colors=new Float32Array(verts*3);
  const tint=mesh.paintable&&paint?new THREE.Color(paint):null;
  for(let v=0,i=0,p=0;v<verts;v++,i+=10,p+=3){
   positions[p]=data[i];positions[p+1]=data[i+1];positions[p+2]=data[i+2];
   normals[p]=data[i+3];normals[p+1]=data[i+4];normals[p+2]=data[i+5];
   const r=data[i+6],gg=data[i+7],b=data[i+8];
   if(tint&&gg-r>.14&&b-r>.2){colors[p]=tint.r;colors[p+1]=tint.g;colors[p+2]=tint.b;}
   else{colors[p]=r;colors[p+1]=gg;colors[p+2]=b;}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));
  g.setIndex(mesh.sourceIndices instanceof Uint32Array||mesh.sourceIndices instanceof Uint16Array?new THREE.BufferAttribute(mesh.sourceIndices,1):Array.from(mesh.sourceIndices));
  g.computeBoundingSphere();geometries.set(key,g);
  mesh.onDispose=()=>{
   for(const [id,geo] of geometries)if(id.startsWith(mesh.renderId+':')){
    for(const [bk,batch] of batches)if(batch.geometry===geo){scene.remove(batch);batch.dispose();batches.delete(bk)}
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
  sky.position.copy(camera.position);panorama?.update(camera);sky.visible=!panorama?.active;
  const epoch=++frameEpoch;activeGroups.length=0;const isLow=quality==='low';
  let shadowCount=0;
  const shadowArr=contactShadow.mesh.instanceMatrix.array;
  for(let idx=0;idx<list.length;idx++){
   const d=list[idx],mesh=d.mesh;if(!mesh.sourceIndices.length)continue;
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
   const g=geometry(mesh,d.tint),opacity=d.opacity??1,unlit=Boolean(mesh.unlit),effShadow=!unlit&&!isLow&&Boolean(d.shadow),key=g.id+':'+(effShadow?1:0)+':'+opacity+(unlit?':u':'');
   let group=groupPool.get(key);
   if(!group){group={key,geometry:g,shadow:effShadow,opacity,unlit,items:[],epoch:0};groupPool.set(key,group);}
   if(group.epoch!==epoch){group.epoch=epoch;group.items.length=0;activeGroups.push(group);}
   group.items.push(d);
  }
  for(const b of batches.values())b.visible=false;
  const origin=!capture&&Array.isArray(view?.origin)?view.origin:null;
  const ox=origin?origin[0]:0,oy=origin?origin[1]:0,oz=origin?origin[2]:0;
  for(let gi=0;gi<activeGroups.length;gi++){
   const g=activeGroups[gi],items=g.items,count=items.length,key=g.key;
   let batch=batches.get(key);
   if(!batch||batch.instanceMatrix.count<count){
    if(batch){scene.remove(batch);batch.dispose()}
    const matKey=g.unlit?'u:'+g.opacity:String(g.opacity);
    let material=materials.get(matKey);
    if(!material){
     const params={vertexColors:true,transparent:g.opacity<1,opacity:g.opacity,depthWrite:g.opacity>=1};
     material=g.unlit?new THREE.MeshBasicMaterial(params):shading==='lambert'?new THREE.MeshLambertMaterial(params):new THREE.MeshToonMaterial({...params,gradientMap:tones});
     materials.set(matKey,material);
    }
    const cap=Math.max(4,count+8);
    batch=new THREE.InstancedMesh(g.geometry,material,cap);
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);batch.frustumCulled=true;batch.receiveShadow=!g.unlit&&g.opacity>=1;
    batch._prevCount=0;batch._worldAnchored=false;batch._prevRefs=new Array(cap);
    scene.add(batch);batches.set(key,batch);
   }
   batch.count=count;batch.castShadow=!g.unlit&&g.shadow&&!isLow;batch.visible=true;
   batch.position.set(-ox,-oy,-oz);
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
    batch._prevCount=count;batch._worldAnchored=anchored;batch.instanceMatrix.needsUpdate=true;
    updateBatchSphere(batch,count);
   }
  }
  if(isLow&&shadowCount>0){
   contactShadow.mesh.count=shadowCount;contactShadow.mesh.visible=true;contactShadow.mesh.instanceMatrix.needsUpdate=true;
   if(!contactShadow.inScene){scene.add(contactShadow.mesh);contactShadow.inScene=true;}
  }else{
   if(contactShadow.inScene){scene.remove(contactShadow.mesh);contactShadow.inScene=false;}
   contactShadow.mesh.visible=false;contactShadow.mesh.count=0;
  }
  renderer.shadowMap.enabled=!isLow;renderer.render(scene,camera);return {drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,effectiveQuality:quality};
 }
 return {render,renderer,scene,batches,materials,geometries,contactShadow:contactShadow.mesh,assetsReady:panorama?.ready??Promise.resolve({status:'disabled'}),get skyReady(){return Boolean(panorama?.active);},disposeSky:releaseSky};
}
