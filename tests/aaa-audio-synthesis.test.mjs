import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('audio.js', 'utf8');

function createMockParam(initial = 0) {
  return {
    value: initial,
    target: initial,
    tau: 0,
    at: 0,
    history: [],
    setValueAtTime(v, t) {
      this.value = v;
      this.target = v;
      this.at = t;
    },
    setTargetAtTime(v, t, tau) {
      this.target = v;
      this.value = v;
      this.at = t;
      this.tau = tau;
      this.history.push({v, t, tau});
    },
    exponentialRampToValueAtTime(v, t) {
      this.target = v;
      this.value = v;
      this.at = t;
    },
    linearRampToValueAtTime(v, t) {
      this.target = v;
      this.value = v;
      this.at = t;
    },
  };
}

function createAudioHarness({withStereoPanner = true, withWaveShaper = true, withHrtfPanner = false} = {}) {
  const connections = [];
  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.destination = {kind: 'destination'};
    }
    createGain() {
      return {
        kind: 'gain',
        gain: createMockParam(1),
        connect(dest) { connections.push([this, dest]); return dest; },
        disconnect() {},
      };
    }
    createDynamicsCompressor() {
      return {
        kind: 'compressor',
        threshold: createMockParam(0),
        ratio: createMockParam(1),
        connect(dest) { connections.push([this, dest]); return dest; },
      };
    }
    createBiquadFilter() {
      return {
        kind: 'filter',
        type: 'lowpass',
        frequency: createMockParam(1000),
        Q: createMockParam(1),
        connect(dest) { connections.push([this, dest]); return dest; },
        disconnect() {},
      };
    }
    createOscillator() {
      return {
        kind: 'oscillator',
        type: 'sine',
        frequency: createMockParam(440),
        detune: createMockParam(0),
        started: false,
        connect(dest) { connections.push([this, dest]); return dest; },
        start() { this.started = true; },
        stop(t) { this.stopped = true; this.stopTime = t; },
      };
    }
    createBuffer(_channels, length) {
      return {
        numberOfChannels: 1,
        length,
        getChannelData() { return new Float32Array(length); },
      };
    }
    createBufferSource() {
      return {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        playbackRate: createMockParam(1),
        connect(dest) { connections.push([this, dest]); return dest; },
        disconnect() {},
        start() { this.started = true; },
        stop(t) { this.stopped = true; this.stopTime = t; },
      };
    }
  }

  if (withStereoPanner) {
    MockAudioContext.prototype.createStereoPanner = function () {
      return {
        kind: 'stereoPanner',
        pan: createMockParam(0),
        connect(dest) { connections.push([this, dest]); return dest; },
      };
    };
  }
  if (withWaveShaper) {
    MockAudioContext.prototype.createWaveShaper = function () {
      return {
        kind: 'waveShaper',
        curve: null,
        connect(dest) { connections.push([this, dest]); return dest; },
      };
    };
  }
  if (withHrtfPanner) {
    MockAudioContext.prototype.createPanner = function () {
      return {
        kind: 'panner3d',
        panningModel: 'equalpower',
        distanceModel: 'inverse',
        refDistance: 1,
        maxDistance: 10000,
        rolloffFactor: 1,
        positionX: createMockParam(0),
        positionY: createMockParam(0),
        positionZ: createMockParam(0),
        connect(dest) { connections.push([this, dest]); return dest; },
      };
    };
    MockAudioContext.prototype.createDelay = function () {
      return {
        kind: 'delay',
        delayTime: createMockParam(0),
        connect(dest) { connections.push([this, dest]); return dest; },
      };
    };
  }

  const scope = {
    window: {AudioContext: MockAudioContext},
    railImpactUrls: {},
    createRailImpactPlayer() { return {load() {}, play() { return false; }, stop() {}}; },
    state: 'running',
    player: {
      s: 0,
      l: 0,
      speed: 0,
      vS: 0,
      vL: 0,
      yaw: 0,
      velocityYaw: 0,
      jump: 0,
      drifting: false,
      boostBlend: 0,
      boostActive: false,
      roadAy: 0,
    },
    input: {gas: false, brake: false},
    musicSettings: {sfxVolume: 0.8},
    raceBots: [],
    net: {room: null, peers: new Map()},
    raceMode: 'circuit',
    CIRCUIT_LENGTH: 1000,
    gameTime: 0,
    wrapAngle: a => Math.atan2(Math.sin(a), Math.cos(a)),
  };

  vm.createContext(scope);
  vm.runInContext(
    source +
      '\nthis.__api = { init: audioInit, update: updateAudio, getAudio: () => audio, setSound: v => { sound = v; }, gearSteadyRpm, selectVirtualGear };',
    scope
  );
  scope.__api.init();
  const a = scope.__api.getAudio();
  assert.ok(a, 'audioInit must initialize audio state');

  function step(dt = 1 / 60, patch = {}) {
    a.ctx.currentTime += dt;
    scope.gameTime = a.ctx.currentTime;
    if (patch.player) Object.assign(scope.player, patch.player);
    if (patch.input) Object.assign(scope.input, patch.input);
    if (patch.state !== undefined) scope.state = patch.state;
    if (patch.raceBots !== undefined) scope.raceBots = patch.raceBots;
    if (patch.sfxVolume !== undefined) scope.musicSettings.sfxVolume = patch.sfxVolume;
    if (patch.sound !== undefined) scope.__api.setSound(patch.sound);
    scope.__api.update();
    return a;
  }

  return {scope, audio: a, step, connections};
}

