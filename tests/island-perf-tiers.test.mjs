import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import * as REAL_THREE from 'three';
import {clientSource} from '../build.mjs';

function makeInstrumentedThree() {
  let shadowDraws = 0, shadowTris = 0, mainDraws = 0, mainTris = 0, shadowPasses = 0;
  class WebGLRenderer {
    constructor() {
      this.outputColorSpace = null;
      this.toneMapping = null;
      this.toneMappingExposure = 1;
      this.shadowMap = {enabled: true, type: null, autoUpdate: true, needsUpdate: false};
      this.pixelRatio = 1;
      this.size = {w: 1, h: 1};
      this.info = {render: {calls: 0, triangles: 0}};
    }
    getContext() { return {isContextLost: () => false}; }
    setPixelRatio(r) { this.pixelRatio = r; }
    setSize(w, h) { this.size = {w, h}; }
    render(scene, camera) {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      let calls = 0, tris = 0, sCalls = 0, sTris = 0;
      const doShadow = this.shadowMap.enabled && (this.shadowMap.autoUpdate || this.shadowMap.needsUpdate);
      if (doShadow) {
        shadowPasses++;
        this.shadowMap.needsUpdate = false;
      }
      for (const child of scene.children) {
        if (!child.visible) continue;
        if (child.isInstancedMesh && child.count > 0) {
          const triPer = (child.geometry.index ? child.geometry.index.count : child.geometry.attributes.position.count) / 3;
          calls++;
          tris += triPer * child.count;
          if (this.shadowMap.enabled && child.castShadow && doShadow) {
            sCalls++;
            sTris += triPer * child.count;
          }
        } else if (child.isMesh) {
          const triPer = (child.geometry.index ? child.geometry.index.count : child.geometry.attributes.position.count) / 3;
          calls++;
          tris += triPer;
        }
      }
      mainDraws = calls;
      mainTris = tris;
      shadowDraws = sCalls;
      shadowTris = sTris;
      this.info.render.calls = calls;
      this.info.render.triangles = tris;
    }
    dispose() {}
  }
  class TextureLoader {
    load(_url, _onLoad, _onProg, onError) {
      queueMicrotask(() => onError?.(new Error('offline-test')));
      return new REAL_THREE.Texture();
    }
  }
  const stub = {...REAL_THREE, WebGLRenderer, TextureLoader};
  stub.__stats = () => ({
    mainDraws,
    mainTris,
    shadowDraws,
    shadowTris,
    shadowPasses,
    resetPasses() { shadowPasses = 0; },
  });
  return stub;
}

const hooks = `window.__islandQA = {
  startRace() {
    start(false);
    state = 'running';
    $('countdown').hidden = true;
    $('welcome').hidden = true;
    demoDriving = true;
  },
  setQuality(q) { settings.quality = q; },
  snapCamera() { cameraEye = null; cameraLook = null; cameraHeading = null; },
  renderAt(sPos, now, dt = 1 / 60, jumpHeight = 0) {
    player.s = sPos;
    player.jump = jumpHeight;
    player.prevPose = null;
    player.speed = 40;
    player.vS = 40;
    gameTime += dt;
    const view = sceneFrame(gameTime, dt);
    renderRaceFeatures(view.origin, dt);
    drawList.length = 0;
    collect(world);
    const t0 = performance.now();
    const rs = threeBackend.render(drawList, view, 1280, 720, cameraFov, settings, now);
    const renderCpuMs = performance.now() - t0;
    return {rs, renderCpuMs, view, drawLen: drawList.length};
  },
  get drawList() { return drawList; },
  get input() { return input; },
  get chunks() { return chunks; },
  get routeArrowMeshes() { return routeArrowMeshes; },
  get threeBackend() { return threeBackend; },
  scenicMeshByKey(key) { return scenicCache.get(key) || null; },
};`;

const threePlugin = {
  name: 'stub-three',
  setup(b) {
    b.onResolve({filter: /^three$/}, () => ({path: 'three', namespace: 'stub-three'}));
    b.onLoad({filter: /.*/, namespace: 'stub-three'}, () => ({
      contents: Object.keys(REAL_THREE).filter(k => k !== 'default').map(k => `export const ${k} = window.__STUB_THREE.${k};`).join('\n'),
    }));
  },
};

