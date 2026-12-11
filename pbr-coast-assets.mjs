import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

const REQUIRED_RUNTIME_KEYS = [
  'asphalt-albedo', 'asphalt-normal', 'asphalt-orm',
  'concrete-albedo', 'concrete-normal', 'concrete-orm',
  'rock-albedo', 'rock-normal', 'rock-orm',
  'turf-albedo', 'turf-normal', 'turf-orm',
  'cliff-albedo', 'cliff-normal', 'cliff-orm',
  'foliage-albedo', 'foliage-normal', 'foliage-orm',
  'water-normal', 'golden-coast-sky', 'golden-coast-env',
];

function verifyAssetContainer(bytes, mime, file) {
  if (mime === 'image/webp') {
    if (
      bytes.length < 24 ||
      bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WEBP' ||
      bytes.readUInt32LE(4) + 8 !== bytes.length
    ) {
      throw new Error('Invalid PBR WebP container: ' + file);
    }
    const chunk = bytes.toString('ascii', 12, 16);
    if (!['VP8 ', 'VP8L', 'VP8X'].includes(chunk)) {
      throw new Error('Unsupported PBR WebP chunk (' + chunk + '): ' + file);
    }
    if ((file.endsWith('-normal.webp') || file.endsWith('-orm.webp') || file === 'water-normal.webp' || file === 'foliage-albedo.webp') && chunk !== 'VP8L') {
      throw new Error('Normal/ORM/RGBA-cutout map must use lossless VP8L: ' + file);
    }
  } else if (mime === 'image/vnd.radiance') {
    if (bytes.length < 32 || bytes.toString('ascii', 0, 11) !== '#?RADIANCE\n') {
      throw new Error('Invalid Radiance Adaptive RLE .hdr header: ' + file);
    }
  } else {
    throw new Error('Unsupported PBR asset mime (' + mime + '): ' + file);
  }
}

export function loadPbrCoastAssets(directory = 'assets/pbr-coast') {
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  const recipeText = readFileSync(join(directory, 'recipe.json'), 'utf8').replace(/\r\n/g, '\n');
  if (!manifest || manifest.license !== 'CC0-1.0' || sha256(Buffer.from(recipeText, 'utf8')) !== manifest.recipeSha256) {
    throw new Error('PBR coast manifest or recipe fingerprint mismatch');
  }
  const runtime = manifest.runtimeAssets || {};
  const urls = {}, webpAssets = {}, hdrAssets = {};

  for (const key of REQUIRED_RUNTIME_KEYS) {
    const entry = runtime[key];
    if (!entry || typeof entry.file !== 'string') {
      throw new Error('Missing required PBR coast asset: ' + key);
    }
    const bytes = readFileSync(join(directory, entry.file));
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) {
      throw new Error('PBR coast binary fingerprint changed: ' + entry.file);
    }
    verifyAssetContainer(bytes, entry.mime, entry.file);
    const shortHash = entry.sha256.slice(0, 12);
    const ext = entry.mime === 'image/vnd.radiance' ? '.hdr' : '.webp';
    const stem = entry.file.replace(/\.(webp|hdr)$/, '');
    const url = key === 'golden-coast-sky'
      ? `/assets/sky/${stem}.${shortHash}${ext}`
      : `/assets/pbr-coast/${stem}.${shortHash}${ext}`;
    urls[key] = url;
    if (entry.mime === 'image/vnd.radiance') hdrAssets[url] = bytes.toString('base64');
    else webpAssets[url] = bytes.toString('base64');
  }

  const skyEntry = runtime['golden-coast-sky'];
  const hdrEntry = runtime['golden-coast-env'];
  const matPack = name => ({
    albedo: urls[`${name}-albedo`],
    normal: urls[`${name}-normal`],
    orm: urls[`${name}-orm`],
  });

  return {
    client: {
      sky: {
        url: urls['golden-coast-sky'],
        width: skyEntry.width,
        height: skyEntry.height,
        yaw: skyEntry.yaw,
      },
      hdri: {
        url: urls['golden-coast-env'],
        width: hdrEntry.width,
        height: hdrEntry.height,
      },
      waterNormal: urls['water-normal'],
      materials: {
        asphalt: matPack('asphalt'),
        concrete: matPack('concrete'),
        rock: matPack('rock'),
        turf: matPack('turf'),
        cliff: matPack('cliff'),
        foliage: matPack('foliage'),
      },
    },
    webpAssets,
    hdrAssets,
  };
}

export function loadAaaMeshAssets(directory = 'assets/pbr-coast') {
  const manifest = JSON.parse(readFileSync(join(directory, 'aaa-meshes-manifest.json'), 'utf8'));
  if (!manifest || manifest.schema !== 'star-rush-aaa-meshes/v1' || !manifest.binary?.file) {
    throw new Error('Invalid AAA mesh manifest');
  }
  const bytes = readFileSync(join(directory, manifest.binary.file));
  if (
    bytes.length !== manifest.binary.bytes ||
    sha256(bytes) !== manifest.binary.sha256 ||
    bytes.toString('ascii', 0, 4) !== 'AAAM'
  ) {
    throw new Error('AAA mesh binary fingerprint or header mismatch');
  }
  return {
    base64: bytes.toString('base64'),
    manifest,
  };
}

