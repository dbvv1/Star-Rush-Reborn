import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {clientSource} from '../build.mjs';

const QA_HOOKS = `
window.__wave7QA = {
 get state(){ return state; },
 set state(v){ state = v; },
 get eventType(){ return eventType; },
 set eventType(v){ eventType = v; },
 get raceMode(){ return raceMode; },
 set raceMode(v){ raceMode = v; },
 get activeTrackId(){ return activeTrackId; },
 set activeTrackId(v){ activeTrackId = v; },
 get cameraFov(){ return cameraFov; },
 set cameraFov(v){ cameraFov = v; },
 get steering(){ return steering; },
 set steering(v){ steering = v; },
 get gameTime(){ return gameTime; },
 get settings(){ return settings; },
 get player(){ return player; },
 get input(){ return input; },
 get raceBots(){ return raceBots; },
 get bodyNode(){ return bodyNode; },
 get headNode(){ return headNode; },
 get tires(){ return tires; },
 get drawList(){ return drawList; },
 get chassisSusp(){ return chassisSusp; },
 get captureRuntime(){ return captureRuntime; },
 get coastIslandCandidate(){ return coastIslandCandidate; },
 get roadDriving(){ return roadDriving; },
 start,
 reset,
 physics,
 frame,
 sceneFrame,
 prepareRaceFeatures,
 updateRaceFeatures,
 renderRaceFeatures,
 road,
 atRoad,
 trs,
 mm,
 rx,
 ry,
 rz,
 translation,
 transform,
};
`;

const bundleCache = new Map();
async function getBundle(model = 'road') {
 if (!bundleCache.has(model)) {
  const result = await build({
   stdin: {contents: clientSource(QA_HOOKS, model), resolveDir: process.cwd(), loader: 'js'},
   bundle: true,
   write: false,
   format: 'iife',
   target: 'es2022',
   logLevel: 'silent',
   plugins: [{
    name: 'gpu-boundary-double',
    setup(b) {
     b.onLoad({filter: /render-three(-island)?\.js$/}, () => ({
      contents: `export function createThreeBackend(canvas,options){
       window.__backendOptions=options;
       const gl=canvas.getContext('webgl2');
       return {
        renderer:{getContext:()=>gl},
        assetsReady:Promise.resolve({status:'disabled'}),
        skyReady:false,
        render(list,view,width,height,fov){
         canvas.width=width;canvas.height=height;
         window.__lastRenderedFov=fov;
         window.__lastDrawCount=list.length;
         window.__lastUnlitCount=list.filter(d=>d.mesh?.unlit).length;
         return {drawCalls:1,triangles:1,effectiveQuality:'high'};
        }
       };
      }
      export const createIslandThreeBackend=createThreeBackend;`,
      loader: 'js',
     }));
    },
   }],
  });
  bundleCache.set(model, result.outputFiles[0].text);
 }
 return bundleCache.get(model);
}

async function createRuntime(search = '', model = 'road') {
 const w = new Window({
  url: 'https://race.test/' + search,
  settings: {disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true},
 });
 const errors = [];
 w.console.error = (...args) => errors.push(args.map(String).join(' '));
 w.console.warn = () => {};
 w.requestAnimationFrame = () => 1;
 const ctx = new Proxy({
  createLinearGradient: () => ({addColorStop() {}}),
  measureText: () => ({width: 10}),
 }, {get: (t, k) => (k in t ? t[k] : () => {})});
 const gl = {
  isContextLost: () => false,
  finish() {},
  getExtension: () => null,
  RENDERER: 1,
  VERSION: 2,
  getParameter: key => (key === 1 ? 'SwiftShader test double' : 'WebGL 2.0 test double'),
 };
 w.HTMLCanvasElement.prototype.getContext = type => (type === 'webgl2' ? gl : type === '2d' ? ctx : null);
 w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
 Object.defineProperties(w.HTMLElement.prototype, {
  clientWidth: {get() { return 1280; }},
  clientHeight: {get() { return 720; }},
 });
 const html = readFileSync('game-shell.html', 'utf8')
  .replace('<!--GAME_SCRIPT-->', '')
  .replace(/<iframe[^>]*id="spotifyPlayer"[^>]*><\/iframe>/g, '<div id="spotifyPlayer"></div>');
 w.document.write(html);
 w.eval(await getBundle(model));
 assert.deepEqual(errors, [], 'Runtime boot must have zero console errors');
 return {w, qa: w.__wave7QA, errors};
}

