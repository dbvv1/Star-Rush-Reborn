import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {Window} from 'happy-dom';
import {clientSource} from '../build.mjs';

const shellHtml = readFileSync(new URL('../game-shell.html', import.meta.url), 'utf8');

const hooks = `
window.telemetryQA = {
  player, input, heldCodes, physics, reset, start, finish, goHome,
  prepareRaceFeatures, updateRaceFeatures, updateDrivingAssists, updateHUD,
  chooseTrack, chooseMode, trackInfo, raceDistance, raceClock, formatTime,
  get state() { return state; }, set state(v) { state = v; },
  get elapsed() { return elapsed; }, set elapsed(v) { elapsed = v; },
  get event() { return eventType; }, set event(v) { eventType = v; },
  get mode() { return raceMode; },
  get splits() { return raceSplits; }, set splits(v) { raceSplits = v; },
  get lapTimes() { return lapTimes; }, set lapTimes(v) { lapTimes = v; },
  get ghostRun() { return ghostRun; }, set ghostRun(v) { ghostRun = v; },
  set dnf(v) { raceDNF = v; },
  set ghostPoints(v) { ghostPoints = v; },
  get ghostPose() { return ghostPose; }, set ghostPose(v) { ghostPose = v; },
  get settings() { return settings; },
  get radar() { return lastMinimapRadar; },
  get traceSamples() { return lapTraceSamples; },
  minimap: () => minimap(),
};`;

const bundleCache = new Map();
async function getBundle(model, withCaptureStub = false) {
  const key = model + (withCaptureStub ? ':capture' : '');
  if (bundleCache.has(key)) return bundleCache.get(key);
  const plugins = withCaptureStub ? [{
    name: 'gpu-double',
    setup(b) {
      b.onLoad({filter: /render-three(-island)?\.js$/}, () => ({
        contents: `export function createThreeBackend(canvas){const gl=canvas.getContext('webgl2');return {renderer:{getContext:()=>gl},assetsReady:Promise.resolve({status:'disabled'}),skyReady:false,render(){return {drawCalls:1,triangles:1,effectiveQuality:'high'};}};}
export const createIslandThreeBackend=createThreeBackend;`,
        loader: 'js',
      }));
    },
  }] : [];
  const result = await build({
    stdin: {contents: clientSource(hooks, model), resolveDir: process.cwd(), loader: 'js'},
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    plugins,
  });
  const code = result.outputFiles[0].text;
  bundleCache.set(key, code);
  return code;
}

function stubCanvas2D(win) {
  const ctx2d = {
    canvas: null,
    save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, setTransform() {},
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {},
    fill() {}, stroke() {}, clip() {}, fillText() {}, strokeText() {}, drawImage() {},
    measureText: () => ({width: 12}),
    createLinearGradient: () => ({addColorStop() {}}),
    createRadialGradient: () => ({addColorStop() {}}),
  };
  win.HTMLCanvasElement.prototype.getContext = function getContext(type) {
    if (type === '2d') return {...ctx2d, canvas: this};
    if (type === 'webgl2') return this.__allowWebGL2 ? {} : null;
    return null;
  };
}