test('cabin and shear gains follow speed squared, shear responds to slip, both cut immediately', () => {
  const {audio, step} = createAudioHarness();
  const cabin = audio.wind.gain.gain, shear = audio.windShear.gain.gain;
  assert.equal(audio.wind.filter.type, 'lowpass');
  assert.equal(audio.windShear.filter.type, 'bandpass');
  assert.equal(audio.windShear.filter.Q.value, 2.6);
  step(.02, {player: {speed: 10}});
  assert.equal(shear.value, 0);
  step(.02, {player: {speed: 29}});
  const lowCabin = cabin.value, lowShear = shear.value;
  assert.ok(lowCabin > 0 && lowShear > 0);
  step(.02, {player: {speed: 58}});
  assert.equal(cabin.value, .12);
  assert.equal(cabin.value, 4 * lowCabin);
  assert.equal(shear.value, 4 * lowShear);
  assert.equal(audio.windShear.filter.frequency.target, 850 + 58 * 36);
  for (const slip of [-.2, .8]) {
    step(.02, {player: {yaw: slip}});
    assert.equal(shear.value, 4 * lowShear * (1 + Math.min(1.2, Math.abs(slip) * 3.5)));
    assert.equal(audio.windShearLevel, shear.value);
  }
  for (const gate of [{state: 'paused'}, {sound: false}, {sfxVolume: 0}, {state: 'finished'}]) {
    step(.02, {state: 'running', sound: true, sfxVolume: .8});
    assert.ok(cabin.value > 0 && shear.value > 0);
    const ramps = [cabin.history.length, shear.history.length];
    step(.02, gate);
    assert.deepEqual([cabin.value, shear.value, audio.windShearLevel], [0, 0, 0]);
    assert.deepEqual([cabin.history.length, shear.history.length], ramps);
  }
});