const bundledRoadCode = (await build({
  stdin: {contents: clientSource(hooks, 'road'), resolveDir: process.cwd()},
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  logLevel: 'silent',
  plugins: [threePlugin],
})).outputFiles[0].text;

const shellHtml = readFileSync('game-shell.html', 'utf8')
  .replace('<!--GAME_SCRIPT-->', '')
  .replace(/<iframe[^>]*id="spotifyPlayer"[^>]*><\/iframe>/g, '<div id="spotifyPlayer"></div>');

async function createIslandSession(url = 'https://race.test/') {
  const w = new Window({url, settings: {disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true}});
  const stubThree = makeInstrumentedThree();
  w.devicePixelRatio = 1.5;
  w.requestAnimationFrame = () => 1;
  w.fetch = async () => new Response(JSON.stringify({runs: []}));
  const ctx2d = new Proxy({createLinearGradient: () => ({addColorStop() {}}), createRadialGradient: () => ({addColorStop() {}}), measureText: () => ({width: 10})}, {get: (o, k) => (k in o ? o[k] : () => {})});
  w.HTMLCanvasElement.prototype.getContext = t => (t === 'webgl2' ? {isContextLost: () => false} : ctx2d);
  Object.defineProperties(w.HTMLElement.prototype, {
    clientWidth: {get() { return 1280; }},
    clientHeight: {get() { return 720; }},
  });
  w.document.write(shellHtml);
  w.__STUB_THREE = stubThree;
  w.eval(bundledRoadCode);
  assert.ok(w.__islandQA.threeBackend, 'coast-island-v1 WebGL backend must initialize');
  w.__islandQA.startRace();
  return {w, qa: w.__islandQA, stubThree};
}