async function bootClient(model, url = 'http://localhost:8787/road', seedStorage = {}, withCaptureStub = false) {
  const win = new Window({url, width: 1280, height: 720});
  win.document.write(shellHtml);
  stubCanvas2D(win);
  if (withCaptureStub) {
    const sceneCanvas = win.document.getElementById('scene');
    if (sceneCanvas) sceneCanvas.__allowWebGL2 = true;
  }
  for (const [k, v] of Object.entries(seedStorage)) {
    win.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  win.requestAnimationFrame = () => 1;
  win.cancelAnimationFrame = () => {};
  win.fetch = async () => new Response(JSON.stringify({items: []}), {status: 200});
  const code = await getBundle(model, withCaptureStub);
  win.eval(code);
  return win;
}

test('road telemetry HUD updates throttle, brake, steering and GRIP -> EDGE -> SLIP while staying hidden on legacy and capture modes', async () => {
  const winRoad = await bootClient('road', 'http://localhost:8787/road');
  try {
    const qa = winRoad.telemetryQA;
    const doc = winRoad.document;
    const tel = doc.getElementById('roadTelemetry');
    const thr = doc.getElementById('thrBar');
    const brk = doc.getElementById('brkBar');
    const steer = doc.getElementById('steerTick');
    const grip = doc.getElementById('gripBadge');

    assert.equal(tel.hidden, false, '#roadTelemetry is visible in /road gameplay');
    assert.equal(grip.textContent, 'GRIP');

    qa.start(false);
    qa.state = 'running';
    qa.elapsed = 4.2;
    qa.input.gas = true;
    qa.input.brake = false;
    qa.player.speed = 18;
    qa.player.steering = 0.65;
    qa.player.yaw = 0;
    qa.player.velocityYaw = 0;
    qa.player.turnRate = 0.05;
    for (let i = 0; i < 12; i++) qa.updateHUD(0.05);

    assert.ok(parseFloat(thr.style.width) > 90, `expected THR > 90%, got ${thr.style.width}`);
    assert.ok(parseFloat(brk.style.width) < 2, `expected BRK < 2%, got ${brk.style.width}`);
    assert.equal(steer.dataset.dir, 'right');
    assert.ok(parseFloat(steer.style.left) > 70, `expected right steer tick > 70%, got ${steer.style.left}`);
    assert.equal(grip.dataset.grip, 'grip');

    // Push lateral slip into EDGE band (80%..98% friction circle utilization: slip ~ 0.069 rad => ~0.86)
    qa.input.gas = false;
    qa.player.speed = 24;
    qa.player.yaw = 0.070;
    qa.player.velocityYaw = 0;
    qa.player.turnRate = 0.25;
    for (let i = 0; i < 18; i++) qa.updateHUD(0.05);
    assert.equal(grip.dataset.grip, 'edge');
    assert.equal(grip.textContent, 'EDGE');

    // Push heavy braking + high lateral slip into SLIP saturation (>= 98%)
    qa.input.brake = true;
    qa.player.yaw = 0.14;
    qa.player.velocityYaw = 0;
    for (let i = 0; i < 18; i++) qa.updateHUD(0.05);
    assert.equal(grip.dataset.grip, 'slip');
    assert.equal(grip.textContent, 'SLIP');
    assert.ok(parseFloat(brk.style.width) > 90, `expected BRK > 90%, got ${brk.style.width}`);
  } finally {
    await winRoad.happyDOM.close();
  }

  const winLegacy = await bootClient('legacy', 'http://localhost:8787/legacy');
  try {
    const tel = winLegacy.document.getElementById('roadTelemetry');
    assert.equal(tel.hidden, true, '#roadTelemetry remains hidden on /legacy');
    winLegacy.telemetryQA.start(false);
    winLegacy.telemetryQA.state = 'running';
    winLegacy.telemetryQA.updateHUD(0.05);
    assert.equal(tel.hidden, true);
  } finally {
    await winLegacy.happyDOM.close();
  }

  const winCap = await bootClient('road', 'http://localhost:8787/road?capture=1&shot=coast-chase', {}, true);
  try {
    const tel = winCap.document.getElementById('roadTelemetry');
    assert.equal(tel.hidden, true, '#roadTelemetry stays hidden during deterministic captureRuntime.active');
  } finally {
    await winCap.happyDOM.close();
  }
});

test('live spatial PB Ghost delta interpolates continuously by s during running and clears strictly on countdown', async () => {
  const ghostPayload = {
    version: 1,
    track: 'coast-reborn',
    time: 60.0,
    splits: [20.0, 40.0, 60.0],
    laps: [60.0],
    date: 1733700000000,
    points: [
      [0.0, 0.0, 0, 0, 0],
      [5.0, 100.0, 0, 0, 0],
      [10.0, 220.0, 0, 0, 0],
      [20.0, 500.0, 0, 0, 0],
    ],
  };
  const win = await bootClient('road', 'http://localhost:8787/road', {
    'star-rush-best-reborn-road-v2-coast-reborn': ghostPayload,
  });
  try {
    const qa = win.telemetryQA;
    const splitDelta = win.document.getElementById('splitDelta');

    qa.event = 'timeTrial';
    qa.chooseTrack('coast-reborn');
    qa.start(false);
    assert.equal(qa.state, 'countdown');
    assert.equal(splitDelta.textContent, '', 'countdown must keep #splitDelta strictly empty');
    qa.updateHUD(0.05);
    assert.equal(splitDelta.textContent, '', 'updateHUD during countdown must never write #splitDelta');

    // Enter running at player.s = 160m (midpoint between s=100@5.0s and s=220@10.0s => ghostTimeAtS = 7.50s)
    // Note: raceClock() === Math.max(0, elapsed - 3), so elapsed = 3 + desiredRaceClock!
    qa.state = 'running';
    qa.player.s = 160;
    const offset = qa.elapsed - qa.raceClock();
    qa.elapsed = offset + 7.15; // raceClock() = 7.15s => 0.35s faster than 7.50s PB ghost!
    qa.updateHUD(0.05);
    assert.equal(splitDelta.textContent, '−0.35 s');
    assert.equal(splitDelta.style.color, '#b9edcf');

    // Fall behind at player.s = 160m with raceClock() = 7.92s => +0.42s slower
    qa.elapsed = (qa.elapsed - qa.raceClock()) + 7.92;
    qa.updateHUD(0.05);
    assert.equal(splitDelta.textContent, '+0.42 s');
    assert.equal(splitDelta.style.color, '#f1b8c6');

    // Restart into countdown: #splitDelta resets cleanly to ''
    qa.start(false);
    assert.equal(qa.state, 'countdown');
    assert.equal(splitDelta.textContent, '');
  } finally {
    await win.happyDOM.close();
  }
});

test('post-race #sectorBreakdown renders multi-lap S1/S2/S3 net times, PB badges, best lap & consistency without touching #resultGrid rows', async () => {
  const priorGhost = {
    version: 1,
    track: 'coast-reborn',
    time: 61.5,
    // 2 laps * 3 sectors = 6 cumulative splits (or coast-reborn 1-3 laps; let's check trackInfo().laps)
    splits: [10.5, 21.0, 31.2, 41.8, 51.9, 61.5],
    laps: [31.2, 30.3],
    date: 1733700000000,
    points: [[0, 0, 0, 0, 0], [30, 900, 0, 0, 0], [61.5, 1876, 0, 0, 0]],
  };
  const win = await bootClient('road', 'http://localhost:8787/road', {
    'star-rush-best-reborn-road-v2-coast-reborn': priorGhost,
  });
  try {
    const qa = win.telemetryQA;
    const doc = win.document;
    qa.event = 'race';
    qa.chooseTrack('coast-reborn');
    qa.start(false);
    const laps = qa.trackInfo().laps;
    assert.ok(laps >= 1);

    // Build realistic cumulative splits for all configured laps
    // Make S1 of Lap 1 beat priorGhost (10.10 < 10.50 => PB!), S2 slower (10.80 > 10.50), S3 beat PB (9.90 < 10.20 => PB!)
    const cum = [];
    let acc = 0;
    const lapNets = [
      [10.1, 10.8, 9.9],  // Lap 1 = 30.8s
      [10.0, 10.2, 9.8],  // Lap 2 = 30.0s (Best Lap!)
      [10.4, 10.6, 10.2], // Lap 3 = 31.2s
    ];
    for (let l = 0; l < laps; l++) {
      const segs = lapNets[l] || [10.2, 10.3, 10.1];
      for (const s of segs) {
        acc = Number((acc + s).toFixed(2));
        cum.push(acc);
      }
    }
    qa.state = 'running';
    qa.splits = cum;
    qa.player.s = qa.raceDistance();
    qa.elapsed = 3 + acc;
    qa.finish();

    const resultRows = doc.querySelectorAll('#resultGrid .result-row');
    assert.equal(resultRows.length, 4, '4-car race must keep exact 4 .result-row elements inside #resultGrid');

    const breakdown = doc.getElementById('sectorBreakdown');
    assert.equal(breakdown.hidden, false, '#sectorBreakdown becomes visible on circuit completion');
    const lapRows = breakdown.querySelectorAll('.sector-lap-row');
    assert.equal(lapRows.length, laps);

    const pbCells = breakdown.querySelectorAll('.sector-cell.is-pb');
    assert.ok(pbCells.length >= 2, `expected PB sector badges when beating prior ghost splits, got ${pbCells.length}`);
    assert.ok(doc.getElementById('bestLapValue').textContent.length > 3);
    assert.ok(doc.getElementById('consistencyValue').textContent.startsWith('±'));

    // Verify legacy endless mode hides #sectorBreakdown
    qa.goHome();
    assert.equal(breakdown.hidden, true);
  } finally {
    await win.happyDOM.close();
  }

  const winEndless = await bootClient('legacy', 'http://localhost:8787/legacy');
  try {
    const qaE = winEndless.telemetryQA;
    const breakdownE = winEndless.document.getElementById('sectorBreakdown');
    qaE.chooseMode('endless');
    qaE.start(false);
    qaE.state = 'running';
    qaE.elapsed = 15;
    qaE.finish();
    assert.equal(breakdownE.hidden, true, '#sectorBreakdown stays hidden in endless mode');
  } finally {
    await winEndless.happyDOM.close();
  }
});

test('circuit minimap renders S1/S2 sector split ticks and live PB ghost diamond while respecting ghost visibility toggle', async () => {
  const win = await bootClient('road', 'http://localhost:8787/road');
  try {
    const qa = win.telemetryQA;
    qa.event = 'timeTrial';
    qa.chooseTrack('coast-reborn');
    qa.start(false);
    qa.state = 'running';
    qa.ghostPose = {s: 360, l: 1.5, yaw: 0.05, jump: 0};
    qa.settings.ghost = true;
    qa.minimap();
    assert.equal(qa.radar.sectorGates, 2, 'circuit minimap draws both S1 and S2 split gate ticks');
    assert.equal(qa.radar.ghostVisible, true, 'active ghostPose draws diamond on circuit minimap');
    assert.ok(Array.isArray(qa.radar.ghostPoint) && qa.radar.ghostPoint.every(Number.isFinite));

    qa.settings.ghost = false;
    qa.minimap();
    assert.equal(qa.radar.sectorGates, 2);
    assert.equal(qa.radar.ghostVisible, false, 'disabling ghost setting hides ghost diamond immediately');
  } finally {
    await win.happyDOM.close();
  }
});

test('post-race circuit telemetry trace records multi-lap speed/braking samples, skips launch grid for APEX MIN, switches laps, and supports interactive inspection', async () => {
  const win = await bootClient('road', 'http://localhost:8787/road');
  try {
    const qa = win.telemetryQA;
    const doc = win.document;
    qa.event = 'race';
    qa.chooseTrack('sakura-reborn');
    qa.start(false);
    qa.state = 'running';
    const len = qa.raceDistance() / 2;

    const plan = [
      {s: 5, spd: 12 / 3.6, brk: false},
      {s: 180, spd: 108 / 3.6, brk: false},
      {s: 420, spd: 82 / 3.6, brk: true},
      {s: 470, spd: 58 / 3.6, brk: false},
      {s: 950, spd: 102 / 3.6, brk: false},
      {s: len + 160, spd: 115 / 3.6, brk: false},
      {s: len + 425, spd: 78 / 3.6, brk: true},
      {s: len + 475, spd: 63 / 3.6, brk: false},
      {s: len + 980, spd: 110 / 3.6, brk: false},
    ];
    for (const step of plan) {
      qa.player.s = step.s;
      qa.player.speed = step.spd;
      qa.player.vS = step.spd;
      qa.input.brake = step.brk;
      qa.input.gas = !step.brk;
      qa.updateRaceFeatures(0.2);
    }
    assert.equal(qa.traceSamples.length, plan.length);

    qa.splits = [28.0, 58.0, 86.0, 113.0, 142.0, 169.0];
    qa.player.s = qa.raceDistance();
    qa.elapsed = 172;
    qa.finish();

    const wrap = doc.getElementById('paceTraceWrap');
    assert.ok(wrap, '#paceTraceWrap rendered inside #sectorBreakdown');
    assert.equal(doc.getElementById('traceTopSpeed').textContent, '115 km/h', 'defaults to best lap (Lap 2) top speed');
    assert.equal(doc.getElementById('traceMinApex').textContent, '63 km/h', 'best lap apex min speed');

    const lap1Btn = wrap.querySelector('[data-trace-lap="1"]');
    assert.ok(lap1Btn);
    lap1Btn.click();
    assert.equal(doc.getElementById('traceTopSpeed').textContent, '108 km/h');
    assert.equal(doc.getElementById('traceMinApex').textContent, '58 km/h');

    const cvs = doc.getElementById('paceTraceCanvas');
    cvs.dispatchEvent(new win.MouseEvent('click', {clientX: 120, clientY: 55}));
    const readout = doc.getElementById('traceInspectReadout').textContent;
    assert.match(readout, /^s \d+ m · \d+ km\/h · (?:GRIP|EDGE|SLIP|BRK) \d+%$/);
  } finally {
    await win.happyDOM.close();
  }
});
