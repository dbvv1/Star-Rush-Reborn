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
  chooseTrack, chooseMode, trackInfo, raceDistance, raceClock, formatTime, sampleGhostTimeAtS,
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
  get gg() { return {latG, longG, peakLatG, peakBrakeG, peakG, trailLength: ggLength}; },
  get gear() { return {label: gearBadgeEl?.textContent, gear: telemetryGear, rpmRatio: telemetryRpmRatio}; },
  get suspension() { return chassisSusp; },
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

function stubCanvas2D(win, withWebGL2) {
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
    if (type === 'webgl2' && withWebGL2) return this.__gl ??= {isContextLost: () => false, finish() {}, getParameter: () => '', getExtension: () => null};
    return null;
  };
}

async function bootClient(model, url = 'http://localhost:8787/road', seedStorage = {}, withCaptureStub = false) {
  const win = new Window({url, width: 1280, height: 720});
  win.document.write(shellHtml);
  stubCanvas2D(win, withCaptureStub);
  if (withCaptureStub) {
    win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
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
    winLegacy.telemetryQA.player.roadU = 50;
    winLegacy.telemetryQA.updateHUD(0.05);
    assert.equal(winLegacy.telemetryQA.gear.rpmRatio, 0);
    assert.equal(tel.querySelector('#gearBadge').dataset.redline, undefined);
    assert.equal(tel.querySelector('#rpmStrip').dataset.lit, '0');
    assert.equal(tel.hidden, true);
  } finally {
    await winLegacy.happyDOM.close();
  }

  const winCap = await bootClient('road', 'http://localhost:8787/road?capture=1&shot=coast-chase', {}, true);
  try {
    const tel = winCap.document.getElementById('roadTelemetry');
    assert.equal(tel.hidden, true, '#roadTelemetry stays hidden during deterministic captureRuntime.active');
    const canvas = tel.querySelector('#ggDiagram');
    canvas.getContext = () => assert.fail('capture must skip G-G rendering');
    assert.ok(winCap.telemetryQA, winCap.__shot?.error);
    const deadline = Date.now() + 20000;
    while (!winCap.__shot?.ready && !winCap.__shot?.error && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(winCap.__shot?.ready, true, winCap.__shot?.error);
    const rpmRow = tel.querySelector('.rpm-row');
    const observer = new winCap.MutationObserver(() => {});
    observer.observe(rpmRow, {attributes: true, childList: true, subtree: true});
    winCap.telemetryQA.updateHUD(.05);
    assert.equal(observer.takeRecords().length, 0);
    observer.disconnect();
    assert.equal(winCap.telemetryQA.gear.rpmRatio, 0);
    assert.equal(tel.querySelector('#gearBadge').dataset.redline, undefined);
    assert.equal(canvas.closest('[hidden]'), tel);
    assert.equal(winCap.telemetryQA.gg.trailLength, 0);
  } finally {
    await winCap.happyDOM.close();
  }
});

test('road gearbox follows six forward gears, shift hysteresis, reverse, redline and restart', async () => {
  const win = await bootClient('road');
  try {
    const qa = win.telemetryQA, doc = win.document;
    const badge = doc.querySelector('#gearBadge'), strip = doc.querySelector('#rpmStrip');
    function check(label, rpm) {
      const ratio = (rpm - 50) / 162;
      const lit = Math.round(ratio * 8), redline = String(ratio >= .88);
      assert.equal(qa.gear.label, label);
      assert.equal(qa.gear.gear, label === 'N' || label === 'R' ? 0 : Number(label) - 1);
      assert.ok(Math.abs(qa.gear.rpmRatio - ratio) < 1e-8);
      assert.equal(badge.dataset.gear, label);
      assert.equal(badge.dataset.redline, redline);
      assert.equal(strip.dataset.redline, redline);
      assert.equal(strip.dataset.lit, String(lit));
      assert.equal(strip.getAttribute('aria-valuenow'), String(Math.round(ratio * 100)));
      assert.equal(strip.children.length, 8);
      Array.from(strip.children).forEach((led, i) => assert.equal(led.classList.contains('on'), i < lit));
    }
    qa.start(false);
    check('N', 50);
    qa.state = 'running';
    qa.input.gas = true;
    for (const [u, label, rpm] of [[0,'1',62],[7.5,'2',123.5],[7,'2',118.6],
      [13.5,'3',143.15],[20,'4',155],[27,'5',163.4],[34.5,'6',165.575],
      [42,'6',190.7],[43,'6',194.05],[50,'6',212]]) {
      qa.player.roadU = u;
      qa.updateHUD(.05);
      check(label, rpm);
    }
    qa.player.roadU = NaN;
    qa.player.speed = 50;
    qa.updateHUD(.05);
    check('6', 212);
    qa.player.roadU = -1.6;
    qa.input.gas = false;
    qa.input.brake = true;
    qa.updateHUD(.05);
    check('R', 80.32);
    delete qa.player.roadU;
    qa.player.yaw = 0.5;
    qa.player.vS = -1.6 * Math.cos(0.5);
    qa.player.vL = -1.6 * Math.sin(0.5);
    qa.player.speed = 1.6;
    qa.updateHUD(.05);
    check('R', 80.32);
    qa.start(false);
    check('N', 50);
  } finally {
    await win.happyDOM.close();
  }
});