test('compression and landing trigger short damped thuds with a shared 150 ms cooldown', () => {
  const {audio, step, scope, connections} = createAudioHarness();
  const susp = scope.chassisSusp = {heave: -.021, heaveVel: -.1};
  step(.01);
  susp.heave = -.022; susp.heaveVel = -.075;
  step(.01);
  assert.equal(audio.bumpStopCount, 0);
  susp.heaveVel = -.08;
  const before = connections.length;
  step(.01);
  assert.equal(audio.bumpStopCount, 1);
  const t = audio.ctx.currentTime;
  const [[tone, body], , [noise, filter], [, thump]] = connections.slice(before);
  assert.equal(tone.type, 'triangle');
  assert.deepEqual([tone.frequency.target, tone.frequency.at], [40, t + .11]);
  assert.equal(body.gain.at, t + .11);
  assert.equal(filter.type, 'lowpass');
  assert.equal(filter.frequency.value, 210);
  assert.equal(thump.gain.at, t + .09);
  assert.deepEqual([tone.stopTime, noise.stopTime], [t + .14, t + .14]);
  step(.06, {player: {jump: .09}});
  step(.08, {player: {jump: .01}});
  assert.equal(audio.bumpStopCount, 1);
  step(.01, {player: {jump: .09}});
  step(.01, {player: {jump: .01}});
  assert.equal(audio.bumpStopCount, 2);
  step(.2);
  assert.equal(audio.bumpStopCount, 2, 'held compression is a single impact');
  // Gradual multi-frame descent from >0.06 through intermediate airborne frames to touchdown must still fire once
  for (const jump of [.10, .05, .02, 0]) step(.02, {player: {jump}});
  assert.equal(audio.bumpStopCount, 3, 'gradual multi-frame landing triggers bump-stop thud');
});

test('inaudible compression and landing edges are consumed even while the context is suspended', () => {
  for (const gate of [{state: 'paused'}, {sound: false}, {sfxVolume: 0}, {state: 'countdown'}, {suspended: true}]) {
    const {audio, step, scope} = createAudioHarness();
    step(.02, {player: {jump: .1}});
    scope.chassisSusp = {heave: -.03, heaveVel: -.1};
    if (gate.suspended) audio.ctx.state = 'suspended';
    step(.02, {...gate, player: {jump: 0}});
    audio.ctx.state = 'running';
    step(.2, {sound: true, state: 'running', sfxVolume: .8});
    assert.equal(audio.bumpStopCount, 0);
    scope.chassisSusp.heave = 0;
    step(.01);
    scope.chassisSusp.heave = -.03;
    step(.01);
    assert.equal(audio.bumpStopCount, 1);
  }
});

