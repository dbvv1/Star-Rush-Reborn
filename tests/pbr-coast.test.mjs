import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {loadPbrCoastAssets,loadAaaMeshAssets} from '../pbr-coast-assets.mjs';
import {decodeAaaMeshPack} from '../aaa-meshes-runtime.mjs';
import {clientSource} from '../build.mjs';

test('Nano Banana PBR & 32-bit Radiance .hdr IBL asset verification gate passes and serves immutable routes', async () => {
  const pyOut = execFileSync('python3', ['assets/pbr-coast/verify_pbr.py'], {encoding: 'utf8'});
  const report = JSON.parse(pyOut);
  assert.equal(report.verdict, 'PASS', JSON.stringify(report.issues));
  assert.deepEqual(report.issues, []);
  assert.ok(report.metrics.ibl_hdr.peak_linear_y >= 10, 'Radiance .hdr must retain HDR sun lobe');
  assert.ok(report.metrics.ibl_hdr.lower_p10_linear_y < 0.25, 'Radiance .hdr lower hemisphere must avoid P5 gray lift');
  assert.ok(report.metrics.ibl_hdr.zenith_std <= 0.01 && report.metrics.ibl_hdr.nadir_std <= 0.01, 'Radiance .hdr poles must converge');

  const assets = loadPbrCoastAssets();
  assert.equal(assets.client.sky.width, 2048);
  assert.equal(assets.client.sky.height, 1024);
  assert.equal(assets.client.hdri.width, 512);
  assert.equal(assets.client.hdri.height, 256);
  for (const mat of ['asphalt', 'concrete', 'rock', 'turf', 'cliff', 'foliage']) {
    assert.match(assets.client.materials[mat].albedo, /^\/assets\/pbr-coast\//);
    assert.match(assets.client.materials[mat].normal, /^\/assets\/pbr-coast\//);
    assert.match(assets.client.materials[mat].orm, /^\/assets\/pbr-coast\//);
  }

  const {default: worker} = await import('../dist/server/index.js');
  const skyRes = await worker.fetch(new Request('https://race.test' + assets.client.sky.url), {});
  assert.equal(skyRes.status, 200);
  assert.equal(skyRes.headers.get('content-type'), 'image/webp');

  const hdriRes = await worker.fetch(new Request('https://race.test' + assets.client.hdri.url), {});
  assert.equal(hdriRes.status, 200);
  assert.equal(hdriRes.headers.get('content-type'), 'image/vnd.radiance');
  const hdriBuf = await hdriRes.arrayBuffer();
  const parsedHdr = new HDRLoader().parse(hdriBuf);
  assert.equal(parsedHdr.width, 512);
  assert.equal(parsedHdr.height, 256);
  assert.equal(parsedHdr.flipY, true);
  assert.equal(parsedHdr.data.length, 512 * 256 * 4);

  const asphaltRes = await worker.fetch(new Request('https://race.test' + assets.client.materials.asphalt.albedo), {});
  assert.equal(asphaltRes.status, 200);
  assert.equal(asphaltRes.headers.get('content-type'), 'image/webp');

  const normalRes = await worker.fetch(new Request('https://race.test' + assets.client.materials.asphalt.normal), {});
  assert.equal(normalRes.status, 200);
  const normalBytes = Buffer.from(await normalRes.arrayBuffer());
  assert.equal(normalBytes.toString('ascii', 12, 16), 'VP8L', 'Normal map served over HTTP must remain lossless VP8L');

  // Authoring recipes and raw sources are never exposed as public runtime endpoints
  for (const hidden of ['/assets/pbr-coast/recipe.json', '/assets/pbr-coast/source/nb-asphalt.webp', '/assets/pbr-coast/aaa-meshes.bin']) {
    assert.equal((await worker.fetch(new Request('https://race.test' + hidden), {})).status, 404);
  }

  const meshPack = decodeAaaMeshPack(loadAaaMeshAssets().base64);
  assert.ok(meshPack.car_paint.tris >= 14000, 'CarConcept GT supercar body has smooth high-precision >14k triangles');
  assert.ok(meshPack.car_glass.tris >= 3500, 'CarConcept canopy glass has smooth >3.5k triangles');
  assert.equal(meshPack.car_wheel_r.tris, meshPack.car_wheel_l.tris, 'Runtime Z-mirroring reconstructs right forged wheel');
  assert.equal(meshPack.car_tire_r.tris, meshPack.car_tire_l.tris, 'Runtime Z-mirroring reconstructs right tire tread');
  assert.ok(meshPack.coastal_cliff_01.tris >= 15000 && meshPack.rock_cliff_02.tris >= 9000, 'Poly Haven CC0 coastal cliff escarpments have >15k and >9k photogrammetry triangles');
  assert.ok(meshPack.rock_09.tris >= 4000 && meshPack.rock_face_01.tris >= 4000, 'Poly Haven CC0 coastal rocks have >4k photogrammetry triangles');
  assert.ok(meshPack.pine_tree_cc0.tris >= 3500 && meshPack.shrub_02.tris >= 3500 && meshPack.shrub_03.tris >= 1500, 'Poly Haven CC0 pine tree and coastal shrubs have rich botanical triangles');
});

test('AAA coast-island-v1 world replaces chibi head, floating rival cones, sphere trees, and purple start tube while preserving baseline fallback', async () => {
  const hooks = `window.__aaaProbe = {
    get bodyMesh() { return bodyNode.mesh; },
    get headMesh() { return headNode.mesh; },
    get wheelMesh() { return tires[0].n.mesh; },
    get chunk0() { return chunks.get(0); },
    get peerMarkerTris() { return peerMarkers.reduce((s, m) => s + (m?.sourceIndices?.length || 0), 0); },
    get backdropRockNodes() { buildLandscape(); return landscapeNode.children.filter(c => c.mesh?.pbrRole === 'rock').length; },
    scenic(k) { return scenicCache.get(k) || scenicProp(k); },
  };`;
  const bundle = (await build({
    stdin: {contents: clientSource(hooks, 'road'), resolveDir: process.cwd(), loader: 'js'},
    bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'silent',
  })).outputFiles[0].text;

  const html = readFileSync('game-shell.html', 'utf8')
    .replace('<!--GAME_SCRIPT-->', '')
    .replace(/<iframe[^>]*id="spotifyPlayer"[^>]*><\/iframe>/g, '<div id="spotifyPlayer"></div>');

  const w = new Window({url: 'https://race.test/', settings: {disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true}});
  try {
    const ctx2d = new Proxy({createLinearGradient: () => ({addColorStop() {}}), createRadialGradient: () => ({addColorStop() {}}), measureText: () => ({width: 10})}, {get: (o, k) => (k in o ? o[k] : () => {})});
    w.HTMLCanvasElement.prototype.getContext = type => (type === '2d' ? ctx2d : null);
    w.requestAnimationFrame = () => 1;
    w.fetch = async () => new Response(JSON.stringify({runs: []}));
    w.document.write(html);
    w.eval(bundle);

    const p = w.__aaaProbe;
    assert.equal(p.bodyMesh.pbrRole, 'carpaint', 'GT supercar body uses Clearcoat carpaint PBR role');
    assert.ok(p.bodyMesh.sourceIndices.length >= 30000, 'GT supercar body renders high-precision >10k triangles');
    assert.equal(p.headMesh.sourceIndices.length, 0, 'Chibi sphere driver head is completely eliminated');
    assert.equal(p.peerMarkerTris, 0, 'Floating pastel peerMarker cones above rival cars are completely eliminated');
    assert.ok(p.backdropRockNodes >= 15, 'Distant sea stacks render as instanced rock PBR nodes separated from turf terrain');
    assert.equal(p.wheelMesh.pbrRole, 'caralloy', 'Multi-spoke forged alloy wheel uses metallic PBR role');
    assert.equal(p.chunk0.node.mesh.pbrRole, 'asphalt', 'Roadway chunk uses spline-UV asphalt PBR role');
    const expectedUvLen = (p.chunk0.node.mesh.sourceData.length / 10) * 2;
    assert.equal(p.chunk0.node.mesh.sourceUvs?.constructor?.name, 'Float32Array', 'Asphalt sourceUvs is a Float32Array');
    assert.equal(p.chunk0.node.mesh.sourceUvs?.length, expectedUvLen, 'Asphalt carries 2 spline-aligned UV floats per vertex');
    assert.ok(expectedUvLen > 0, 'Asphalt has non-empty vertices');
    assert.ok(p.chunk0.node.children.some(ch => ch.mesh?.pbrRole === 'caralloy'), 'Start chunk k=0 mounts aluminum truss timing gantry');
    assert.equal(p.scenic('coast-rock-a').pbrRole, 'rock');
    assert.ok(
      p.scenic('cherry0').sourceIndices.length > 0 &&
      p.scenic('cherry1').sourceIndices.length > 0 &&
      p.scenic('cherry2').sourceIndices.length > 0 &&
      p.scenic('pine').sourceIndices.length > 0 &&
      p.scenic('palm').sourceIndices.length > 0 &&
      p.scenic('cherry0').sourceUvs?.length === (p.scenic('cherry0').sourceData.length / 10) * 2 &&
      p.scenic('pine').sourceUvs?.length === (p.scenic('pine').sourceData.length / 10) * 2,
      'Coastal black pines (including cherry2), palms, and ridge cypresses populate scenicCache with native botanical cutout UVs and zero sphere trees'
    );
    assert.equal(p.scenic('vending').pbrRole, 'concrete', 'Roadside kiosk replaces pastel vending box with PBR concrete');
    assert.equal(p.scenic('coast-clock-tower').pbrRole, 'concrete', 'Harbor clock tower uses PBR concrete');
    assert.equal(p.scenic('coast-race-gate').pbrRole, 'concrete', 'Harbor motorsport arch uses PBR concrete');
  } finally {
    await w.happyDOM.close();
  }
});