test('compact G-G skips context acquisition while retaining live readings and race peaks', async () => {
  const win = await bootClient('road');
  try {
    const qa = win.telemetryQA, doc = win.document;
    const canvas = doc.querySelector('#ggDiagram');
    const ctx = canvas.getContext('2d');
    let draws = 0;
    canvas.getContext = () => { draws++; return ctx; };
    win.innerHeight = 500;
    qa.start(false);
    qa.state = 'running';
    Object.assign(qa.suspension, {ay: 9.80665, ax: -2 * 9.80665});
    qa.updateHUD(.5);
    assert.equal(draws, 0);
    assert.equal(qa.gg.peakLatG, 1);
    assert.equal(qa.gg.peakBrakeG, 2);
    assert.equal(doc.querySelector('#ggPeakLive').textContent, 'MAX 2.24');
    assert.equal(doc.querySelector('#ggValue').textContent, '2.23 G');
    win.innerHeight = 501;
    qa.updateHUD(.05);
    assert.equal(draws, 1);
  } finally {
    await win.happyDOM.close();
  }
});

test('road G-G vector, fading trail and race peaks follow signed body acceleration and reset on restart', async () => {
  const win = await bootClient('road');
  try {
    const qa = win.telemetryQA, doc = win.document;
    const canvas = doc.querySelector('#roadTelemetry .gg-row #ggDiagram');
    const ctx = canvas.getContext('2d'), arcs = [], dots = [], lines = [];
    ctx.arc = (x, y, r) => arcs.push([x, y, r]);
    ctx.fillRect = (x, y) => dots.push([x, y, ctx.globalAlpha]);
    ctx.lineTo = (x, y) => lines.push([x, y]);
    canvas.getContext = () => ctx;
    qa.start(false);
    const gravity = 9.80665;
    Object.assign(qa.suspension, {ay: -1.14 * gravity, ax: -.92 * gravity});
    qa.updateHUD(.05);
    assert.equal(qa.gg.trailLength, 0);
    qa.state = 'running';
    qa.updateHUD(.05);
    assert.ok(qa.gg.latG < 0 && qa.gg.latG > -1.14);
    for (let i = 0; i < 36; i++) qa.updateHUD(.05);
    dots.length = arcs.length = lines.length = 0;
    qa.updateHUD(.05);
    assert.equal(qa.gg.trailLength, 28);
    assert.equal(dots.length, 28);
    assert.ok(dots.every((p, i) => !i || p[2] > dots[i-1][2]));
    const scale = 30 / 2.2;
    assert.deepEqual(arcs.slice(0, 3), [.5, 1, 1.5].map(g => [34, 34, g * scale]));
    const tip = [34 + qa.gg.latG * scale, 34 - qa.gg.longG * scale];
    assert.deepEqual(lines.at(-1), tip);
    assert.deepEqual(arcs.at(-1).slice(0, 2), tip);
    assert.equal(doc.getElementById('ggValue').textContent, '1.46 G');
    assert.equal(doc.getElementById('ggPeakLive').textContent, 'MAX 1.46');
    Object.assign(qa.suspension, {ay: 0, ax: 0});
    Object.assign(qa.player, {roadAy: .6 * gravity, roadAx: -3 * gravity});
    qa.updateHUD(.5);
    assert.ok(Math.abs(qa.gg.latG - .6) < .002);
    assert.ok(qa.gg.longG < -2.19 && qa.gg.longG >= -2.2, 'canvas display vector clamps to -2.2G');
    assert.equal(qa.gg.peakBrakeG.toFixed(2), '3.00', 'unclamped braking peak preserves true 3.00 G measurement');
    Object.assign(qa.player, {roadAy: 0, roadAx: 0, speed: gravity, turnRate: -.4});
    qa.updateHUD(.5);
    assert.ok(Math.abs(qa.gg.latG + .4) < .002);
    qa.state = 'paused';
    Object.assign(qa.suspension, {ay: -50, ax: -50});
    qa.updateHUD(.5);
    assert.equal(qa.gg.peakLatG.toFixed(2), '1.14');
    assert.equal(qa.gg.peakBrakeG.toFixed(2), '3.00');
    qa.state = 'running'; qa.splits = [10, 20, 30]; qa.elapsed = 33;
    qa.player.s = qa.raceDistance(); qa.finish();
    assert.equal(doc.querySelector('#optLapValue').textContent, qa.formatTime(30));
    assert.equal(doc.querySelector('.sector-cell.is-session-best'), null);
    assert.equal(doc.querySelector('.sector-summary #peakLatGValue').textContent, '1.14 G');
    assert.equal(doc.querySelector('.sector-summary #peakBrakeGValue').textContent, '3.00 G');
    qa.start(false);
    assert.ok(Object.values(qa.gg).every(v => v === 0));
    assert.equal(doc.getElementById('ggValue').textContent, '0.00 G');
    assert.equal(doc.getElementById('ggPeakLive').textContent, 'MAX 0.00');
  } finally {
    await win.happyDOM.close();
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
    track: 'sakura-reborn',
    time: 61.5,
    splits: [10.5, 21.0, 31.2, 41.8, 51.9, 61.5],
    laps: [31.2, 30.3],
    date: 1733700000000,
    points: [[0, 0, 0, 0, 0], [30, 900, 0, 0, 0], [61.5, 1876, 0, 0, 0]],
  };
  const win = await bootClient('road', 'http://localhost:8787/road', {
    'star-rush-best-reborn-road-v2-sakura-reborn': priorGhost,
  });
  try {
    const qa = win.telemetryQA;
    const doc = win.document;
    qa.event = 'race';
    qa.chooseTrack('sakura-reborn');
    qa.start(false);
    const laps = qa.trackInfo().laps;
    assert.equal(laps, 2);
    // L1 = 10 + 11 + 9, L2 = 10 + 9 + 10. S1 ties, OPT = 28.
    const cum = [10, 21, 30, 40, 49, 59];
    const acc = cum.at(-1);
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
    assert.equal(doc.querySelector('#optLapValue').textContent, qa.formatTime(28) + ' (−1.00s)');
    for (const [i, row] of Array.from(lapRows).entries()) {
      const expected = i === 0 ? ['S1', 'S3'] : ['S1', 'S2'];
      assert.deepEqual(Array.from(row.querySelectorAll('.is-session-best'), td => td.dataset.sector), expected);
      assert.deepEqual(Array.from(row.querySelectorAll('[data-session-best="true"]'), td => td.dataset.sector), expected);
    }
    assert.ok(lapRows[0].querySelector('.is-session-best.is-pb .pb-badge'));

    const pbCells = breakdown.querySelectorAll('.sector-cell.is-pb');
    assert.ok(pbCells.length >= 2, `expected PB sector badges when beating prior ghost splits, got ${pbCells.length}`);

    // Verify exact 0.005s IEEE-754 boundary (20 - 19.995 = 0.004999999999999005) and strict near-tie rejection
    qa.start(false);
    qa.state = 'running';
    qa.splits = [5, 10, 20, 25, 29.995, 40];
    qa.player.s = qa.raceDistance();
    qa.elapsed = 40;
    qa.finish();
    assert.equal(doc.querySelector('#optLapValue').textContent, qa.formatTime(19.995) + ' (−0.01s)');

    qa.start(false);
    qa.state = 'running';
    qa.splits = [10.00496, 20, 30, 40.01, 50, 60];
    qa.player.s = qa.raceDistance();
    qa.elapsed = 60;
    qa.finish();
    const s1Best = Array.from(doc.querySelectorAll('.sector-cell.is-session-best[data-sector="S1"]'));
    assert.equal(s1Best.length, 1, 'genuinely slower S1 (10.00504 vs 10.00496) must not be marked session-best');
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
    const legendLabels = [...wrap.querySelectorAll('.pace-legend > span')].map(el => el.textContent.trim());
    assert.deepEqual(legendLabels, ['高速', '中速', '极限', '制动'], '4-band speed/grip/braking legend matches encoded stroke states');
  } finally {
    await win.happyDOM.close();
  }
});