test('6-speed virtual gearbox: monotonic in-gear RPM, 75ms upshift unload, 95ms rev-match blip > steady RPM, and overrun burble', () => {
  const {audio, step, scope} = createAudioHarness();
  const seenGears = new Set();
  const perGearSamples = new Map([[0, []], [1, []], [2, []], [3, []], [4, []], [5, []]]);
  let upshiftDetected = false;
  let upshiftCutGain = 0;
  let preUpshiftGain = 0;

  // Accelerate smoothly from 0 to 40 m/s across all 6 gears (dt = 1/60s, 5.5 m/s^2)
  let speed = 0;
  const dt = 1 / 60;
  for (let i = 0; i < 450; i++) {
    const prevGear = audio.gear;
    const prevGain = audio.engineGain.gain.target;
    speed = Math.min(40, speed + 5.5 * dt);
    step(dt, {player: {speed, vS: speed}, input: {gas: true, brake: false}});
    seenGears.add(audio.gear);
    assert.ok(audio.rpm >= 48 && audio.rpm <= 220, `RPM ${audio.rpm} must stay within [48, 220]`);

    if (audio.gear > prevGear && !upshiftDetected) {
      upshiftDetected = true;
      preUpshiftGain = prevGain;
      upshiftCutGain = audio.engineGain.gain.target;
      assert.ok(Math.abs(audio.upshiftTimer - 0.075) < 1e-6, 'upshift must arm 75ms unload envelope');
      assert.ok(upshiftCutGain < preUpshiftGain * 0.72, 'upshift cut must momentarily unload engine gain');
      assert.ok(audio.engine1.frequency.target < audio.rpm, 'upshift cut must momentarily unload oscillator pitch');
    }

    // Collect post-shift coupled RPM samples inside each gear to verify strict monotonicity
    if (audio.upshiftTimer === 0 && speed < 39.8) {
      perGearSamples.get(audio.gear).push(audio.rpm);
    }
  }

  assert.deepEqual([...seenGears].sort(), [0, 1, 2, 3, 4, 5], 'acceleration 0->40 m/s must traverse all 6 gears');
  assert.ok(upshiftDetected, 'at least one upshift unload event must trigger');

  for (const [gear, samples] of perGearSamples.entries()) {
    assert.ok(samples.length >= 12, `gear ${gear} should have ample steady acceleration samples`);
    for (let i = 1; i < samples.length; i++) {
      assert.ok(
        samples[i] > samples[i - 1] - 1e-6,
        `gear ${gear} RPM must be monotonic during steady acceleration (${samples[i - 1]} -> ${samples[i]})`
      );
    }
  }

  // Settle in 4th gear (gear = 3) at 21.0 m/s, then brake across downshift threshold (< 18.2 m/s) into 3rd gear (gear = 2)
  for (let i = 0; i < 30; i++) {
    step(dt, {player: {speed: 21.0, vS: 21.0}, input: {gas: false, brake: true}});
  }
  assert.equal(audio.gear, 3);

  // Brake to 17.6 m/s (> 4 m/s) to trigger 4th -> 3rd downshift rev-match blip
  step(dt, {player: {speed: 17.6, vS: 17.6}, input: {gas: false, brake: true}});
  assert.equal(audio.gear, 2, 'braking across threshold must downshift to gear 2');
  assert.ok(Math.abs(audio.blipTimer - 0.095) < 1e-6, 'downshift under braking must trigger 95ms rev-match blip');

  const steadyTargetAt17_6 = scope.__api.gearSteadyRpm(17.6, 2, false);
  const blipImmediateRpm = audio.rpm;
  const blipIntakeCutoff = audio.engineFilter.frequency.target;
  step(0.025, {player: {speed: 17.6, vS: 17.6}, input: {gas: false, brake: true}});
  const blipPeakRpm = Math.max(blipImmediateRpm, audio.rpm);

  // Advance past 95ms blip window at constant 17.6 m/s to measure settled steady-state RPM & overrun coast filter
  for (let i = 0; i < 25; i++) {
    step(0.015, {player: {speed: 17.6, vS: 17.6}, input: {gas: false, brake: false}});
  }
  assert.equal(audio.blipTimer, 0, 'rev-match blip must finish after 95ms');
  const settledRpm = audio.rpm;
  const coastFilterCutoff = audio.engineFilter.frequency.target;

  assert.ok(
    blipPeakRpm > settledRpm + 12 && blipPeakRpm > steadyTargetAt17_6 + 12,
    `Rev-Match Blip RPM (${blipPeakRpm.toFixed(2)}) must exceed steady-state RPM (${settledRpm.toFixed(2)})`
  );
  assert.ok(
    blipIntakeCutoff > coastFilterCutoff + 450,
    `Rev-Match Blip intake filter (${blipIntakeCutoff.toFixed(0)} Hz) must surge above overrun coast cutoff (${coastFilterCutoff.toFixed(0)} Hz)`
  );

  // Verify overrun burble and narrowed lowpass when coasting (!gas && speed > 6) vs on-throttle
  let maxBurbleSubGain = 0;
  for (let i = 0; i < 20; i++) {
    step(0.013, {player: {speed: 17.6, vS: 17.6}, input: {gas: false, brake: false}});
    maxBurbleSubGain = Math.max(maxBurbleSubGain, audio.subGain.gain.target);
  }
  assert.ok(audio.overrun > 0, 'coasting above 6 m/s with gas released must engage overrun mode');
  assert.ok(maxBurbleSubGain > 0.62, `overrun burble must pulse sub-bass exhaust gain above 0.60 baseline (got ${maxBurbleSubGain})`);

  for (let i = 0; i < 15; i++) {
    step(0.016, {player: {speed: 17.6, vS: 17.6}, input: {gas: true, brake: false}});
  }
  assert.ok(
    audio.engineFilter.frequency.target > coastFilterCutoff + 400,
    're-applying throttle must open intake lowpass significantly wider than overrun coasting'
  );
});