function stepSimulation(qa, seconds, dt = 1 / 60, startNow = 1000) {
 const steps = Math.round(seconds / dt);
 let now = startNow;
 for (let i = 0; i < steps; i++) {
  now += dt * 1000;
  qa.frame(now, dt, true);
 }
 return now;
}

test('1. Symplectic Euler 2nd-order suspension: brake dive pitch, corner roll, kerb rumble bounds & NaN-free convergence', async () => {
 const {w, qa} = await createRuntime('', 'road');
 try {
  qa.activeTrackId = 'academy-reborn';
  qa.raceMode = 'circuit';
  qa.eventType = 'practice';
  qa.start(false);
  qa.state = 'running';

  // Launch squat under forward acceleration (ax > 0 -> pitch > 0, nose higher than tail)
  qa.input.gas = true;
  qa.input.brake = false;
  let now = stepSimulation(qa, 1.2, 1 / 60, 1000);
  const squatPitch = qa.chassisSusp.pitch;
  assert(squatPitch > 0.008 && squatPitch <= 0.068, `Expected positive launch squat pitch, got ${squatPitch}`);
  const noseUpY = qa.transform(qa.bodyNode.local, [1.5, 0, 0])[1];
  const tailDownY = qa.transform(qa.bodyNode.local, [-1.5, 0, 0])[1];
  assert(noseUpY > tailDownY, 'Accelerating squat should lift nose above tail');

  // Build speed on straight, then apply heavy braking (ax < 0 -> pitch < 0, nose dives below tail)
  now = stepSimulation(qa, 2.0, 1 / 60, now);
  qa.input.gas = false;
  qa.input.brake = true;
  now = stepSimulation(qa, 0.45, 1 / 60, now);
  const divePitch = qa.chassisSusp.pitch;
  assert(divePitch < -0.02 && divePitch >= -0.068, `Expected negative brake dive pitch, got ${divePitch}`);
  const noseDiveY = qa.transform(qa.bodyNode.local, [1.5, 0, 0])[1];
  const tailLiftY = qa.transform(qa.bodyNode.local, [-1.5, 0, 0])[1];
  assert(noseDiveY < tailLiftY, 'Braking dive must dip nose below tail');

  // Cornering roll signs & driver head counter-roll / apex gaze
  qa.prepareRaceFeatures();
  Object.assign(qa.player, {s: 20, l: 0, yaw: 0, velocityYaw: 0, vS: 22, vL: 0, speed: 22, spin: 0, turnRate: 0, roadSteer: 0, prevPose: null});
  qa.input.brake = false;
  qa.input.gas = true;
  qa.input.right = true;
  qa.input.left = false;
  now = stepSimulation(qa, 0.55, 1 / 60, now);
  const rightTurnRoll = qa.chassisSusp.roll;
  assert(rightTurnRoll < -0.015 && rightTurnRoll >= -0.115, `Right turn must roll outward left (< 0), got ${rightTurnRoll}`);
  // Check body left side vs right side height & head apex lean
  const bodyRightY = qa.transform(qa.bodyNode.local, [0, 0.5, 0.7])[1];
  const bodyLeftY = qa.transform(qa.bodyNode.local, [0, 0.5, -0.7])[1];
  assert(bodyLeftY < bodyRightY, 'Right turn outward roll should compress outer-left suspension');
  const headTopRightTurn = qa.transform(qa.headNode.local, [0, 0.35, 0]);
  const headNoseRightTurn = qa.transform(qa.headNode.local, [0.35, 0, 0]);
  assert(headNoseRightTurn[2] - qa.headNode.local[14] > 0.01, 'Driver head must gaze right (+Z) toward right-turn apex');
  assert(headTopRightTurn[2] - qa.headNode.local[14] > 0.005, 'Driver head must counter-lean right (+Z) into right-turn apex');

  // Now steer LEFT: outward roll must flip positive (> 0) and head gaze must flip left (-Z)
  Object.assign(qa.player, {s: 20, l: 0, yaw: 0, velocityYaw: 0, vS: 22, vL: 0, speed: 22, spin: 0, turnRate: 0, roadSteer: 0, prevPose: null});
  qa.prepareRaceFeatures();
  qa.input.right = false;
  qa.input.left = true;
  qa.input.gas = true;
  now = stepSimulation(qa, 0.55, 1 / 60, now);
  const leftTurnRoll = qa.chassisSusp.roll;
  assert(leftTurnRoll > 0.015 && leftTurnRoll <= 0.115, `Left turn must roll outward right (> 0), got ${leftTurnRoll}`);
  const headNoseLeftTurn = qa.transform(qa.headNode.local, [0.35, 0, 0]);
  assert(headNoseLeftTurn[2] - qa.headNode.local[14] < -0.01, 'Driver head must gaze left (-Z) toward left-turn apex');

  // Outer raised kerb high-frequency rumble: |player.l| > 6.52 && jump < .08 && speed > 3
  qa.input.left = false;
  qa.input.right = false;
  qa.input.gas = false;
  qa.input.brake = false;
  qa.prepareRaceFeatures();
  const heaveSamples = [], rollSamples = [];
  for (let i = 0; i < 36; i++) {
   Object.assign(qa.player, {s: 40 + i * 0.3, l: 6.72, jump: 0, vS: 18, vL: 0, speed: 18, yaw: 0, spin: 0, turnRate: 0});
   const r = qa.road(qa.player.s);
   qa.renderRaceFeatures(r.p, 1 / 120);
   heaveSamples.push(qa.chassisSusp.heave);
   rollSamples.push(qa.chassisSusp.roll);
   assert(Math.abs(qa.chassisSusp.pitch) <= 0.068 + 1e-9);
   assert(Math.abs(qa.chassisSusp.roll) <= 0.115 + 1e-9);
   assert(Math.abs(qa.chassisSusp.heave) <= 0.032 + 1e-9);
  }
  const heaveSpan = Math.max(...heaveSamples) - Math.min(...heaveSamples);
  const rollSpan = Math.max(...rollSamples) - Math.min(...rollSamples);
  assert(heaveSpan > 0.003, `Expected measurable kerb heave rumble, span=${heaveSpan}`);
  assert(rollSpan > 0.003, `Expected measurable kerb roll rumble, span=${rollSpan}`);

  // Variable / extreme dt safety & convergence to zero without NaN
  Object.assign(qa.player, {l: 0, jump: 0, vS: 12, vL: 0, speed: 12, yaw: 0, spin: 0, turnRate: 0});
  for (const dt of [0, 1 / 240, 1 / 90, 0.05, 0.35, 1.5]) {
   qa.renderRaceFeatures(qa.road(qa.player.s).p, dt);
   for (const key of ['pitch', 'pitchVel', 'roll', 'rollVel', 'heave', 'heaveVel']) {
    assert(Number.isFinite(qa.chassisSusp[key]), `Suspension ${key} must stay finite for dt=${dt}`);
   }
   assert(Array.from(qa.bodyNode.local).every(Number.isFinite), 'bodyNode.local must have zero NaNs');
   assert(Array.from(qa.headNode.local).every(Number.isFinite), 'headNode.local must have zero NaNs');
  }
  for (let i = 0; i < 90; i++) qa.renderRaceFeatures(qa.road(qa.player.s).p, 1 / 60);
  assert(Math.abs(qa.chassisSusp.pitch) < 1e-4, `Pitch should converge to 0, got ${qa.chassisSusp.pitch}`);
  assert(Math.abs(qa.chassisSusp.roll) < 1e-4, `Roll should converge to 0, got ${qa.chassisSusp.roll}`);
  assert(Math.abs(qa.chassisSusp.heave) < 2e-3, `Heave should settle cleanly, got ${qa.chassisSusp.heave}`);

  // prepareRaceFeatures clean reset
  qa.chassisSusp.pitch = 0.05;
  qa.chassisSusp.roll = -0.08;
  qa.chassisSusp.heave = 0.02;
  qa.prepareRaceFeatures();
  assert.equal(qa.chassisSusp.pitch, 0);
  assert.equal(qa.chassisSusp.roll, 0);
  assert.equal(qa.chassisSusp.heave, 0);
 } finally {
  await w.happyDOM.close();
 }
});

