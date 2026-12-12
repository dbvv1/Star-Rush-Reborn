import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

function cloneGeoMirroredZ(srcGeo) {
  const g = srcGeo.clone();
  const pos = g.getAttribute('position');
  if (pos) {
    const arr = Float32Array.from(pos.array);
    for (let i = 2; i < arr.length; i += 3) arr[i] = -arr[i];
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  }
  const nrm = g.getAttribute('normal');
  if (nrm) {
    const arr = Float32Array.from(nrm.array);
    for (let i = 2; i < arr.length; i += 3) arr[i] = -arr[i];
    g.setAttribute('normal', new THREE.BufferAttribute(arr, 3));
  }
  const tan = g.getAttribute('tangent');
  if (tan && tan.itemSize === 4) {
    const arr = Float32Array.from(tan.array);
    for (let i = 0; i + 3 < arr.length; i += 4) {
      arr[i + 2] = -arr[i + 2];
      arr[i + 3] = -arr[i + 3];
    }
    g.setAttribute('tangent', new THREE.BufferAttribute(arr, 4));
  }
  if (g.index) {
    const idx = g.index.array.slice();
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  } else if (pos) {
    const count = pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (const attrName of ['position', 'normal', 'tangent', 'uv', 'uv1']) {
        const attr = g.getAttribute(attrName);
        if (!attr) continue;
        const isz = attr.itemSize, a = attr.array;
        for (let c = 0; c < isz; c++) {
          const o1 = (i + 1) * isz + c, o2 = (i + 2) * isz + c;
          const tmp = a[o1]; a[o1] = a[o2]; a[o2] = tmp;
        }
      }
    }
  }
  g.computeBoundingSphere();
  return g;
}

function ensureUv1(geo) {
  const uv = geo.getAttribute('uv');
  if (uv && !geo.getAttribute('uv1')) geo.setAttribute('uv1', uv);
}

function createMicroFlakeNormalTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < size * size; i++) {
    const nx = (rnd() - 0.5) * 0.08, ny = (rnd() - 0.5) * 0.08;
    const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
    data[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 28);
  tex.needsUpdate = true;
  return tex;
}