test('two-stage tire grip-edge -> breakaway scrub & kerb rumble strip activation and instant mute off-kerb/airborne/paused', () => {
  const {audio, step} = createAudioHarness();

  // Stage 1: pre-limit grip-edge slip (0.055 rad) warns with tireEdge hum before heavy slip squeal
  step(1 / 60, {
    player: {s: 40, l: 0, speed: 22, vS: 22, yaw: 0.055, velocityYaw: 0, jump: 0, drifting: false},
    input: {gas: true, brake: false},
  });
  const edgeHumGain = audio.tireEdge.gain.gain.target;
  const preLimitSquealGain = audio.tire.gain.gain.target;
  const preLimitSquealFreq = audio.tire.filter.frequency.target;
  assert.ok(edgeHumGain > 0.01, 'grip-edge slip must activate pre-limit tireEdge warning hum');

  // Stage 2: breakaway drift slip (0.28 rad) expands bandpass tire squeal gain, frequency and Q
  step(1 / 60, {
    player: {s: 42, l: 0, speed: 22, vS: 22, yaw: 0.28, velocityYaw: 0, jump: 0, drifting: true},
    input: {gas: true, brake: false},
  });
  assert.ok(audio.tire.gain.gain.target > preLimitSquealGain * 3, 'breakaway slip must strongly expand main tire squeal gain');
  assert.ok(audio.tire.filter.frequency.target > preLimitSquealFreq + 200, 'breakaway slip must raise bandpass squeal frequency');

  // Kerb rumble strip: riding raised kerb at |l| = 6.75 (grounded, speed > 3.5)
  step(1 / 60, {
    player: {s: 55.2, l: 6.75, speed: 16, vS: 16, yaw: 0, velocityYaw: 0, jump: 0, drifting: false},
    input: {gas: true, brake: false},
  });
  const kerbGainSlow = audio.kerb.gain.gain.target;
  const kerbFreqSlow = audio.kerb.osc.frequency.target;
  assert.ok(kerbGainSlow > 0.02, `kerb layer must activate at |l| = 6.75 (got ${kerbGainSlow})`);
  assert.ok(kerbFreqSlow >= 85 && kerbFreqSlow <= 150, `kerb frequency ${kerbFreqSlow} must lie in [85, 150] Hz`);

  // Faster kerb traversal modulates rumble pitch proportionally higher within [85, 150] Hz (and works on left kerb l = -6.75)
  step(1 / 60, {
    player: {s: 58.1, l: -6.75, speed: 30, vS: 30, yaw: 0, velocityYaw: 0, jump: 0, drifting: false},
  });
  const kerbFreqFast = audio.kerb.osc.frequency.target;
  assert.ok(audio.kerb.gain.gain.target > kerbGainSlow * 0.8, 'left kerb at l = -6.75 must also activate kerb rumble');
  assert.ok(kerbFreqFast > kerbFreqSlow && kerbFreqFast <= 150, 'kerb rumble frequency must scale proportionally with speed');

  // Returning to track center l = 0 mutes kerb immediately
  step(1 / 60, {player: {l: 0, jump: 0, speed: 30}});
  assert.equal(audio.kerb.gain.gain.target, 0, 'returning to track center l = 0 must silence kerb layer');

  // Re-enter kerb |l| = 6.75, then launch airborne jump = 0.5 -> must mute immediately
  step(1 / 60, {player: {l: 6.75, jump: 0.02, speed: 24}});
  assert.ok(audio.kerb.gain.gain.target > 0, 'grounded on kerb re-enables kerb rumble');
  step(1 / 60, {player: {l: 6.75, jump: 0.5, speed: 24}});
  assert.equal(audio.kerb.gain.gain.target, 0, 'airborne jump = 0.5 over kerb must silence kerb layer');

  // Grounded on kerb while paused -> must mute immediately
  step(1 / 60, {state: 'paused', player: {l: 6.75, jump: 0, speed: 24}});
  assert.equal(audio.kerb.gain.gain.target, 0, 'pausing on kerb must silence kerb layer');
});

