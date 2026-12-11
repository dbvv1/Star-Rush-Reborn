import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {Window} from 'happy-dom';
import * as REAL_THREE from 'three';
import {
  AUTO_QUALITY_DEFAULTS,
  createAutoQualityGovernor,
  createVisibleAutoQualityGovernor,
  isSoftwareWebGLContext,
  pixelRatio,
} from '../auto-quality.mjs';
import {initializeRendering} from '../render-init.js';
import {createSideCandidates} from '../side-candidates.mjs';

function makeVisibility() {
  const listeners = new Set();
  return {
    hidden: false,
    addEventListener(type, fn) {
      if (type === 'visibilitychange') listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'visibilitychange') listeners.delete(fn);
    },
    setHidden(value) {
      this.hidden = value;
      for (const fn of [...listeners]) fn();
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

test('sliding-window P95 tail spikes trigger controlled step-by-step downshifts even when mean stays below 23ms', () => {
  assert.equal(createVisibleAutoQualityGovernor, createAutoQualityGovernor);
  const vis = makeVisibility();
  const gov = createAutoQualityGovernor(vis);
  let now = 0;
  let tier = 'high';
  // 88% of frames are 19.0ms, 12% tail spikes are 36.0ms => mean ~21.1ms (< 23ms), P95 = 36ms (> 28ms).
  // 65 frames (~1.37s): reaches minWindowSamples (30) + downSustainFrames (30) => single downshift to medium.
  for (let i = 1; i <= 65; i++) {
    now += i % 8 === 0 ? 36 : 19;
    tier = gov.update('auto', now, 1280, 720, 1.5);
  }
  assert.equal(tier, 'medium', 'P95 tail exceedance downshifts high -> medium');
  assert.equal(pixelRatio(tier, 1.5), 1.2);

  // Advance beyond downshiftCooldownMs (900ms) + sustain window with continued P95 tail spikes => medium -> low.
  for (let i = 1; i <= 110; i++) {
    now += i % 8 === 0 ? 36 : 19;
    tier = gov.update('auto', now, 1280, 720, 1.5);
  }
  assert.equal(tier, 'low', 'sustained P95 tail exceedance downshifts medium -> low');
  assert.equal(pixelRatio(tier, 1.5), 1);
  gov.dispose();
  assert.equal(vis.listenerCount, 0);
});

test('dual-threshold hysteresis deadband prevents tier oscillation under borderline fluctuating load', () => {
  for (const startTier of ['high', 'medium', 'low']) {
    const gov = createAutoQualityGovernor(makeVisibility());
    let now = 0;
    let current = 'high';
    while (current !== startTier) {
      now += 32;
      current = gov.update('auto', now, 1280, 720, 1.5);
    }

    // Feed 2,000 frames oscillating between 17.8ms and 22.8ms (inside [17.5, 28.0] P95 deadband
    // and [16.8, 23.0] mean deadband), with occasional 2-frame 29.5ms jitter (<5% of 90-frame window).
    let switches = 0;
    for (let f = 1; f <= 2000; f++) {
      const jitter = f % 90 < 2 ? 29.5 : 20.3 + Math.sin(f * 0.37) * 2.4;
      now += jitter;
      const next = gov.update('auto', now, 1280, 720, 1.5);
      if (next !== current) {
        switches++;
        current = next;
      }
    }
    assert.equal(switches, 0, `tier ${startTier} must never oscillate inside hysteresis deadband`);
    assert.equal(current, startTier);
  }
});

test('corroborated severe >=100ms frame budget downshifts while isolated single stalls and cooldown hold steady', () => {
  const gov = createAutoQualityGovernor(makeVisibility());
  let now = 16.7;
  gov.update('auto', now, 1280, 720, 1.5);

  // Isolated 220ms spike (e.g. one-time shader compile) must NOT downshift.
  now += 220;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  for (let i = 0; i < 250; i++) {
    now += 16.6;
    assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  }
  // Previous spike expired (> 4000ms ago). Now 3 corroborated 380ms stalls within 4000ms => 1140ms >= 1000ms budget.
  now += 380;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  now += 380;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  now += 380;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'medium');

  // Immediate severe burst inside downshiftCooldownMs (900ms) must NOT double-drop to low prematurely.
  for (let i = 0; i < 3; i++) {
    now += 200;
    assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'medium');
  }
  // Once cooldown elapses (>= 900ms after last switch) and severe budget corroborates again, drops to low.
  now += 400;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'low');
});