test('2. Road dynamic chase FOV smoothly expands with cruise speed (+4.2° max) and contracts under heavy braking (-1.4° min)', async () => {
 const {w, qa} = await createRuntime('', 'road');
 try {
  qa.settings.fov = 64;
  qa.activeTrackId = 'academy-reborn';
  qa.raceMode = 'circuit';
  qa.eventType = 'practice';
  qa.start(false);
  assert.equal(qa.cameraFov, 64, 'prepareRaceFeatures resets cameraFov to settings.fov');
  qa.state = 'running';

  // Accelerate smoothly up to cruise speed
  const origin = qa.road(0).p;
  let prevFov = qa.cameraFov;
  for (let i = 0; i < 90; i++) {
   Object.assign(qa.player, {vS: 32.5, vL: 0, speed: 32.5});
   qa.chassisSusp.ax = 0;
   qa.input.gas = true;
   qa.input.brake = false;
   qa.renderRaceFeatures(origin, 1 / 60);
   assert(qa.cameraFov >= prevFov - 1e-9, 'FOV should expand smoothly monotonically toward cruise');
   assert(qa.cameraFov <= qa.settings.fov + 4.2 + 1e-9, `FOV exceeded +4.2° cap: ${qa.cameraFov}`);
   prevFov = qa.cameraFov;
  }
  assert(qa.cameraFov > qa.settings.fov + 3.9 && qa.cameraFov <= qa.settings.fov + 4.2, `Expected cruise FOV near +4.2°, got ${qa.cameraFov - qa.settings.fov}`);

  // Heavy braking immediately contracts FOV and dips down to -1.4° at low-speed heavy decel
  const cruiseFov = qa.cameraFov;
  qa.input.gas = false;
  qa.input.brake = true;
  qa.chassisSusp.ax = -7.5;
  qa.renderRaceFeatures(origin, 1 / 30);
  assert(qa.cameraFov < cruiseFov, 'Heavy braking must immediately pull FOV inward from cruise');

  for (let i = 0; i < 90; i++) {
   Object.assign(qa.player, {vS: 2.2, vL: 0, speed: 2.2});
   qa.chassisSusp.ax = -7.5;
   qa.renderRaceFeatures(origin, 1 / 60);
   assert(qa.cameraFov >= qa.settings.fov - 1.4 - 1e-9, `FOV dipped below -1.4° cap: ${qa.cameraFov}`);
  }
  assert(qa.cameraFov < qa.settings.fov - 0.9 && qa.cameraFov >= qa.settings.fov - 1.4, `Expected heavy-brake FOV contraction below settings.fov, got ${qa.cameraFov - qa.settings.fov}`);

  // Non-running / menu state restores settings.fov
  qa.state = 'paused';
  qa.renderRaceFeatures(origin, 1 / 60);
  assert.equal(qa.cameraFov, qa.settings.fov, 'Paused/menu state must restore settings.fov');
 } finally {
  await w.happyDOM.close();
 }
});