test('spatial rival Doppler pass-by: left overtake pan < 0, approach Doppler > 1, recede Doppler < 1, inverse-square peak, and >30m/pause mute', () => {
  const {audio, step} = createAudioHarness({withStereoPanner: true});
  assert.ok(audio.rival.panner, 'StereoPannerNode must be wired when createStereoPanner is available');

  const playerBase = {s: 200, l: 0, speed: 24, vS: 24, vL: 0, yaw: 0, velocityYaw: 0, jump: 0};

  // 1. Rival approaching from 10m behind in left lane (l = -2.4) at 38 m/s (+14 m/s closing speed)
  step(1 / 60, {
    state: 'running',
    player: playerBase,
    raceBots: [{s: 190, l: -2.4, speed: 38, vS: 38, vL: 0, yaw: 0}],
  });
  const approachDoppler = audio.rival.doppler;
  const approachFreq = audio.rival.osc1.frequency.target;
  const approachGain = audio.rival.gain.gain.target;
  const approachPan = audio.rival.panner.pan.target;

  assert.ok(approachPan < 0 && approachPan >= -0.88, `left-lane approaching rival must pan left (< 0), got ${approachPan}`);
  assert.ok(approachDoppler > 1.0 && approachDoppler <= 1.28, `approaching rival must have Doppler > 1.0, got ${approachDoppler}`);
  assert.ok(approachGain > 0, 'nearby rival within 24m must have positive gain');

  // 2. Rival wheel-to-wheel alongside on left (s = 200, l = -2.4) -> loudest inverse-square gain & widest left pan
  for (let i = 0; i < 4; i++) {
    step(1 / 60, {
      player: playerBase,
      raceBots: [{s: 200, l: -2.4, speed: 38, vS: 38, vL: 0, yaw: 0}],
    });
  }
  const alongsideGain = audio.rival.gain.gain.target;
  const alongsidePan = audio.rival.panner.pan.target;
  assert.ok(alongsidePan < approachPan && alongsidePan >= -0.88, 'wheel-to-wheel left pass must pan wider left within [-0.88, 0)');
  assert.ok(alongsideGain > approachGain * 3, 'inverse-square attenuation must peak sharply at closest wheel-to-wheel distance');

  // 3. Rival pulls 10m ahead on left (s = 210, l = -2.4) at 38 m/s -> receding Doppler < 1.0 & lower pitch!
  for (let i = 0; i < 4; i++) {
    step(1 / 60, {
      player: playerBase,
      raceBots: [{s: 210, l: -2.4, speed: 38, vS: 38, vL: 0, yaw: 0}],
    });
  }
  const recedeDoppler = audio.rival.doppler;
  const recedeFreq = audio.rival.osc1.frequency.target;
  const recedePan = audio.rival.panner.pan.target;

  assert.ok(recedePan < 0, `rival pulling ahead on left must remain panned left (< 0), got ${recedePan}`);
  assert.ok(recedeDoppler < 1.0 && recedeDoppler >= 0.78, `receding rival must have Doppler < 1.0, got ${recedeDoppler}`);
  assert.ok(recedeFreq < approachFreq, `pass-by Doppler drop must lower rival frequency (${approachFreq.toFixed(1)} -> ${recedeFreq.toFixed(1)} Hz)`);

  // 4. Right-side rival produces positive right-ear pan (> 0)
  for (let i = 0; i < 6; i++) {
    step(1 / 60, {
      player: playerBase,
      raceBots: [{s: 201, l: 2.5, speed: 30, vS: 30, vL: 0, yaw: 0}],
    });
  }
  assert.ok(audio.rival.panner.pan.target > 0 && audio.rival.panner.pan.target <= 0.88, 'right-side rival must pan to right ear (> 0)');

  // 5. Rival beyond 30m -> gain drops strictly to 0
  step(1 / 60, {
    player: playerBase,
    raceBots: [{s: 235, l: -2.4, speed: 38, vS: 38, vL: 0, yaw: 0}],
  });
  assert.equal(audio.rival.gain.gain.target, 0, 'rival > 30m away must mute to 0 gain');

  // 6. Nearby rival while paused or muted -> gain drops strictly to 0
  step(1 / 60, {
    state: 'running',
    player: playerBase,
    raceBots: [{s: 198, l: -2.2, speed: 35, vS: 35, vL: 0, yaw: 0}],
  });
  assert.ok(audio.rival.gain.gain.target > 0);
  step(1 / 60, {state: 'paused'});
  assert.equal(audio.rival.gain.gain.target, 0, 'paused state must mute rival engine gain');
  step(1 / 60, {state: 'running', sound: false});
  assert.equal(audio.rival.gain.gain.target, 0, 'muted sound must mute rival engine gain');
});

