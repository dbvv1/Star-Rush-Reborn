// Runtime decoder for quantized AAA 3D mesh pack (`assets/pbr-coast/aaa-meshes.bin`, `AAAM` v1).
// Matches `engine.js` 10-float vertex layout `[px, py, pz, nx, ny, nz, r_lin, g_lin, b_lin, gloss]`.
let cachedPack = null, cachedSource = '';

export function decodeAaaMeshPack(base64) {
  if (typeof base64 !== 'string' || !base64.length) return null;
  if (cachedPack && cachedSource === base64) return cachedPack;

  const rawStr = atob(base64);
  const bytes = new Uint8Array(rawStr.length);
  for (let i = 0; i < rawStr.length; i++) bytes[i] = rawStr.charCodeAt(i);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (
    bytes.length < 16 ||
    bytes[0] !== 65 || bytes[1] !== 65 || bytes[2] !== 65 || bytes[3] !== 77 ||
    dv.getUint16(4, true) !== 1
  ) {
    throw new Error('Invalid AAAM v1 mesh pack header');
  }

  const meshCount = dv.getUint16(6, true);
  const palCount = dv.getUint16(8, true);
  let ptr = 12;

  const palette = new Float32Array(palCount * 4);
  for (let i = 0; i < palCount; i++, ptr += 4) {
    palette[i * 4] = Math.pow(bytes[ptr] / 255, 2.2);
    palette[i * 4 + 1] = Math.pow(bytes[ptr + 1] / 255, 2.2);
    palette[i * 4 + 2] = Math.pow(bytes[ptr + 2] / 255, 2.2);
    palette[i * 4 + 3] = bytes[ptr + 3] / 255;
  }

  const out = {};
  for (let m = 0; m < meshCount; m++) {
    const nameLen = bytes[ptr++];
    let name = '';
    for (let j = 0; j < nameLen; j++) name += String.fromCharCode(bytes[ptr++]);
    while ((ptr & 3) !== 0) ptr++;

    const minX = dv.getFloat32(ptr, true), minY = dv.getFloat32(ptr + 4, true), minZ = dv.getFloat32(ptr + 8, true);
    const spanX = dv.getFloat32(ptr + 12, true), spanY = dv.getFloat32(ptr + 16, true), spanZ = dv.getFloat32(ptr + 20, true);
    ptr += 24;

    const vcnt = dv.getUint16(ptr, true);
    const tcnt = dv.getUint16(ptr + 2, true);
    ptr += 4;

    const posOff = ptr;
    ptr += vcnt * 6;
    const nrmOff = ptr;
    ptr += vcnt * 4;
    if ((ptr & 1) !== 0) ptr++;
    const idxOff = ptr;
    ptr += tcnt * 6;
    while ((ptr & 3) !== 0) ptr++;

    const sourceData = new Float32Array(vcnt * 10);
    const inv65535 = 1 / 65535;
    for (let v = 0, o = 0, po = posOff, no = nrmOff; v < vcnt; v++, o += 10, po += 6, no += 4) {
      sourceData[o] = minX + dv.getUint16(po, true) * inv65535 * spanX;
      sourceData[o + 1] = minY + dv.getUint16(po + 2, true) * inv65535 * spanY;
      sourceData[o + 2] = minZ + dv.getUint16(po + 4, true) * inv65535 * spanZ;

      const qnx = dv.getInt8(no), qny = dv.getInt8(no + 1), qnz = dv.getInt8(no + 2);
      const nl = Math.hypot(qnx, qny, qnz) || 1;
      sourceData[o + 3] = qnx / nl;
      sourceData[o + 4] = qny / nl;
      sourceData[o + 5] = qnz / nl;

      const pi = bytes[no + 3] * 4;
      sourceData[o + 6] = palette[pi];
      sourceData[o + 7] = palette[pi + 1];
      sourceData[o + 8] = palette[pi + 2];
      sourceData[o + 9] = palette[pi + 3];
    }

    const sourceIndices = new Uint16Array(tcnt * 3);
    for (let t = 0, io = idxOff; t < tcnt * 3; t++, io += 2) {
      sourceIndices[t] = dv.getUint16(io, true);
    }
    out[name] = {sourceData, sourceIndices, verts: vcnt, tris: tcnt};
  }

  // Mirror right-hand wheel & tire assemblies from left-hand meshes when omitted from binary pack
  const mirrorZ = src => {
    const sd = new Float32Array(src.sourceData);
    for (let i = 0; i < sd.length; i += 10) {
      sd[i + 2] = -sd[i + 2];
      sd[i + 5] = -sd[i + 5];
    }
    const si = new Uint16Array(src.sourceIndices.length);
    for (let t = 0; t < si.length; t += 3) {
      si[t] = src.sourceIndices[t];
      si[t + 1] = src.sourceIndices[t + 2];
      si[t + 2] = src.sourceIndices[t + 1];
    }
    return {sourceData: sd, sourceIndices: si, verts: src.verts, tris: src.tris};
  };
  if (out.car_wheel_l && !out.car_wheel_r) out.car_wheel_r = mirrorZ(out.car_wheel_l);
  if (out.car_tire_l && !out.car_tire_r) out.car_tire_r = mirrorZ(out.car_tire_l);

  cachedSource = base64;
  cachedPack = out;
  return out;
}