test('reverse-containing PB ghost trace interpolates monotonically without multi-second spatial delta jumps', async () => {
  const reversalPoints = [
    [0.0, 0.0, 0, 0, 0],
    [7.6, 95.0, 0, 0, 0],
    [8.0, 100.0, 0, 0, 0],
    [8.4, 105.0, 0, 0, 0],
    [10.2, 100.0, 0, 0, 0],
    [12.0, 95.001, 0, 0, 0],
    [16.0, 100.0, 0, 0, 0],
    [16.0008, 100.01, 0, 0, 0],
    [16.4, 105.0, 0, 0, 0],
    [16.5, 106.5, 0, 0, 0],
    [48.0, 500.0, 0, 0, 0],
  ];
  const win = await bootClient('road', 'http://localhost:8787/road');
  try {
    const qa = win.telemetryQA;
    const t100 = qa.sampleGhostTimeAtS(reversalPoints, 100.0);
    const t10001 = qa.sampleGhostTimeAtS(reversalPoints, 100.01);
    assert.ok(Math.abs(t10001 - t100) < 0.02, `expected smooth interpolation across 100.00->100.01m, got jump ${t100} -> ${t10001}`);
    let prevT = -Infinity;
    for (let s = 0; s <= 500; s += 0.5) {
      const t = qa.sampleGhostTimeAtS(reversalPoints, s);
      assert.ok(Number.isFinite(t) && t >= prevT - 1e-9, `non-monotonic ghost time at s=${s}: ${t} < ${prevT}`);
      if (prevT > -Infinity) assert.ok(t - prevT < 0.6, `discontinuous jump at s=${s}: dt=${t - prevT}`);
      prevT = t;
    }

    // Reproduce 120Hz stop-and-reverse Coast PB run followed by 60Hz full-throttle pursuit:
    // verify displayed #splitDelta never jumps by multi-seconds across consecutive 60Hz frames!
    qa.event = 'timeTrial';
    qa.chooseTrack('coast-reborn');
    qa.start(false);
    qa.state = 'running';
    const refTrace = [];
    let sampleAcc = 0;
    for (let tick = 0; tick < 120 * 24; tick++) {
      const tSec = tick / 120;
      if (tSec < 4.0) { qa.input.gas = true; qa.input.brake = false; }
      else if (tSec < 8.5) { qa.input.gas = false; qa.input.brake = true; }
      else if (tSec < 10.6) { qa.input.gas = false; qa.input.brake = false; }
      else { qa.input.gas = true; qa.input.brake = false; }
      qa.physics(1 / 120);
      sampleAcc += 1 / 120;
      if (sampleAcc >= 0.1) {
        sampleAcc = 0;
        refTrace.push([Number(tSec.toFixed(3)), Number(qa.player.s.toFixed(3)), 0, 0, 0]);
      }
    }
    refTrace.push([124.8, Number(qa.raceDistance().toFixed(3)), 0, 0, 0]);
    qa.start(false);
    qa.state = 'running';
    qa.ghostRun = {version: 1, track: 'coast-reborn', time: 124.8, splits: [45, 85, 124.8], laps: [124.8], date: 1733700000000, points: refTrace};
    let prevGhostT = null, maxFrameGhostStep = 0;
    for (let frame = 0; frame < 60 * 14; frame++) {
      qa.input.gas = true;
      qa.input.brake = false;
      qa.physics(1 / 120);
      qa.physics(1 / 120);
      qa.updateHUD(1 / 60);
      if (qa.player.s > 8) {
        const gt = qa.sampleGhostTimeAtS(refTrace, qa.player.s);
        if (prevGhostT !== null) {
          const step = Math.abs(gt - prevGhostT);
          if (step > maxFrameGhostStep) maxFrameGhostStep = step;
          assert.ok(step < 0.25, `60Hz frame ghostTime jumped by ${step.toFixed(3)}s at s=${qa.player.s.toFixed(2)}m`);
        }
        prevGhostT = gt;
      }
    }
    assert.ok(maxFrameGhostStep < 0.25, `expected bounded 60Hz ghost step < 0.25s, got ${maxFrameGhostStep}`);

    // Reproduce start-line reversal across s < 0 + 185s stationary stall (total 305.825s):
    // leading segment from origin (0, 0) must also obey the Lipschitz slope envelope!
    const startReverseTrace = [
      [0.1, 0.03, 0, 0, 0],
      [2.0, 16.30, 0, 0, 0],
      [5.5, -6.40, 0, 0, 0],
      [185.0, -6.40, 0, 0, 0],
      [188.283, 16.331, 0, 0, 0],
    ];
    for (let i = 1; i <= 118; i++) {
      const t = 188.283 + i * ((305.825 - 188.283) / 118);
      const s = 16.331 + i * ((1876.3 - 16.331) / 118);
      startReverseTrace.push([Number(t.toFixed(3)), Number(s.toFixed(3)), 0, 0, 0]);
    }
    qa.start(false);
    qa.state = 'running';
    qa.ghostRun = {version: 1, track: 'coast-reborn', time: 305.825, splits: [225, 265, 305.825], laps: [305.825], date: 1733700000000, points: startReverseTrace};
    let prevStartGhostT = null;
    for (let frame = 0; frame < 60 * 10; frame++) {
      qa.input.gas = true;
      qa.input.brake = false;
      qa.physics(1 / 120);
      qa.physics(1 / 120);
      qa.updateHUD(1 / 60);
      if (qa.player.s > 8) {
        const gt = qa.sampleGhostTimeAtS(startReverseTrace, qa.player.s);
        if (prevStartGhostT !== null) {
          const step = Math.abs(gt - prevStartGhostT);
          assert.ok(step < 0.25, `start-reversal leading segment jumped by ${step.toFixed(3)}s at s=${qa.player.s.toFixed(2)}m`);
        }
        prevStartGhostT = gt;
      }
    }

    // Reproduce chasing player driving past 12m, reversing below 8m and below 0m, stalling 18s,
    // and driving forward across 0m and 8m again: formatted #splitDelta must update continuously every frame!
    const parseDisplayedDelta = txt => {
      const m = /^([+−-])(\d+\.\d+)\s*s$/.exec((txt || '').trim());
      if (!m) return NaN;
      return (m[1] === '+' ? 1 : -1) * Number(m[2]);
    };
    const splitEl = win.document.getElementById('splitDelta');
    qa.start(false);
    qa.state = 'running';
    qa.ghostRun = {version: 1, track: 'coast-reborn', time: 305.825, splits: [225, 265, 305.825], laps: [305.825], date: 1733700000000, points: startReverseTrace};
    let prevDisplayed = null;
    for (let frame = 0; frame < 60 * 27; frame++) {
      const tSec = frame / 60;
      if (tSec < 2.2) { qa.input.gas = true; qa.input.brake = false; }
      else if (tSec < 6.5) { qa.input.gas = false; qa.input.brake = true; }
      else if (tSec < 21.5) { qa.input.gas = false; qa.input.brake = false; }
      else { qa.input.gas = true; qa.input.brake = false; }
      qa.physics(1 / 120);
      qa.physics(1 / 120);
      qa.updateHUD(1 / 60);
      const curDisp = parseDisplayedDelta(splitEl.textContent);
      assert.ok(Number.isFinite(curDisp), `expected live #splitDelta at frame ${frame} (s=${qa.player.s.toFixed(2)}m), got '${splitEl.textContent}'`);
      if (prevDisplayed !== null) {
        const diff = Math.abs(curDisp - prevDisplayed);
        assert.ok(diff <= 0.30, `chaser reversal/re-entry jumped #splitDelta by ${diff.toFixed(2)}s at frame ${frame} (s=${qa.player.s.toFixed(2)}m)`);
      }
      prevDisplayed = curDisp;
    }
  } finally {
    await win.happyDOM.close();
  }
});