test('coast-island-v1 enforces monotonic tier budgets (high > medium > low), deduplicates corner turn signs, and preserves 100% of road/kerb/rail/sign/arrow readability on low', async () => {
  const {w, qa, stubThree} = await createIslandSession();
  try {
    // 1. Verify 10x duplicate turn-sign bug in chunkMeshIsland is eliminated:
    // every circuit chunk has at most 1 turn-sign child node.
    let totalTurnSigns = 0;
    for (const ch of qa.chunks.values()) {
      const turnChildren = ch.node.children.filter(c => c.mesh && (c.mesh === qa.scenicMeshByKey('turn-sign-left') || c.mesh === qa.scenicMeshByKey('turn-sign-right')));
      assert.ok(turnChildren.length <= 1, `chunk ${ch.k} must have at most 1 turn sign, got ${turnChildren.length}`);
      totalTurnSigns += turnChildren.length;
    }
    assert.ok(totalTurnSigns > 0, 'circuit retains corner turn signs');

    const backend = qa.threeBackend;
    const lights = backend.scene.children.filter(c => c.isDirectionalLight);
    assert.equal(lights.length, 1, 'scene preserves baseline single sun directional key light');
    const sun = lights[0];

    const countRenderedByMesh = predicate => {
      const meshIds = new Set();
      for (const d of qa.drawList) {
        if (predicate(d.mesh) && d.mesh.renderId) meshIds.add(d.mesh.renderId);
      }
      let instances = 0;
      for (const batch of backend.batches.values()) {
        if (!batch.visible || batch.count <= 0) continue;
        for (const id of meshIds) {
          if (batch.geometry === backend.geometries.get(id + ':')) instances += batch.count;
        }
      }
      return instances;
    };

    // 2. Compare high vs medium vs low at harbor town entry (s = 340.5m) & town bend (s = 480m).
    for (const station of [340.5, 480.0]) {
      qa.snapCamera();
      qa.setQuality('high');
      const highRes = qa.renderAt(station, 1000);
      const highStats = {...stubThree.__stats()};
      assert.equal(backend.renderer.pixelRatio, 1.5);
      assert.equal(backend.renderer.shadowMap.enabled, true);
      assert.equal(backend.contactShadow.visible, false, 'high tier uses real shadow map without contact decal');
      assert.equal(sun.shadow.mapSize.x, 2048);
      assert.equal(backend.scene.environmentIntensity, 0.62);

      const highRoadCount = countRenderedByMesh(m => m.role === 'road');
      const highGuideCount = countRenderedByMesh(m => m.role === 'guide');
      const highArrowCount = countRenderedByMesh(m => qa.routeArrowMeshes.includes(m));
      assert.ok(highRoadCount >= 12, 'road/kerb/guardrail chunks rendered');
      assert.ok(highGuideCount > 0, 'turn signs and scenic signboards rendered');
      assert.equal(highArrowCount, 9, 'all 9 route/braking guidance arrows rendered');

      qa.setQuality('medium');
      // Render 3 smooth frames (<2.5m/frame world motion): first switch frame + alternating throttled/active frames.
      stubThree.__stats().resetPasses();
      const medRes1 = qa.renderAt(station, 1016.7);
      const medStats1 = {...stubThree.__stats()};
      stubThree.__stats().resetPasses();
      qa.renderAt(station + 0.6, 1033.4);
      const medRes2 = qa.renderAt(station + 1.2, 1050.1);
      const medStatsPair = {...stubThree.__stats()};
      assert.equal(backend.renderer.pixelRatio, 1.2);
      assert.equal(backend.renderer.shadowMap.enabled, true);
      assert.equal(sun.shadow.mapSize.x, 1024);
      assert.equal(backend.scene.environmentIntensity, 0.45);
      assert.equal(medStatsPair.shadowPasses, 1, 'medium throttles shadow pass to 1 update per 2 frames under <2.5m movement');

      const medRoadCount = countRenderedByMesh(m => m.role === 'road');
      const medGuideCount = countRenderedByMesh(m => m.role === 'guide');
      const medArrowCount = countRenderedByMesh(m => qa.routeArrowMeshes.includes(m));
      assert.equal(medRoadCount, highRoadCount, 'medium preserves 100% of road, kerbs, and guardrails');
      assert.equal(medGuideCount, highGuideCount, 'medium preserves 100% of turn signs and scenic signboards');
      assert.equal(medArrowCount, highArrowCount, 'medium preserves 100% of route guidance arrows');

      qa.setQuality('low');
      stubThree.__stats().resetPasses();
      const lowRes = qa.renderAt(station, 1066.8);
      const lowStats = {...stubThree.__stats()};
      assert.equal(backend.renderer.pixelRatio, 1);
      assert.equal(backend.renderer.shadowMap.enabled, false);
      assert.equal(backend.contactShadow.visible, true, 'low tier renders unlit procedural tire/chassis contact shadow');
      assert.ok(backend.contactShadow.count >= 1, 'low tier anchors player and visible AI karts onto asphalt');
      const groundShadowY = backend.contactShadow.instanceMatrix.array[13];
      const groundShadowScale = Math.hypot(
        backend.contactShadow.instanceMatrix.array[0],
        backend.contactShadow.instanceMatrix.array[1],
        backend.contactShadow.instanceMatrix.array[2],
      );
      assert.equal(backend.scene.environment, null);
      assert.equal(lowStats.shadowPasses, 0);
      assert.equal(lowStats.shadowDraws, 0);
      assert.equal(lowStats.shadowTris, 0);

      for (const batch of backend.batches.values()) {
        if (!batch.visible) continue;
        assert.equal(
          Boolean(batch.material.isMeshLambertMaterial || batch.material.isMeshBasicMaterial),
          true,
          'low tier uses lightweight MeshLambertMaterial (or unlit MeshBasicMaterial for self-luminous brake lamps)',
        );
        assert.equal(batch.castShadow, false);
      }
      assert.equal(countRenderedByMesh(m => m.role === 'foam' || m.role === 'petal'), 0, 'low tier sheds secondary sea foam and floating petals');

      // Ironclad Red Line: 100% of road chunks (road + kerbs + guardrails), turn signs, scenic signboards, and route arrows preserved!
      const lowRoadCount = countRenderedByMesh(m => m.role === 'road');
      const lowGuideCount = countRenderedByMesh(m => m.role === 'guide');
      const lowArrowCount = countRenderedByMesh(m => qa.routeArrowMeshes.includes(m));
      assert.equal(lowRoadCount, highRoadCount, `low preserves 100% of road/kerb/guardrail chunks at s=${station}`);
      assert.equal(lowGuideCount, highGuideCount, `low preserves 100% of turn signs & signboards at s=${station}`);
      assert.equal(lowArrowCount, highArrowCount, `low preserves 100% of braking/route arrows at s=${station}`);

      // Verify strict monotonic Draw Call & Triangle budget reduction: high > medium > low.
      assert.ok(
        highRes.rs.triangles > medRes1.rs.triangles && medRes1.rs.triangles > lowRes.rs.triangles,
        `triangles must strictly decrease high (${highRes.rs.triangles}) > medium (${medRes1.rs.triangles}) > low (${lowRes.rs.triangles}) at s=${station}`
      );
      assert.ok(
        highRes.rs.drawCalls > medRes1.rs.drawCalls && medRes1.rs.drawCalls > lowRes.rs.drawCalls,
        `drawCalls must strictly decrease high (${highRes.rs.drawCalls}) > medium (${medRes1.rs.drawCalls}) > low (${lowRes.rs.drawCalls}) at s=${station}`
      );
      assert.ok(highStats.shadowTris > medStats1.shadowTris && medStats1.shadowTris > lowStats.shadowTris);

      // Verify airborne jump keeps Low-tier contact shadow projected onto the road surface instead of rising with chassis.
      qa.renderAt(station, 1083.5, 1 / 60, 1.6);
      const jumpShadowY = backend.contactShadow.instanceMatrix.array[13];
      const jumpShadowScale = Math.hypot(
        backend.contactShadow.instanceMatrix.array[0],
        backend.contactShadow.instanceMatrix.array[1],
        backend.contactShadow.instanceMatrix.array[2],
      );
      assert.ok(Math.abs(jumpShadowY - groundShadowY) < 0.08, `airborne kart contact shadow must stay on road (${jumpShadowY} vs ${groundShadowY})`);
      assert.ok(jumpShadowScale < groundShadowScale * 0.85, `airborne kart contact shadow contracts with altitude (${jumpShadowScale} vs ${groundShadowScale})`);
      qa.renderAt(station, 1084.0, 1 / 60, 0);
    }
  } finally {
    await w.happyDOM.close();
  }
});