test('failed-upshift latch prevents high <-> medium oscillation until real cadence or pixel-area relief', () => {
  const gov = createAutoQualityGovernor(makeVisibility());
  let now = 0;
  let tier = 'high';

  // Step 1: high is overloaded at 31ms => downshifts to medium (including 10 lingering post-switch drain frames).
  for (let i = 0; i < 70; i++) {
    now += 31;
    tier = gov.update('auto', now, 1280, 720, 1.5);
  }
  assert.equal(tier, 'medium');

  // Step 2: medium runs comfortably at 15.8ms (< 16.8ms mean & < 17.5ms P95).
  // Stale drain frames must not drop it to low; after upshiftCooldownMs (3000ms) + upSustainFrames (240) => trials high.
  let upshiftedAt = -1;
  for (let i = 1; i <= 600; i++) {
    now += 15.8;
    tier = gov.update('auto', now, 1280, 720, 1.5);
    assert.notEqual(tier, 'low', 'post-switch recovery must never falsely drop to low');
    if (tier === 'high') {
      upshiftedAt = i;
      break;
    }
  }
  assert.ok(upshiftedAt > 240, 'upshift waits for cooldown + full sustained fast window');
  assert.equal(tier, 'high');

  // Step 3: high immediately stalls at 31ms again => downshifts back to medium and LATCHES!
  for (let i = 0; i < 120; i++) {
    now += 31;
    tier = gov.update('auto', now, 1280, 720, 1.5);
    if (tier === 'medium') break;
  }
  assert.equal(tier, 'medium');
  assert.equal(gov.snapshot().latched, true, 'failed trial upshift latches medium -> high edge');

  // Step 4: 3,000 frames at the same 15.8ms medium cadence & 1280x720@1.5 buffer must NEVER re-upshift!
  for (let i = 0; i < 3000; i++) {
    now += 15.8;
    tier = gov.update('auto', now, 1280, 720, 1.5);
    assert.equal(tier, 'medium');
  }

  // Step 5: Real workload relief — window shrinks to 1120x630 (23.44% upper-tier buffer area reduction <= 80% of rejected High area)
  // => latch unlocks and allows recovery to high after sustained fast window!
  for (let i = 0; i < 400; i++) {
    now += 15.8;
    tier = gov.update('auto', now, 1120, 630, 1.5);
  }
  assert.equal(tier, 'high', '>=20% same-tier pixel buffer area reduction (1120x630 vs 1280x720) re-arms recovery');

  // Verify cadence relief path as well: fail again at 1120x630, then drop cadence <= 0.90 * 15.8ms (13.8ms).
  for (let i = 0; i < 120; i++) {
    now += 31;
    tier = gov.update('auto', now, 1120, 630, 1.5);
    if (tier === 'medium') break;
  }
  assert.equal(tier, 'medium');
  assert.equal(gov.snapshot().latched, true);
  for (let i = 0; i < 600; i++) {
    now += 13.8;
    tier = gov.update('auto', now, 1120, 630, 1.5);
  }
  assert.equal(tier, 'high', '>=10% frame cadence improvement re-arms recovery');

  // Step 6: Once the upper tier sustains a full healthy window (>=upSustainFrames <= down thresholds),
  // the upshift trial disarms so a much later transient overload downshift does NOT falsely latch!
  for (let i = 0; i < 150; i++) {
    now += 16.6;
    tier = gov.update('auto', now, 1120, 630, 1.5);
  }
  assert.equal(tier, 'high');
  for (let i = 0; i < 120; i++) {
    now += 31;
    tier = gov.update('auto', now, 1120, 630, 1.5);
    if (tier === 'medium') break;
  }
  assert.equal(tier, 'medium');
  assert.equal(gov.snapshot().latched, false, 'sustained healthy upper-tier operation disarms stale trial before later downshifts');
  for (let i = 0; i < 600; i++) {
    now += 15.8;
    tier = gov.update('auto', now, 1120, 630, 1.5);
  }
  assert.equal(tier, 'high', 'unlatched medium recovers normally at the same viewport size once healthy again');
});

test('visibilitychange backgrounding and >4000ms pause gaps reset sampling without false downshift', () => {
  const vis = makeVisibility();
  const gov = createAutoQualityGovernor(vis);
  let now = 0;

  // Accumulate slow frames (below downshift threshold) + 2 severe frames.
  for (let i = 0; i < 35; i++) {
    now += 26;
    gov.update('auto', now, 1280, 720, 1.5);
  }
  now += 350;
  gov.update('auto', now, 1280, 720, 1.5);
  now += 350;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  assert.equal(gov.snapshot().severeFrames, 2);

  // Tab goes hidden for 12 seconds then returns: must NOT count hidden duration or retain pre-hide slow/severe debt.
  vis.setHidden(true);
  assert.equal(gov.snapshot().samples, 0);
  assert.equal(gov.snapshot().severeFrames, 0);
  now += 12000;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  vis.setHidden(false);
  now += 380;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high', 'single post-resume stall does not inherit pre-hide severe frames');

  // Unannounced >4000ms debugger/OS pause gap also resets cleanly without downshifting.
  now += AUTO_QUALITY_DEFAULTS.pauseResetMs + 2500;
  assert.equal(gov.update('auto', now, 1280, 720, 1.5), 'high');
  assert.equal(gov.snapshot().samples, 0);

  // Manual quality override passes through verbatim and clears auto accumulators.
  assert.equal(gov.update('medium', now + 35, 1280, 720, 1.5), 'medium');
  assert.equal(gov.snapshot().samples, 0);
});