test('straight reversing stays in GRIP, telemetry shows STR label, active standard gamepad slot obeys 0.13 deadzone, and APEX MIN filters out slow straight samples', async () => {
  const win = await bootClient('road', 'http://localhost:8787/road');
  try {
    const qa = win.telemetryQA;
    const doc = win.document;
    assert.equal(doc.querySelector('#roadTelemetry .steer-label')?.textContent, 'STR', 'steering gauge displays visible STR label');

    qa.event = 'timeTrial';
    qa.chooseTrack('coast-reborn');
    qa.start(false);
    qa.state = 'running';
    qa.settings.autoGas = false;

    qa.input.gas = false;
    qa.input.brake = true;
    Object.assign(qa.player, {vS: -1.83, vL: 0, speed: 1.83, yaw: 0, velocityYaw: Math.PI, turnRate: 0, spin: 0});
    for (let i = 0; i < 20; i++) qa.updateHUD(0.05);
    const grip = doc.getElementById('gripBadge');
    assert.equal(grip.textContent, 'GRIP', `straight reversing must not report SLIP (got ${grip.textContent}, usage=${grip.dataset.usage})`);

    qa.input.brake = false;
    Object.assign(qa.player, {vS: 10, vL: 0, speed: 10, yaw: 0, velocityYaw: 0});
    const fakePad = {
      index: 1,
      id: 'Xbox Wireless Controller',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({length: 8}, (_, idx) => (idx === 7 ? {value: 0.10, pressed: false} : {value: 0, pressed: false})),
    };
    win.navigator.getGamepads = () => [null, fakePad];
    qa.updateDrivingAssists(0.016);
    for (let i = 0; i < 16; i++) qa.updateHUD(0.05);
    assert.ok(parseFloat(doc.getElementById('thrBar').style.width) < 1.5, 'trigger 0.10 <= 0.13 deadzone stays at 0% throttle');

    fakePad.buttons[7] = {value: 0.64, pressed: true};
    qa.input.gas = false;
    qa.updateDrivingAssists(0.016);
    for (let i = 0; i < 16; i++) qa.updateHUD(0.05);
    const thrPct = parseFloat(doc.getElementById('thrBar').style.width);
    assert.ok(thrPct > 58 && thrPct < 70, `active slot-1 pad analog trigger 0.64 should render ~64% throttle, got ${thrPct}%`);
    win.navigator.getGamepads = () => [];

    qa.traceSamples.length = 0;
    qa.traceSamples.push(
      {lap: 1, sMod: 20, speedKmh: 28, grip: 0.35, braking: false},
      {lap: 1, sMod: 135, speedKmh: 54, grip: 0.22, braking: false},
      {lap: 1, sMod: 260, speedKmh: 112, grip: 0.40, braking: false},
      {lap: 1, sMod: 455, speedKmh: 68, grip: 0.91, braking: false},
      {lap: 1, sMod: 950, speedKmh: 76, grip: 0.85, braking: true},
    );
    qa.splits = [22.0, 44.0, 66.0];
    qa.player.s = qa.raceDistance();
    qa.elapsed = 69;
    qa.finish();
    assert.equal(doc.getElementById('traceMinApex').textContent, '68 km/h', 'APEX MIN ignores slow straight sample (54 km/h @ 135m) and selects real corner apex (68 km/h @ 455m)');
    assert.match(doc.getElementById('traceInspectReadout').textContent, /弯心 s 455 m \(68 km\/h\)/);
  } finally {
    await win.happyDOM.close();
  }
});