test('minimal AudioContext without createStereoPanner or createWaveShaper degrades cleanly with zero errors', () => {
  const {audio, step, connections} = createAudioHarness({
    withStereoPanner: false,
    withWaveShaper: false,
  });

  assert.equal(audio.rival.panner, null, 'panner should be null when createStereoPanner is unavailable');
  assert.ok(
    connections.some(([from, to]) => from === audio.rival.gain && to === audio.master),
    'rival gain must connect directly to master when StereoPannerNode is absent'
  );

  // Exercise full updateAudio path (gear shifts, kerb, rival Doppler) without throwing
  assert.doesNotThrow(() => {
    step(1 / 60, {
      player: {s: 100, l: 6.8, speed: 28, vS: 28, vL: 0, yaw: 0.12, velocityYaw: 0, jump: 0, drifting: true},
      input: {gas: true, brake: false},
      raceBots: [{s: 95, l: 4.5, speed: 36, vS: 36, vL: 0, yaw: 0}],
    });
    step(1 / 60, {
      player: {s: 101, l: 0, speed: 16, vS: 16, vL: 0, yaw: 0, velocityYaw: 0, jump: 0, drifting: false},
      input: {gas: false, brake: true},
      raceBots: [],
    });
  });

  assert.equal(audio.rival.gain.gain.target, 0);
  assert.equal(audio.kerb.gain.gain.target, 0);
});

test('Web Audio 3D HRTF spatial soundscape positions dual-rival Doppler, seaward Pacific surf, and cliff early reflection without NaN or clipping', () => {
  const {audio, step} = createAudioHarness({withHrtfPanner: true});
  assert.equal(audio.rival.panner3d?.panningModel, 'HRTF');
  assert.equal(audio.rival2?.panner3d?.panningModel, 'HRTF');
  assert.equal(audio.spatialCoast?.surfPan?.panningModel, 'HRTF');
  assert.equal(audio.spatialCoast?.cliffPan?.panningModel, 'HRTF');

  step(1 / 60, {
    player: {s: 120, l: -4.2, speed: 32, vS: 32, vL: 0, yaw: 0, velocityYaw: 0, jump: 0, drifting: false},
    input: {gas: true, brake: false},
    raceBots: [
      {s: 125, l: 1.4, speed: 30, vS: 30, vL: 0, yaw: 0},
      {s: 111, l: -1.8, speed: 36, vS: 36, vL: 0, yaw: 0},
    ],
  });

  assert.equal(audio.rival.active, true);
  assert.equal(audio.rival2.active, true);
  assert.ok(audio.rival.panner3d.positionX.target > 4, 'right-side rival positions at +X in 3D HRTF space');
  assert.ok(audio.rival.panner3d.positionZ.target < -4, 'ahead rival positions at -Z in 3D HRTF space');
  assert.ok(audio.rival2.panner3d.positionZ.target > 5, 'trailing rival positions at +Z in 3D HRTF space');
  assert.ok(audio.rival2.doppler > 1.0, 'closing trailing rival shifts Doppler > 1.0');
  assert.ok(audio.spatialCoast.surfGain.gain.target > 0 && audio.spatialCoast.surfGain.gain.target < 0.05);
  assert.ok(audio.spatialCoast.cliffGain.gain.target > 0 && audio.spatialCoast.cliffGain.gain.target < 0.2);

  step(1 / 60, {state: 'paused'});
  assert.equal(audio.rival.gain.gain.target, 0);
  assert.equal(audio.rival2.gain.gain.target, 0);
  assert.equal(audio.spatialCoast.surfGain.gain.target, 0);
  assert.equal(audio.spatialCoast.cliffGain.gain.target, 0);
});