test('3 & 4. 3 AI opponents full 3D articulation (front-wheel steer, body roll/pitch, head gaze) & unlit tail/brake lamp switching', async () => {
 const {w, qa} = await createRuntime('', 'road');
 try {
  qa.activeTrackId = 'coast-reborn';
  qa.raceMode = 'circuit';
  qa.eventType = 'race';
  qa.start(false);
  qa.state = 'running';
  assert.equal(qa.raceBots.length, 3, 'Circuit race spawns 3 AI rivals');

  // Step real simulation so AI rivals accelerate, steer and enter corners
  let now = stepSimulation(qa, 1.0, 1 / 60, 1000);

  // Verify lazy unlit tail lamps attached to player bodyNode and all 3 AI rival chassis nodes
  const extractLamps = chassis => chassis.children.filter(c => c.role === 'tail-lamp');
  const playerLamps = extractLamps(qa.bodyNode);
  assert.equal(playerLamps.length, 2, 'Player bodyNode must mount exactly 2 tail-lamp child nodes');
  for (const lamp of playerLamps) {
   assert.equal(lamp.mesh.unlit, true, 'Brake lamp mesh must be unlit');
   assert.equal(lamp.shadow, false, 'Brake lamp node must not cast shadow');
   assert(Math.abs(lamp.local[12] - (-1.585)) < 1e-5, 'Lamp X position must sit at rear [-1.585]');
   assert(Math.abs(lamp.local[13] - 0.62) < 1e-5, 'Lamp Y position must sit at [.62]');
   assert(Math.abs(Math.abs(lamp.local[14]) - 0.553) < 1e-5, 'Lamp Z position must sit at [±.553]');
  }

  for (const bot of qa.raceBots) {
   const botLamps = extractLamps(bot.node.children[0]);
   assert.equal(botLamps.length, 2, `${bot.name} must mount exactly 2 tail-lamp child nodes`);
   assert.equal(botLamps[0].mesh.unlit, true);
   assert.equal(botLamps[0].shadow, false);
  }

  // Player brake lamp scale switching: idle [.35, .45, .65] <-> braking [1, 1, 1]
  qa.input.brake = false;
  qa.renderRaceFeatures(qa.road(qa.player.s).p, 1 / 60);
  for (const lamp of playerLamps) {
   assert(Math.abs(lamp.local[0] - 0.35) < 1e-5 && Math.abs(lamp.local[5] - 0.45) < 1e-5 && Math.abs(lamp.local[10] - 0.65) < 1e-5, 'Player idle tail lamp scale must be [.35, .45, .65]');
  }
  qa.input.brake = true;
  qa.renderRaceFeatures(qa.road(qa.player.s).p, 1 / 60);
  for (const lamp of playerLamps) {
   assert(Math.abs(lamp.local[0] - 1) < 1e-5 && Math.abs(lamp.local[5] - 1) < 1e-5 && Math.abs(lamp.local[10] - 1) < 1e-5, 'Player active brake lamp scale must be [1, 1, 1]');
  }

  // AI opponent front-wheel steering matrix, cornering body roll, brake dive, head gaze & AI brake lamp switching
  const bot = qa.raceBots[0];
  Object.assign(bot, {s: 120, l: -1.2, speed: 24, vS: 24, vL: 0, roadSteer: 0.24, turnRate: 0.42, spin: 0.42, braking: true, visualRoll: 0, visualPitch: 0, visualSteer: 0});
  for (let k = 0; k < 20; k++) qa.renderRaceFeatures(qa.road(qa.player.s).p, 1 / 60);

  for (let i = 0; i < qa.tires.length; i++) {
   const w = qa.tires[i];
   const wheelM = bot.node.children[2 + i].local;
   const expected = w.front
    ? qa.mm(qa.translation(w.x, 0.41, w.z), qa.mm(qa.ry(-(bot.roadSteer || 0)), qa.rz(-bot.s / 0.4)))
    : qa.mm(qa.translation(w.x, 0.41, w.z), qa.rz(-bot.s / 0.4));
   for (let m = 0; m < 16; m++) {
    assert(Math.abs(wheelM[m] - expected[m]) < 1e-5, `Tire ${i} (front=${w.front}) matrix entry ${m} mismatch`);
   }
   if (w.front) assert(Math.abs(wheelM[2]) > 0.05 || Math.abs(wheelM[8]) > 0.05, 'Front wheel matrix must have active Y-axis steering yaw');
   else assert(Math.abs(wheelM[2]) < 1e-6 && Math.abs(wheelM[8]) < 1e-6, 'Rear wheel matrix must not steer around Y');
  }

  assert(bot.visualRoll < -0.02, `AI turning right must roll outward (< 0), got ${bot.visualRoll}`);
  assert(bot.visualPitch < -0.02, `AI braking must pitch nose-down (< 0), got ${bot.visualPitch}`);
  const botHead = bot.node.children[1];
  const botHeadNose = qa.transform(botHead.local, [0.35, 0, 0]);
  assert(botHeadNose[2] - botHead.local[14] > 0.01, 'AI driver head must gaze into right-turn apex');

  const botLamps = extractLamps(bot.node.children[0]);
  for (const lamp of botLamps) {
   assert(Math.abs(lamp.local[0] - 1) < 1e-5 && Math.abs(lamp.local[5] - 1) < 1e-5 && Math.abs(lamp.local[10] - 1) < 1e-5, 'Braking AI lamp scale must be [1, 1, 1]');
  }
  bot.braking = false;
  qa.renderRaceFeatures(qa.road(qa.player.s).p, 1 / 60);
  for (const lamp of botLamps) {
   assert(Math.abs(lamp.local[0] - 0.35) < 1e-5 && Math.abs(lamp.local[5] - 0.45) < 1e-5 && Math.abs(lamp.local[10] - 0.65) < 1e-5, 'Non-braking AI lamp scale must return to [.35, .45, .65]');
  }

  // Restart idempotency: restarting race must NOT duplicate lamp child nodes
  qa.start(false);
  qa.state = 'running';
  qa.renderRaceFeatures(qa.road(qa.player.s).p, 1 / 60);
  assert.equal(extractLamps(qa.bodyNode).length, 2, 'Player lamp nodes must not duplicate across restarts');
  for (const b of qa.raceBots) assert.equal(extractLamps(b.node.children[0]).length, 2, 'AI lamp nodes must not duplicate across restarts');
  void now;
 } finally {
  await w.happyDOM.close();
 }
});