export function createS1CoastLayer({
  renderer,
  scene,
  isSoftwareGl = false,
  parseRadianceHdr,
  onEnvReady,
  onSkyReady,
  onAsphaltMapsReady,
  onShoreSdfReady,
}) {
  const worldRoot = new THREE.Group();
  worldRoot.name = 'S1_Coast_World_Root';
  worldRoot.visible = false;
  scene.add(worldRoot);

  const carsRoot = new THREE.Group();
  carsRoot.name = 'S1_Supercar_Pool_Root';
  carsRoot.visible = false;
  scene.add(carsRoot);

  const ownedDisposables = [];
  const texMap = new Map();
  const s1WorldOriginU = {value: new THREE.Vector3()};
  let active = false;
  let disposed = false;
  let placementsData = null;
  let carTemplate = null;
  const carPool = [];
  const flakeTex = createMicroFlakeNormalTexture();
  ownedDisposables.push(flakeTex);

  // Shared car underbody + 4-tire contact-patch ambient occlusion decal (grounds every supercar onto tarmac!)
  const carContactAoGeo = new THREE.PlaneGeometry(4.22, 2.34);
  carContactAoGeo.rotateX(-Math.PI / 2);
  carContactAoGeo.translate(0.02, 0.024, 0);
  const carContactAoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
    vertexShader: `varying vec2 vUv;
void main(){
 vUv=uv;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`,
    fragmentShader: `varying vec2 vUv;
void main(){
 vec2 p=(vUv-0.5)*vec2(4.22,2.34);
 vec2 q=abs(p)-vec2(1.36,0.68);
 float chassisD=length(max(q,0.0))+min(max(q.x,q.y),0.0);
 float aChassis=smoothstep(0.56,-0.14,chassisD)*0.72;
 float aTires=0.0;
 vec2 w0=p-vec2( 1.06,-0.755); aTires=max(aTires,smoothstep(0.42,0.04,length(w0/vec2(1.15,0.68)))*0.88);
 vec2 w1=p-vec2( 1.06, 0.755); aTires=max(aTires,smoothstep(0.42,0.04,length(w1/vec2(1.15,0.68)))*0.88);
 vec2 w2=p-vec2(-1.02,-0.755); aTires=max(aTires,smoothstep(0.42,0.04,length(w2/vec2(1.15,0.68)))*0.88);
 vec2 w3=p-vec2(-1.02, 0.755); aTires=max(aTires,smoothstep(0.42,0.04,length(w3/vec2(1.15,0.68)))*0.88);
 float a=max(aChassis,aTires);
 if(a<0.012)discard;
 gl_FragColor=vec4(0.010,0.013,0.020,a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
  ownedDisposables.push(carContactAoGeo, carContactAoMat);

  // Shared forward twin-beam headlamp tarmac projection (+X nose) & rear ruby brake-light tarmac reflection (-X tail)
  const carHeadlampPoolGeo = new THREE.PlaneGeometry(8.2, 3.6);
  carHeadlampPoolGeo.rotateX(-Math.PI / 2);
  carHeadlampPoolGeo.translate(5.55, 0.032, 0);
  const carHeadlampPoolMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: `varying vec2 vUv;
void main(){
 vUv=uv;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`,
    fragmentShader: `varying vec2 vUv;
void main(){
 float fwd=vUv.x;
 float lat=(vUv.y-0.5)*3.6;
 float spread=0.34+fwd*0.86;
 float bL=exp(-pow((lat+0.62)/spread,2.0));
 float bR=exp(-pow((lat-0.62)/spread,2.0));
 float beam=(bL+bR)*smoothstep(0.0,0.08,fwd)*pow(max(0.0,1.0-fwd),1.65)*0.18;
 if(beam<0.004)discard;
 gl_FragColor=vec4(vec3(1.0,0.92,0.78)*beam,beam);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });

  const carTaillampPoolGeo = new THREE.PlaneGeometry(3.2, 2.6);
  carTaillampPoolGeo.rotateX(-Math.PI / 2);
  carTaillampPoolGeo.translate(-2.75, 0.030, 0);
  ownedDisposables.push(carHeadlampPoolGeo, carHeadlampPoolMat, carTaillampPoolGeo);

  const maxAniso = Math.min(16, renderer.capabilities?.getMaxAnisotropy?.() || 8);

  function loadTex(url, isSrgb, repeat = 1) {
    const loader = new THREE.TextureLoader();
    return new Promise(resolve => {
      loader.load(
        url,
        tex => {
          if (disposed) { tex.dispose?.(); resolve(null); return; }
          tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          if (repeat !== 1) tex.repeat.set(repeat, repeat);
          tex.anisotropy = maxAniso;
          tex.needsUpdate = true;
          ownedDisposables.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
  }

  function loadGlb(url) {
    const loader = new GLTFLoader();
    return new Promise(resolve => {
      loader.load(url, gltf => resolve(disposed ? null : gltf), undefined, () => resolve(null));
    });
  }

  function makeSurfaceMat(roleKey, fallbackHex, extra = {}) {
    const alb = texMap.get(`${roleKey}:albedo`);
    const nor = texMap.get(`${roleKey}:normal`);
    const orm = texMap.get(`${roleKey}:orm`);
    const params = {
      color: new THREE.Color(alb ? (extra.tintHex || '#ffffff') : fallbackHex),
      roughness: extra.roughness ?? 0.82,
      metalness: extra.metalness ?? 0.0,
      envMapIntensity: extra.envMapIntensity ?? 0.95,
      ...(alb ? {map: alb} : {}),
      ...(nor ? {normalMap: nor, normalScale: new THREE.Vector2(extra.normalScale ?? 1.15, extra.normalScale ?? 1.15)} : {}),
      ...(orm ? {aoMap: orm, aoMapIntensity: extra.aoIntensity ?? 0.92, roughnessMap: orm} : {}),
    };
    const mat = extra.clearcoat
      ? new THREE.MeshPhysicalMaterial({...params, clearcoat: extra.clearcoat, clearcoatRoughness: extra.clearcoatRoughness ?? 0.25})
      : new THREE.MeshStandardMaterial(params);
    ownedDisposables.push(mat);
    return mat;
  }

  function buildPeninsula(gltf, seaLevelY) {
    // Unified zero-sawtooth 4-biome per-pixel Height-Winner Splatmap (Nano Banana 2K turf + 2K cliff + 2K sand + 2K stone verge)
    const turfAlb = texMap.get('turf:albedo') || texMap.get('sand:albedo');
    const turfNor = texMap.get('turf:normal') || texMap.get('sand:normal');
    const turfOrm = texMap.get('turf:orm') || texMap.get('sand:orm');
    const cliffAlb = texMap.get('cliff:albedo') || turfAlb;
    const sandAlb = texMap.get('sand:albedo') || turfAlb;
    const stoneAlb = texMap.get('stone:albedo') || cliffAlb;

    const splatMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.78,
      ...(turfAlb ? {map: turfAlb} : {color: new THREE.Color('#6b834e')}),
      ...(turfNor ? {normalMap: turfNor, normalScale: new THREE.Vector2(0.95, 0.95)} : {}),
      ...(turfOrm ? {aoMap: turfOrm, aoMapIntensity: 0.88, roughnessMap: turfOrm} : {}),
    });

    if (turfAlb && cliffAlb && sandAlb) {
      splatMat.customProgramCacheKey = () => 's1-unified-peninsula-splat-v2';
      splatMat.onBeforeCompile = shader => {
        shader.uniforms.uS1WorldOrigin = s1WorldOriginU;
        shader.uniforms.uCliffMap = {value: cliffAlb};
        shader.uniforms.uSandMap = {value: sandAlb};
        shader.uniforms.uStoneMap = {value: stoneAlb};
        shader.uniforms.uSeaLevelY = {value: seaLevelY};
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec3 s1Weights;\nuniform vec3 uS1WorldOrigin;\nvarying vec3 vPenWPos;\nvarying vec3 vPenWNorm;\nvarying vec3 vS1Weights;'
          )
          .replace(
            '#include <worldpos_vertex>',
            '#include <worldpos_vertex>\nvec4 s1Wp=modelMatrix*vec4(transformed,1.0);\nvPenWPos=s1Wp.xyz+uS1WorldOrigin;\nvPenWNorm=normalize(mat3(modelMatrix)*objectNormal);\nvS1Weights=s1Weights;'
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform sampler2D uCliffMap;
uniform sampler2D uSandMap;
uniform sampler2D uStoneMap;
uniform float uSeaLevelY;
varying vec3 vPenWPos;
varying vec3 vPenWNorm;
varying vec3 vS1Weights;
float penHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float penNoise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 f=f*f*(3.0-2.0*f);
 return mix(mix(penHash(i),penHash(i+vec2(1.0,0.0)),f.x),mix(penHash(i+vec2(0.0,1.0)),penHash(i+vec2(1.0,1.0)),f.x),f.y);
}`
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
vec2 pXz=vPenWPos.xz;
float nMacro=penNoise(pXz*0.032)*0.60+penNoise(pXz*0.095+vec2(5.1,-3.7))*0.40;
float nFine=penNoise(pXz*0.36)*0.65+penNoise(pXz*1.15)*0.35;
mat2 rotMacro=mat2(0.82,-0.57,0.57,0.82);
vec3 turfMacro=texture2D(map,rotMacro*pXz*0.026).rgb;
vec3 cTurf=mix(diffuseColor.rgb,turfMacro,0.38)*mix(vec3(0.84,0.90,0.74),vec3(1.16,1.10,0.84),nMacro);
cTurf*=0.88+0.24*nFine;
vec2 cliffUv=vec2((pXz.x*0.74+pXz.y*0.67)*0.095,vPenWPos.y*0.135+nMacro*0.35);
vec3 cCliff=texture2D(uCliffMap,cliffUv).rgb*mix(vec3(0.92,0.86,0.78),vec3(1.14,1.04,0.90),0.5+0.5*sin(vPenWPos.y*1.6+nMacro*2.4));
vec3 cSand=texture2D(uSandMap,pXz*0.115).rgb*mix(vec3(1.02,0.94,0.80),vec3(1.14,1.06,0.92),nFine);
float wetShore=1.0-smoothstep(uSeaLevelY-0.15,uSeaLevelY+0.78,vPenWPos.y+(nFine-0.5)*0.22);
cSand*=mix(vec3(1.0),vec3(0.56,0.50,0.42),wetShore);
vec3 cStone=texture2D(uStoneMap,pXz*0.24).rgb*mix(vec3(0.86,0.83,0.78),vec3(1.04,1.00,0.93),nFine);
float slopeTerm=smoothstep(0.88,0.56,vPenWNorm.y+(nFine-0.5)*0.12);
float shoreElev=1.0-smoothstep(uSeaLevelY+0.25,uSeaLevelY+1.65,vPenWPos.y+(nMacro-0.5)*0.55);
float hTurf=0.48+(nMacro-0.5)*0.18;
float hCliff=max(vS1Weights.x,slopeTerm)*0.96+(1.0-nFine)*0.16;
float hSand=max(vS1Weights.y,shoreElev*(1.0-hCliff*0.82))*0.94+(nFine-0.5)*0.15;
float hVerge=vS1Weights.z*0.86+(nFine-0.5)*0.14;
float hMax=max(max(hTurf,hCliff),max(hSand,hVerge));
float eT=exp((hTurf-hMax)/0.092);
float eC=exp((hCliff-hMax)/0.092);
float eS=exp((hSand-hMax)/0.092);
float eV=exp((hVerge-hMax)/0.092);
float eSum=eT+eC+eS+eV+1e-5;
diffuseColor.rgb=(cTurf*eT+cCliff*eC+cSand*eS+cStone*eV)/eSum;`
          );
      };
    }
    ownedDisposables.push(splatMat);

    gltf.scene.traverse(node => {
      if (!node.isMesh) return;
      ensureUv1(node.geometry);
      const colAttr = node.geometry.getAttribute('color');
      const vCount = node.geometry.getAttribute('position')?.count || 0;
      const wArr = new Float32Array(vCount * 3);
      if (colAttr) {
        for (let i = 0; i < vCount; i++) {
          wArr[i * 3] = colAttr.getX(i);
          wArr[i * 3 + 1] = colAttr.getY(i);
          wArr[i * 3 + 2] = colAttr.getZ(i);
        }
        node.geometry.deleteAttribute('color');
      }
      node.geometry.setAttribute('s1Weights', new THREE.BufferAttribute(wArr, 3));
      node.material = splatMat;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    worldRoot.add(gltf.scene);
  }

  function buildArchitectureInstances(gltf, placements) {
    const pineFolMat = (() => {
      const alb = texMap.get('pine:albedo');
      const nor = texMap.get('pine:normal') || texMap.get('turf:normal');
      const orm = texMap.get('pine:orm') || texMap.get('turf:orm');
      const m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(alb ? '#dce8cc' : '#3b5b2e'),
        roughness: 0.76,
        metalness: 0.0,
        envMapIntensity: 0.74,
        side: THREE.DoubleSide,
        ...(alb ? {map: alb, alphaTest: 0.42, alphaToCoverage: true} : {}),
        ...(nor ? {normalMap: nor, normalScale: new THREE.Vector2(1.15, 1.15)} : {}),
        ...(orm ? {aoMap: orm, aoMapIntensity: 0.65, roughnessMap: orm} : {}),
      });
      m.customProgramCacheKey = () => 's1-pine-foliage-v3';
      m.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vPineLocal;\nvarying vec3 vPineWPos;')
          .replace(
            '#include <worldpos_vertex>',
            '#include <worldpos_vertex>\nvPineLocal=transformed;\nvec4 pWp=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\npWp=instanceMatrix*pWp;\n#endif\npWp=modelMatrix*pWp;\nvPineWPos=pWp.xyz;'
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vPineLocal;\nvarying vec3 vPineWPos;')
          .replace(
            '#include <map_fragment>',
            '#include <map_fragment>\nfloat crownT=clamp((vPineLocal.y-0.4)/5.4,0.0,1.0);\nfloat microClump=0.88+0.24*fract(sin(dot(floor(vPineLocal*6.5),vec3(12.9898,78.233,37.719)))*43758.5453);\ndiffuseColor.rgb*=mix(vec3(0.68,0.74,0.62),vec3(1.18,1.14,0.94),crownT)*microClump;'
          )
          .replace(
            '#include <opaque_fragment>',
            '#include <opaque_fragment>\nvec3 pSun=normalize(vec3(-0.2214,0.2120,-0.9519));\nvec3 pView=normalize(vPineWPos-cameraPosition);\nfloat pBack=pow(max(dot(pView,pSun),0.0),2.2);\ngl_FragColor.rgb+=diffuseColor.rgb*vec3(0.45,0.34,0.14)*(0.14+0.58*pBack);'
          );
      };
      ownedDisposables.push(m);
      return m;
    })();

    const archMaterials = {
      Mat_Plaster: makeSurfaceMat('plaster', '#dfd5c5', {roughness: 0.80, normalScale: 1.05, envMapIntensity: 0.88}),
      Mat_RoofTile: makeSurfaceMat('rooftile', '#2b3544', {roughness: 0.36, clearcoat: 0.28, clearcoatRoughness: 0.22, normalScale: 1.35, envMapIntensity: 1.25}),
      Mat_Timber: makeSurfaceMat('timber', '#6d472b', {roughness: 0.68, normalScale: 1.15, envMapIntensity: 0.85}),
      Mat_StoneWall: makeSurfaceMat('stone', '#8a857c', {roughness: 0.88, normalScale: 1.30, envMapIntensity: 0.78}),
      Mat_PineBark: makeSurfaceMat('timber', '#4c3626', {tintHex: '#7d634d', roughness: 0.88, normalScale: 1.45, envMapIntensity: 0.55}),
      Mat_PineFoliage: pineFolMat,
      Mat_WindowWarmLit: (() => {
        const m = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#1a222e'),
          emissive: new THREE.Color('#ff9d42'),
          emissiveIntensity: 1.75,
          roughness: 0.06,
          metalness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 2.35,
        });
        ownedDisposables.push(m);
        return m;
      })(),
      Mat_DarkMetal: (() => {
        const m = new THREE.MeshStandardMaterial({color: '#1e242d', roughness: 0.32, metalness: 0.82, envMapIntensity: 1.55});
        ownedDisposables.push(m);
        return m;
      })(),
      Mat_GalvanizedSteel: (() => {
        const m = new THREE.MeshStandardMaterial({color: '#b8c2ce', roughness: 0.24, metalness: 0.88, envMapIntensity: 1.85});
        ownedDisposables.push(m);
        return m;
      })(),
      Mat_AwningTerracotta: (() => {
        const m = new THREE.MeshStandardMaterial({color: '#a83628', roughness: 0.78, metalness: 0.02, envMapIntensity: 0.75});
        ownedDisposables.push(m);
        return m;
      })(),
      Mat_AwningNavy: (() => {
        const m = new THREE.MeshStandardMaterial({color: '#1f4160', roughness: 0.78, metalness: 0.02, envMapIntensity: 0.75});
        ownedDisposables.push(m);
        return m;
      })(),
      Mat_SignAmberReflective: (() => {
        const m = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#ffc024'),
          emissive: new THREE.Color('#ff9408'),
          emissiveIntensity: 1.35,
          roughness: 0.16,
          metalness: 0.22,
          envMapIntensity: 1.5,
        });
        ownedDisposables.push(m);
        return m;
      })(),
    };

    const assetPrims = new Map();
    for (const rootChild of gltf.scene.children) {
      const kind = rootChild.name;
      const prims = [];
      rootChild.updateMatrixWorld(true);
      rootChild.traverse(n => {
        if (!n.isMesh) return;
        const g = n.geometry.clone();
        g.applyMatrix4(n.matrixWorld);
        ensureUv1(g);
        ownedDisposables.push(g);
        const mname = n.material?.name || '';
        prims.push({geometry: g, material: archMaterials[mname] || archMaterials.Mat_Plaster});
      });
      if (prims.length) assetPrims.set(kind, prims);
    }

    const allItems = [
      ...(placements.buildings || []),
      ...(placements.signs || []),
      ...(placements.gantry ? [placements.gantry] : []),
      ...(placements.pines || []),
      ...(placements.shrubs || []),
      ...(placements.streetlights || []),
      ...(placements.boats || []),
    ];
    const byKind = new Map();
    for (const item of allItems) {
      if (!byKind.has(item.kind)) byKind.set(item.kind, []);
      byKind.get(item.kind).push(item);
    }

    const pineAlb = texMap.get('pine:albedo');
    const pineDepthMat = (pineAlb && typeof THREE.MeshDepthMaterial === 'function')
      ? new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          map: pineAlb,
          alphaTest: 0.42,
          side: THREE.DoubleSide,
        })
      : null;
    if (pineDepthMat) ownedDisposables.push(pineDepthMat);

    const dummy = new THREE.Object3D();
    for (const [kind, items] of byKind.entries()) {
      const prims = assetPrims.get(kind);
      if (!prims || !items.length) continue;
      for (const prim of prims) {
        const inst = new THREE.InstancedMesh(prim.geometry, prim.material, items.length);
        inst.castShadow = kind !== 'Shrub_Coastal_A';
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        if (pineDepthMat && prim.material === archMaterials.Mat_PineFoliage) {
          inst.customDepthMaterial = pineDepthMat;
        }
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const sc = it.scale || 1;
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(0, it.yaw || 0, 0);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
        worldRoot.add(inst);
        ownedDisposables.push(inst);
      }
    }

    // Soft Ground Contact-AO Pads beneath coastal buildings & 3D pines
    const addAoPads = (list, w, d, alphaPeak, yLift = 0.08) => {
      if (!list?.length) return;
      const aoGeo = new THREE.PlaneGeometry(w, d);
      aoGeo.rotateX(-Math.PI / 2);
      const aoMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
        vertexShader: `varying vec2 vUv;
void main(){
 vUv=uv;
 vec4 wp=vec4(position,1.0);
 #ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
 #endif
 gl_Position=projectionMatrix*viewMatrix*modelMatrix*wp;
}`,
        fragmentShader: `varying vec2 vUv;
void main(){
 vec2 q=abs(vUv*2.0-1.0)-vec2(0.48,0.46);
 float dist=length(max(q,0.0))+min(max(q.x,q.y),0.0);
 float a=smoothstep(0.52,-0.10,dist)*${alphaPeak.toFixed(2)};
 if(a<0.01)discard;
 gl_FragColor=vec4(0.012,0.014,0.022,a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
      });
      const aoInst = new THREE.InstancedMesh(aoGeo, aoMat, list.length);
      aoInst.frustumCulled = false;
      aoInst.renderOrder = 1;
      for (let i = 0; i < list.length; i++) {
        const b = list[i], sc = b.scale || 1;
        dummy.position.set(b.x, b.y + yLift, b.z);
        dummy.rotation.set(0, b.yaw || 0, 0);
        dummy.scale.set(sc, 1, sc);
        dummy.updateMatrix();
        aoInst.setMatrixAt(i, dummy.matrix);
      }
      aoInst.instanceMatrix.needsUpdate = true;
      worldRoot.add(aoInst);
      ownedDisposables.push(aoGeo, aoMat, aoInst);
    };

    addAoPads(placements.buildings, 11.4, 9.8, 0.60, 0.09);
    addAoPads(placements.pines, 4.6, 4.6, 0.40, 0.07);

    // Subtle warm golden-hour streetlight road-shoulder glow pools beneath Streetlight_Coastal luminaires
    if (placements.streetlights?.length) {
      const poolGeo = new THREE.PlaneGeometry(6.8, 6.8);
      poolGeo.rotateX(-Math.PI / 2);
      const poolMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
        vertexShader: `varying vec2 vUv;
void main(){
 vUv=uv;
 vec4 wp=vec4(position,1.0);
 #ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
 #endif
 gl_Position=projectionMatrix*viewMatrix*modelMatrix*wp;
}`,
        fragmentShader: `varying vec2 vUv;
void main(){
 vec2 d=(vUv-0.5)*2.0;
 float r2=dot(d,d);
 if(r2>=1.0)discard;
 float falloff=pow(1.0-r2,2.2)*0.19;
 gl_FragColor=vec4(vec3(1.0,0.68,0.32)*falloff,falloff);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
      });
      const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, placements.streetlights.length);
      poolInst.frustumCulled = false;
      poolInst.renderOrder = 2;
      for (let i = 0; i < placements.streetlights.length; i++) {
        const sl = placements.streetlights[i];
        const yaw = sl.yaw || 0;
        const sc = sl.scale || 1;
        const px = sl.x + Math.cos(yaw) * 2.68 * sc;
        const pz = sl.z - Math.sin(yaw) * 2.68 * sc;
        dummy.position.set(px, sl.y + 0.14, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(sc, 1, sc);
        dummy.updateMatrix();
        poolInst.setMatrixAt(i, dummy.matrix);
      }
      poolInst.instanceMatrix.needsUpdate = true;
      worldRoot.add(poolInst);
      ownedDisposables.push(poolGeo, poolMat, poolInst);
    }
  }

  function prepareSupercarTemplate(gltf) {
    const bodyPrims = [], wheelLPrims = [], wheelRPrims = [];
    const sharedMats = {
      Car_CarbonAero: new THREE.MeshPhysicalMaterial({
        color: '#171c24', roughness: 0.24, metalness: 0.28, clearcoat: 0.78, clearcoatRoughness: 0.06, envMapIntensity: 2.15,
      }),
      Car_CanopyGlass: new THREE.MeshPhysicalMaterial({
        color: '#070e17', roughness: 0.016, metalness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.008, ior: 2.1, reflectivity: 1.0, specularIntensity: 2.2, envMapIntensity: 3.85,
      }),
      Car_GrilleHoneycomb: new THREE.MeshStandardMaterial({
        color: '#0d1015', roughness: 0.48, metalness: 0.68, normalMap: flakeTex, normalScale: new THREE.Vector2(2.4, 2.4), envMapIntensity: 0.85,
      }),
      Car_HeadlampOptic: new THREE.MeshStandardMaterial({
        color: '#fff9ec', emissive: new THREE.Color('#fff2d6'), emissiveIntensity: 3.8, roughness: 0.05, metalness: 0.15, envMapIntensity: 1.6,
      }),
      Car_TaillampRuby: new THREE.MeshStandardMaterial({
        color: '#ff1632', emissive: new THREE.Color('#ff1430'), emissiveIntensity: 4.8, roughness: 0.05, metalness: 0.12, envMapIntensity: 1.5,
      }),
      Car_AlloyRim: new THREE.MeshPhysicalMaterial({
        color: '#dce4ef', roughness: 0.13, metalness: 0.91, clearcoat: 0.75, clearcoatRoughness: 0.04, envMapIntensity: 3.1,
      }),
      Car_DarkBarrel: new THREE.MeshStandardMaterial({
        color: '#181e28', roughness: 0.28, metalness: 0.84, envMapIntensity: 1.6,
      }),
      Car_TireRubber: new THREE.MeshStandardMaterial({
        color: '#15181e', roughness: 0.66, metalness: 0.03, normalMap: flakeTex, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.52,
      }),
      Car_BrakeRotor: new THREE.MeshPhysicalMaterial({
        color: '#b8c3d0', roughness: 0.22, metalness: 0.88, clearcoat: 0.35, envMapIntensity: 2.3,
      }),
      Car_BrakeCaliper: new THREE.MeshPhysicalMaterial({
        color: '#d91e18', roughness: 0.16, metalness: 0.42, clearcoat: 0.92, clearcoatRoughness: 0.04, envMapIntensity: 2.4,
      }),
      Car_TitaniumExhaust: new THREE.MeshPhysicalMaterial({
        color: '#b5aebf', roughness: 0.15, metalness: 0.94, clearcoat: 0.5, envMapIntensity: 2.8,
      }),
    };
    for (const m of Object.values(sharedMats)) ownedDisposables.push(m);

    for (const rootChild of gltf.scene.children) {
      const rname = rootChild.name || '';
      rootChild.updateMatrixWorld(true);
      rootChild.traverse(n => {
        if (!n.isMesh) return;
        const g = n.geometry.clone();
        g.applyMatrix4(n.matrixWorld);
        ensureUv1(g);
        ownedDisposables.push(g);
        const mname = n.material?.name || '';
        const isPaint = mname === 'Car_PrimaryPaint';
        const isTaillamp = mname === 'Car_TaillampRuby';
        const isRotor = mname === 'Car_BrakeRotor';
        const baseMat = sharedMats[mname] || sharedMats.Car_CarbonAero;
        if (rname.startsWith('Supercar_Body')) {
          bodyPrims.push({geometry: g, isPaint, isTaillamp, material: baseMat});
        } else if (rname.startsWith('Supercar_Wheel_L') || rname.startsWith('Supercar_Rotor_L')) {
          wheelLPrims.push({geometry: g, isRotor, material: baseMat});
          const gR = cloneGeoMirroredZ(g);
          ownedDisposables.push(gR);
          wheelRPrims.push({geometry: gR, isRotor, material: baseMat});
        }
      });
    }
    if (bodyPrims.length && wheelLPrims.length) {
      carTemplate = {bodyPrims, wheelLPrims, wheelRPrims};
    }
  }

  function getOrCreateCarSlot(slotIdx) {
    while (carPool.length <= slotIdx) {
      const paintMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#0c5ed9'),
        metalness: 0.62,
        roughness: 0.13,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        clearcoatNormalMap: flakeTex,
        clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
        ior: 1.66,
        reflectivity: 1.0,
        specularIntensity: 1.45,
        envMapIntensity: 2.85,
      });
      const taillampMat = new THREE.MeshStandardMaterial({
        color: '#ff1632', emissive: new THREE.Color('#ff1430'), emissiveIntensity: 4.5, roughness: 0.05, metalness: 0.12, envMapIntensity: 1.5,
      });
      const rotorMat = new THREE.MeshPhysicalMaterial({
        color: '#b8c3d0', emissive: new THREE.Color('#ff3c08'), emissiveIntensity: 0.0, roughness: 0.22, metalness: 0.88, clearcoat: 0.35, envMapIntensity: 2.3,
      });
      const tailGlowMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
        uniforms: {uBrake: {value: 0.0}},
        vertexShader: `varying vec2 vUv;
void main(){
 vUv=uv;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`,
        fragmentShader: `varying vec2 vUv;
uniform float uBrake;
void main(){
 float back=1.0-vUv.x;
 float lat=(vUv.y-0.5)*2.6;
 float spread=0.38+back*0.58;
 float gL=exp(-pow((lat+0.64)/spread,2.0));
 float gR=exp(-pow((lat-0.64)/spread,2.0));
 float peak=mix(0.16,0.44,uBrake);
 float glow=(gL+gR)*smoothstep(0.0,0.14,back)*pow(max(0.0,1.0-back),1.55)*peak;
 if(glow<0.004)discard;
 vec3 col=mix(vec3(0.95,0.09,0.14),vec3(1.0,0.14,0.18),uBrake);
 gl_FragColor=vec4(col*glow,glow);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
      });
      ownedDisposables.push(paintMat, taillampMat, rotorMat, tailGlowMat);

      const bodyGroup = new THREE.Group();
      bodyGroup.matrixAutoUpdate = false;
      for (const p of carTemplate.bodyPrims) {
        const mat = p.isPaint ? paintMat : (p.isTaillamp ? taillampMat : p.material);
        const mesh = new THREE.Mesh(p.geometry, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        bodyGroup.add(mesh);
      }
      // Dedicated underbody & 4-wheel contact AO decal
      const aoDecal = new THREE.Mesh(carContactAoGeo, carContactAoMat);
      aoDecal.castShadow = false;
      aoDecal.receiveShadow = false;
      aoDecal.renderOrder = 1;
      aoDecal.userData.isContactAo = true;
      bodyGroup.add(aoDecal);

      // Forward twin-beam headlamp tarmac projection & rear ruby brake-light tarmac reflection
      const headPool = new THREE.Mesh(carHeadlampPoolGeo, carHeadlampPoolMat);
      headPool.castShadow = false;
      headPool.receiveShadow = false;
      headPool.renderOrder = 2;
      headPool.userData.isContactAo = true;
      bodyGroup.add(headPool);

      const tailPool = new THREE.Mesh(carTaillampPoolGeo, tailGlowMat);
      tailPool.castShadow = false;
      tailPool.receiveShadow = false;
      tailPool.renderOrder = 2;
      tailPool.userData.isContactAo = true;
      bodyGroup.add(tailPool);

      const wheelsL = [], wheelsR = [];
      for (let w = 0; w < 2; w++) {
        const gL = new THREE.Group();
        gL.matrixAutoUpdate = false;
        for (const p of carTemplate.wheelLPrims) {
          const mesh = new THREE.Mesh(p.geometry, p.isRotor ? rotorMat : p.material);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          gL.add(mesh);
        }
        carsRoot.add(gL);
        wheelsL.push(gL);

        const gR = new THREE.Group();
        gR.matrixAutoUpdate = false;
        for (const p of carTemplate.wheelRPrims) {
          const mesh = new THREE.Mesh(p.geometry, p.isRotor ? rotorMat : p.material);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          gR.add(mesh);
        }
        carsRoot.add(gR);
        wheelsR.push(gR);
      }

      carsRoot.add(bodyGroup);
      carPool.push({bodyGroup, paintMat, taillampMat, rotorMat, tailGlowMat, wheelsL, wheelsR, lastHex: '', lastBraking: false, lastRotorTint: ''});
    }
    return carPool[slotIdx];
  }

  const liveryPalette = {
    '#83cde4': '#0c5ed9',
    '#f0a7c8': '#c9182b',
    '#efabc8': '#c9182b',
    '#b6a7e6': '#dce2ec',
    '#b1a0df': '#dce2ec',
    '#f1cd90': '#e45c10',
    '#edc784': '#e45c10',
  };

  const tmpMat = new THREE.Matrix4();

  function updateFrame({
    isCoastTrack,
    viewOrigin,
    carBodies,
    wheelRims,
    brakeLamps = [],
    brakeRotors = [],
    anchored,
    isLow,
  }) {
    if (!active || !isCoastTrack) {
      worldRoot.visible = false;
      carsRoot.visible = false;
      return false;
    }
    const vo = Array.isArray(viewOrigin) ? viewOrigin : [0, 0, 0];
    s1WorldOriginU.value.set(vo[0], vo[1], vo[2]);
    worldRoot.position.set(-vo[0], -vo[1], -vo[2]);
    worldRoot.visible = true;

    if (!carTemplate || !carBodies.length) {
      carsRoot.visible = false;
      return true;
    }
    carsRoot.visible = true;
    for (const slot of carPool) {
      slot.bodyGroup.visible = false;
      for (const w of slot.wheelsL) w.visible = false;
      for (const w of slot.wheelsR) w.visible = false;
    }

    const usedWheels = new Set();
    const applyDrawMatrix = (targetObj, item) => {
      const wm = anchored ? item.worldM : null;
      const m = wm || item.m;
      const tx = wm ? m[12] - vo[0] : m[12];
      const ty = wm ? m[13] - vo[1] : m[13];
      const tz = wm ? m[14] - vo[2] : m[14];
      tmpMat.fromArray(m);
      tmpMat.setPosition(tx, ty, tz);
      targetObj.matrix.copy(tmpMat);
      targetObj.matrixWorldNeedsUpdate = true;
      return {tx, ty, tz, rx: m[8], ry: m[9], rz: m[10]};
    };

    let slotIdx = 0;
    for (const carItem of carBodies) {
      if ((carItem.opacity ?? 1) < 0.85) continue;
      const slot = getOrCreateCarSlot(slotIdx++);
      const cPose = applyDrawMatrix(slot.bodyGroup, carItem);
      slot.bodyGroup.visible = true;
      slot.bodyGroup.traverse(n => {
        if (n.isMesh) n.castShadow = !isLow && !n.userData?.isContactAo;
      });

      const rawTint = String(carItem.tint || '#0c5ed9').toLowerCase();
      const hex = liveryPalette[rawTint] || rawTint;
      if (slot.lastHex !== hex) {
        slot.lastHex = hex;
        slot.paintMat.color.set(hex);
      }

      // Sync dynamic ruby brake-lamp flare & incandescent ventilated brake rotor heat
      let braking = false;
      for (let li = 0; li < brakeLamps.length; li++) {
        const lItem = brakeLamps[li];
        const lm = anchored ? lItem.worldM : null;
        const m = lm || lItem.m;
        const lx = lm ? m[12] - vo[0] : m[12], ly = lm ? m[13] - vo[1] : m[13], lz = lm ? m[14] - vo[2] : m[14];
        const dx = lx - cPose.tx, dy = ly - cPose.ty, dz = lz - cPose.tz;
        if (dx * dx + dy * dy + dz * dz < 2.2 * 2.2) {
          if (String(lItem.tint || '').toLowerCase() === '#ff2240') braking = true;
          break;
        }
      }
      if (slot.lastBraking !== braking) {
        slot.lastBraking = braking;
        slot.taillampMat.emissiveIntensity = braking ? 11.5 : 4.5;
        slot.tailGlowMat.uniforms.uBrake.value = braking ? 1.0 : 0.0;
      }

      let rotorTint = '#c2cedb';
      for (let ri = 0; ri < brakeRotors.length; ri++) {
        const rItem = brakeRotors[ri];
        const rm = anchored ? rItem.worldM : null;
        const m = rm || rItem.m;
        const rx = rm ? m[12] - vo[0] : m[12], ry = rm ? m[13] - vo[1] : m[13], rz = rm ? m[14] - vo[2] : m[14];
        const dx = rx - cPose.tx, dy = ry - cPose.ty, dz = rz - cPose.tz;
        if (dx * dx + dy * dy + dz * dz < 2.6 * 2.6 && rItem.tint) {
          rotorTint = String(rItem.tint).toLowerCase();
          break;
        }
      }
      if (slot.lastRotorTint !== rotorTint) {
        slot.lastRotorTint = rotorTint;
        const rc = new THREE.Color(rotorTint);
        const heat = Math.max(0, Math.min(1, (rc.r - rc.b) * 1.35));
        slot.rotorMat.color.copy(rc);
        slot.rotorMat.emissive.setRGB(1.0, 0.22 + heat * 0.36, 0.03 + heat * 0.08);
        slot.rotorMat.emissiveIntensity = heat > 0.06 ? (heat * heat * 5.2) : 0.0;
      }

      let lUsed = 0, rUsed = 0;
      for (let wi = 0; wi < wheelRims.length; wi++) {
        if (usedWheels.has(wi)) continue;
        const wItem = wheelRims[wi];
        const wm = anchored ? wItem.worldM : null;
        const m = wm || wItem.m;
        const wx = wm ? m[12] - vo[0] : m[12];
        const wy = wm ? m[13] - vo[1] : m[13];
        const wz = wm ? m[14] - vo[2] : m[14];
        const dx = wx - cPose.tx, dy = wy - cPose.ty, dz = wz - cPose.tz;
        if (dx * dx + dy * dy + dz * dz > 2.6 * 2.6) continue;
        usedWheels.add(wi);
        const explicitSide = wItem.mesh?.isAaaWheelSide || 0;
        const isLeft = explicitSide !== 0 ? explicitSide < 0 : (dx * cPose.rx + dy * cPose.ry + dz * cPose.rz <= 0);
        if (isLeft && lUsed < 2) {
          const wObj = slot.wheelsL[lUsed++];
          applyDrawMatrix(wObj, wItem);
          wObj.visible = true;
        } else if (!isLeft && rUsed < 2) {
          const wObj = slot.wheelsR[rUsed++];
          applyDrawMatrix(wObj, wItem);
          wObj.visible = true;
        } else if (lUsed < 2) {
          const wObj = slot.wheelsL[lUsed++];
          applyDrawMatrix(wObj, wItem);
          wObj.visible = true;
        } else if (rUsed < 2) {
          const wObj = slot.wheelsR[rUsed++];
          applyDrawMatrix(wObj, wItem);
          wObj.visible = true;
        }
        if (lUsed >= 2 && rUsed >= 2) break;
      }
    }
    return true;
  }

  const ready = (async () => {
    if (typeof fetch !== 'function') return {status: 'skipped'};
    try {
      const plRes = await fetch('/assets/s1/s1-placements.json');
      if (!plRes || !plRes.ok) return {status: 'unavailable'};
      const pl = await plRes.json();
      if (disposed || typeof pl?.seaLevelY !== 'number') return {status: 'invalid'};
      placementsData = pl;

      const jobs = [];
      jobs.push(
        loadTex('/assets/s1/s1-shore-sdf.png', false, 1).then(tex => {
          if (tex) {
            tex.wrapS = THREE.ClampToEdgeWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            onShoreSdfReady?.(tex, pl.peninsulaBounds, pl.seaLevelY);
          }
        })
      );

      if (!isSoftwareGl) {
        for (const role of ['turf', 'asphalt', 'cliff', 'plaster', 'rooftile', 'timber', 'sand', 'stone', 'pine']) {
          const clampPine = t => {
            if (t && role === 'pine') {
              t.wrapS = THREE.ClampToEdgeWrapping;
              t.wrapT = THREE.ClampToEdgeWrapping;
            }
            return t;
          };
          jobs.push(loadTex(`/assets/s1/s1-${role}-albedo.webp`, true).then(t => clampPine(t) && texMap.set(`${role}:albedo`, t)));
          jobs.push(loadTex(`/assets/s1/s1-${role}-normal.webp`, false).then(t => clampPine(t) && texMap.set(`${role}:normal`, t)));
          jobs.push(loadTex(`/assets/s1/s1-${role}-orm.webp`, false).then(t => clampPine(t) && texMap.set(`${role}:orm`, t)));
        }
        jobs.push(
          fetch('/assets/s1/sunset-coast-4k.hdr')
            .then(r => (r && r.ok ? r.arrayBuffer() : null))
            .then(buf => {
              if (disposed || !buf || !parseRadianceHdr) return;
              const hdrEquirect = parseRadianceHdr(buf, 4096, 2048);
              if (hdrEquirect) onEnvReady?.(hdrEquirect);
            })
            .catch(() => {})
        );
        jobs.push(
          loadTex('/assets/s1/sunset-sky-4k.webp', true, 1).then(skyTex => {
            if (skyTex) {
              skyTex.wrapS = THREE.RepeatWrapping;
              skyTex.wrapT = THREE.ClampToEdgeWrapping;
              onSkyReady?.(skyTex);
            }
          })
        );
      }

      const [penGltf, archGltf, carGltf] = await Promise.all([
        loadGlb('/assets/s1/s1-coastal-peninsula.glb'),
        loadGlb('/assets/s1/s1-architecture.glb'),
        loadGlb('/assets/s1/s1-supercar.glb'),
        ...jobs,
      ]);

      if (disposed || !penGltf || !archGltf) return {status: 'incomplete'};
      if (texMap.get('asphalt:albedo')) {
        onAsphaltMapsReady?.({
          albedo: texMap.get('asphalt:albedo'),
          normal: texMap.get('asphalt:normal'),
          orm: texMap.get('asphalt:orm'),
        });
      }

      buildPeninsula(penGltf, pl.seaLevelY);
      buildArchitectureInstances(archGltf, pl);
      if (carGltf) prepareSupercarTemplate(carGltf);

      active = true;
      return {status: 'ready'};
    } catch {
      return {status: 'unavailable'};
    }
  })();

  function dispose() {
    disposed = true;
    active = false;
    scene.remove(worldRoot);
    scene.remove(carsRoot);
    for (const d of ownedDisposables) d?.dispose?.();
    ownedDisposables.length = 0;
    texMap.clear();
  }

  return {
    ready,
    get active() { return active; },
    get seaLevelY() { return placementsData?.seaLevelY ?? -0.32; },
    updateFrame,
    dispose,
  };
}