test('world-anchored static InstancedMesh batches skip per-frame matrix re-upload under floating origin movement, leak zero GPU resources across tier cycling, and measure multi-frame render() CPU timings', async () => {
  const {w, qa} = await createIslandSession();
  try {
    const backend = qa.threeBackend;
    qa.setQuality('high');
    qa.snapCamera();

    // Frame A at s = 330m and Frame B at s = 332.5m stay within the exact same 40m chunk window & 90m shadow boundary
    // while floating `view.origin` moves by ~2.5 meters in world space!
    const frameA = qa.renderAt(330.0, 2000);
    // Select all static world-baked geometries (excludes dynamic cars, floating petals, and moving routeArrows)
    const staticGeoSet = new Set(
      qa.drawList.filter(d => Boolean(d.worldM)).map(d => backend.geometries.get(d.mesh.renderId + ':'))
    );
    const staticBatches = [...backend.batches.values()].filter(b => b.visible && staticGeoSet.has(b.geometry));
    assert.ok(staticBatches.length >= 60, `expected >=60 static world batches, got ${staticBatches.length}`);
    const versionsBefore = staticBatches.map(b => b.instanceMatrix.version);

    const frameB = qa.renderAt(332.5, 2016.7);
    assert.notDeepEqual(frameA.view.origin, frameB.view.origin, 'floating origin moved between frames');

    // Every single static batch shifted its root position to -origin with ZERO instanceMatrix re-uploads!
    for (let i = 0; i < staticBatches.length; i++) {
      const b = staticBatches[i];
      assert.equal(b.instanceMatrix.version, versionsBefore[i], 'static batch skipped redundant instanceMatrix upload');
      assert.ok(Math.abs(b.position.x + frameB.view.origin[0]) < 1e-5);
      assert.ok(Math.abs(b.position.y + frameB.view.origin[1]) < 1e-5);
      assert.ok(Math.abs(b.position.z + frameB.view.origin[2]) < 1e-5);
    }

    // Verify geometric equivalence between anchored batch (batch.position + worldM) and camera-local d.m!
    const sampleRoad = qa.drawList.find(d => d.mesh.role === 'road' && d.worldM);
    assert.ok(sampleRoad);
    assert.ok(Math.abs((sampleRoad.worldM[12] - frameB.view.origin[0]) - sampleRoad.m[12]) < 1e-4);
    assert.ok(Math.abs((sampleRoad.worldM[13] - frameB.view.origin[1]) - sampleRoad.m[13]) < 1e-4);
    assert.ok(Math.abs((sampleRoad.worldM[14] - frameB.view.origin[2]) - sampleRoad.m[14]) < 1e-4);

    // Cycle tiers repeatedly across moving frames: verify zero geometry/material/batch leaks & collect CPU timings.
    const tierTimings = {high: [], medium: [], low: []};
    for (const tier of ['high', 'medium', 'low']) {
      qa.setQuality(tier);
      for (let s = 300; s <= 500; s += 25) qa.renderAt(s, 3000 + s);
    }
    const geoSteady = backend.geometries.size;
    const matSteady = backend.materials.size;
    const batchSteady = backend.batches.size;

    let clock = 5000;
    for (const tier of ['high', 'medium', 'low']) {
      qa.setQuality(tier);
      for (let i = 0; i < 60; i++) {
        clock += 16.67;
        const s = 300 + (i * 200) / 60;
        const {renderCpuMs} = qa.renderAt(s, clock);
        tierTimings[tier].push(renderCpuMs);
      }
    }

    assert.equal(backend.geometries.size, geoSteady, 'zero BufferGeometry leaks across multi-frame tier cycling');
    assert.equal(backend.materials.size, matSteady, 'zero Material leaks across multi-frame tier cycling');
    assert.equal(backend.batches.size, batchSteady, 'zero InstancedMesh batch leaks across multi-frame tier cycling');

    const mean = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
    assert.ok(Number.isFinite(mean(tierTimings.high)) && mean(tierTimings.high) < 50);
    assert.ok(Number.isFinite(mean(tierTimings.medium)) && mean(tierTimings.medium) < 50);
    assert.ok(Number.isFinite(mean(tierTimings.low)) && mean(tierTimings.low) < 50);
  } finally {
    await w.happyDOM.close();
  }
});