test('default road autoQuality closed-loop wiring, ?autoQuality=baseline opt-out, and capture:true lock', async () => {
  class StubRenderer {
    constructor() {
      this.shadowMap = {enabled: true, type: null, autoUpdate: true, needsUpdate: false};
      this.pixelRatio = 1;
      this.size = {w: 0, h: 0};
      this.info = {render: {calls: 1, triangles: 12}};
    }
    getContext() { return {isContextLost: () => false}; }
    setPixelRatio(r) { this.pixelRatio = r; }
    setSize(w, h) { this.size = {w, h}; }
    render() {}
  }
  const stubThree = {...REAL_THREE, WebGLRenderer: StubRenderer};
  const islandSrc = readFileSync('render-three-island.js', 'utf8')
    .replace("import * as THREE from 'three';", '')
    .replace("import {createSkyPanorama} from './sky-panorama.js';", 'const createSkyPanorama=()=>null;')
    .replace("import {createS1CoastLayer} from './s1-coast-layer.mjs';", 'const createS1CoastLayer=()=>null;')
    .replace('export function createIslandThreeBackend', 'function createIslandThreeBackend');

  const wDefault = new Window({url: 'http://test/'});
  try {
    const sc = createSideCandidates(wDefault, true, {});
    assert.equal(sc.autoQuality, true);
    const createIsland = vm.runInNewContext(islandSrc + '\ncreateIslandThreeBackend;', {
      THREE: stubThree, document: wDefault.document, devicePixelRatio: 1.5, performance, console, globalThis: wDefault,
    });
    const canvas = wDefault.document.createElement('canvas');
    canvas.getContext = t => (t === 'webgl2' ? {} : null);
    const rendering = initializeRendering(canvas, {shading: 'standard', hemisphereIntensity: 1.05, look: 'coast-island-v1', autoQuality: sc.autoQuality}, createIsland);
    assert.equal(rendering.software, false);
    const view = {eye: [0, 4, -8], target: [0, 1, 10], origin: [0, 0, 0]};
    assert.equal(rendering.threeBackend.render([], view, 1280, 720, 60, {quality: 'auto'}, 16).effectiveQuality, 'high');
    rendering.threeBackend.render([], view, 1280, 720, 60, {quality: 'auto'}, 416);
    rendering.threeBackend.render([], view, 1280, 720, 60, {quality: 'auto'}, 816);
    const down = rendering.threeBackend.render([], view, 1280, 720, 60, {quality: 'auto'}, 1216);
    assert.equal(down.effectiveQuality, 'medium');
    assert.equal(rendering.threeBackend.renderer.pixelRatio, 1.2);

    // capture: true strictly locks 1280x720, pixelRatio = 1, and ignores live autoQuality jitter!
    const capRendering = initializeRendering(
      canvas,
      {shading: 'standard', hemisphereIntensity: 1.05, look: 'coast-island-v1', autoQuality: true, capture: true},
      createIsland
    );
    for (const t of [10, 460, 920, 1380, 1840]) {
      const res = capRendering.threeBackend.render([], view, 800, 600, 60, {quality: 'auto'}, t);
      assert.equal(res.effectiveQuality, 'high', 'capture mode ignores >=100ms stalls');
      assert.equal(capRendering.threeBackend.renderer.pixelRatio, 1);
      assert.deepEqual(capRendering.threeBackend.renderer.size, {w: 1280, h: 720});
    }
  } finally {
    await wDefault.happyDOM.close();
  }
});

test('software WebGL2 rasterizers (SwiftShader/llvmpipe) seed initial auto tier to low while hardware GPUs boot at high', () => {
  const swGl = {
    RENDERER: 0x1F01,
    getExtension: name => (name === 'WEBGL_debug_renderer_info' ? {UNMASKED_RENDERER_WEBGL: 0x9246} : null),
    getParameter: p => (p === 0x9246 ? 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)' : ''),
  };
  const hwGl = {
    RENDERER: 0x1F01,
    getExtension: name => (name === 'WEBGL_debug_renderer_info' ? {UNMASKED_RENDERER_WEBGL: 0x9246} : null),
    getParameter: p => (p === 0x9246 ? 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0)' : ''),
  };
  assert.equal(isSoftwareWebGLContext(swGl), true);
  assert.equal(isSoftwareWebGLContext(hwGl), false);
  assert.equal(isSoftwareWebGLContext({}), false);

  const swGov = createAutoQualityGovernor(makeVisibility(), {initialTier: isSoftwareWebGLContext(swGl) ? 'low' : 'high'});
  assert.equal(swGov.snapshot().tier, 'low');
  assert.equal(swGov.update('auto', 16, 1280, 720, 1.5), 'low', 'software rasterizer avoids initial 2048 shadow stall on frame 1');
  assert.equal(swGov.update('high', 32, 1280, 720, 1.5), 'high', 'manual high override still renders high verbatim');

  const hwGov = createAutoQualityGovernor(makeVisibility(), {initialTier: isSoftwareWebGLContext(hwGl) ? 'low' : 'high'});
  assert.equal(hwGov.snapshot().tier, 'high');
  assert.equal(hwGov.update('auto', 16, 1280, 720, 1.5), 'high');
});