test('5. Deterministic capture mode (captureRuntime.active with coast-chase + coast-island-v1): zero extra nodes, zero suspension override & zero FOV drift', async () => {
 const {w, qa} = await createRuntime('?shot=coast-chase&scene=coast-island-v1&input=accelerate-brake&t=8&frames=2', 'road');
 try {
  const deadline = Date.now() + 15000;
  while (!w.__shot?.ready && !w.__shot?.error && Date.now() < deadline) {
   await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert(!w.__shot?.error, w.__shot?.error);
  assert.equal(w.__shot?.ready, true);
  assert.equal(qa.captureRuntime.active, true, 'captureRuntime.active must be true');
  assert.equal(qa.coastIslandCandidate, true, 'coast-island-v1 scene must be active');

  // 1) Zero extra child nodes on bodyNode & zero unlit meshes in drawList
  assert.equal(qa.bodyNode.children.length, 0, 'Capture mode must attach zero extra child nodes to bodyNode');
  assert.equal(w.__lastUnlitCount, 0, 'Capture mode must submit zero unlit lamp meshes');

  // 2) Zero dynamic FOV drift even during accelerate-brake at t=8s (active braking window 7..9s)
  assert.equal(qa.cameraFov, 62, 'cameraFov must stay locked to preset 62°');
  assert.equal(w.__lastRenderedFov, 62, 'Rendered Three.js FOV must equal preset 62°');
  assert.equal(w.__shot.camera.fov, 62);

  // 3) Zero suspension spring override on bodyNode.local
  assert.equal(qa.chassisSusp.pitch, 0);
  assert.equal(qa.chassisSusp.roll, 0);
  assert.equal(qa.chassisSusp.heave, 0);
  const baseRoll = -qa.steering * Math.min(0.09, qa.player.speed * 0.003);
  const bob = Math.sin(qa.gameTime * 18) * Math.min(0.012, qa.player.speed * 0.0005);
  const expectedBodyLocal = qa.trs([0, bob, 0], [1, 1, 1], [baseRoll, 0, 0]);
  for (let i = 0; i < 16; i++) {
   assert(Math.abs(qa.bodyNode.local[i] - expectedBodyLocal[i]) < 1e-6, `Capture bodyNode.local[${i}] must match exact baseline animateCar`);
  }
 } finally {
  await w.happyDOM.close();
 }
});