test('unlit 3-layer brake lamp meshes bind to light-independent MeshBasicMaterial without shadow casting or receiving in both island and baseline Three.js backends', async () => {
  for (const url of ['https://race.test/', 'https://race.test/?scene=baseline']) {
    const {w, qa} = await createIslandSession(url);
    try {
      qa.snapCamera();
      qa.setQuality('high');
      qa.input.gas = false;
      qa.input.brake = true;
      qa.renderAt(340.5, 6500);
      const unlitDrawItems = qa.drawList.filter(d => d.mesh?.unlit === true && d.mesh.sourceIndices?.length > 0);
      assert.ok(unlitDrawItems.length >= 2, `${url}: expected >=2 unlit left/right brake-lamp draw items, got ${unlitDrawItems.length}`);
      const unlitIds = new Set(unlitDrawItems.map(d => d.mesh.renderId).filter(Boolean));
      const instancedChildren = qa.threeBackend.scene.children.filter(c => c.isInstancedMesh && c.visible && c.count > 0);
      let matchedBatches = 0, matchedInstances = 0;
      for (const batch of instancedChildren) {
        const isUnlitGeo = qa.threeBackend.geometries
          ? [...unlitIds].some(id => batch.geometry === qa.threeBackend.geometries.get(id + ':'))
          : batch.material?.isMeshBasicMaterial && batch !== qa.threeBackend.contactShadow;
        if (!isUnlitGeo) continue;
        matchedBatches++;
        matchedInstances += batch.count;
        assert.equal(batch.material.isMeshBasicMaterial, true, `${url}: unlit lamp batch must use light-independent MeshBasicMaterial`);
        assert.equal(batch.castShadow, false, `${url}: unlit lamp batch must not cast shadows`);
        assert.equal(batch.receiveShadow, false, `${url}: unlit lamp batch must not receive scene shadows`);
      }
      assert.ok(matchedBatches >= 1 && matchedInstances >= unlitDrawItems.length, `${url}: expected active MeshBasicMaterial brake-lamp batch covering all ${unlitDrawItems.length} lamp instances, got batches=${matchedBatches}, instances=${matchedInstances}`);
    } finally {
      await w.happyDOM.close();
    }
  }
});

