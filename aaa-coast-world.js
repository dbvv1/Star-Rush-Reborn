// AAA Rebuild Phase 1 (`/road` `coast-island-v1` presentation takeover):
// Replaces open-top chibi stickman car, sphere-stacked sakura/pine trees, lollipop shrubs,
// purple tube start arch, and single-material flat road chunks with:
// 1. Closed-cockpit mid-engine GT supercar (smooth lofted clearcoat hull, smoked canopy glass,
//    carbon aero splitter/skirts/swan-neck GT wing/diffuser, full-width crimson LED tail blade,
//    10-spoke forged alloy wheels & ventilated rotors; 0-triangle headNode anchor).
// 2. Multi-layered Japanese Coastal Black Pines (`Pinus thunbergii`), ridge cypresses,
//    architectural coastal villas/cafes, and aluminum box-truss motorsport start/finish gantry.
// 3. Spline-UV PBR asphalt, concrete kerbs/retaining walls/W-beam guardrails, turf embankments,
//    basalt cliff rock tags, and Pacific ocean wave surface tags.
// Authoritative 120 Hz physics, collision (`WALL_LIMIT = 7.02m`), and frozen baseline files remain untouched.
if (typeof roadDriving !== 'undefined' && roadDriving && typeof coastIslandCandidate !== 'undefined' && coastIslandCandidate) {
  // Helper: smooth-normal closed lofted hull across ordered YZ cross-section rings along X.
  function addLoftedHull(col, stations, hexColor, gloss = .65) {
    const ringLen = stations[0].ring.length;
    const pos = [], nrm = [], idx = [];
    for (let s = 0; s < stations.length; s++) {
      const st = stations[s];
      for (let r = 0; r < ringLen; r++) {
        const [y, z] = st.ring[r];
        pos.push(st.x, y, z);
        nrm.push(0, 1, 0);
      }
    }
    for (let s = 0; s < stations.length - 1; s++) {
      const a0 = s * ringLen, b0 = (s + 1) * ringLen;
      for (let r = 0; r < ringLen; r++) {
        const rn = (r + 1) % ringLen;
        const i0 = a0 + r, i1 = b0 + r, i2 = b0 + rn, i3 = a0 + rn;
        idx.push(i0, i1, i2, i0, i2, i3);
      }
    }
    // Cap front and rear ends cleanly
    for (const [endIdx, flip] of [[0, true], [stations.length - 1, false]]) {
      const st = stations[endIdx];
      let cy = 0, cz = 0;
      for (const [y, z] of st.ring) { cy += y; cz += z; }
      cy /= ringLen; cz /= ringLen;
      const centerVert = pos.length / 3;
      pos.push(st.x, cy, cz);
      nrm.push(flip ? -1 : 1, 0, 0);
      const base = endIdx * ringLen;
      for (let r = 0; r < ringLen; r++) {
        const rn = (r + 1) % ringLen;
        if (flip) idx.push(centerVert, base + rn, base + r);
        else idx.push(centerVert, base + r, base + rn);
      }
    }
    // Compute area-weighted smooth vertex normals so Clearcoat Fresnel reflections flow smoothly
    const vCount = pos.length / 3;
    const acc = new Float32Array(vCount * 3);
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
      const ux = pos[ib] - pos[ia], uy = pos[ib + 1] - pos[ia + 1], uz = pos[ib + 2] - pos[ia + 2];
      const vx = pos[ic] - pos[ia], vy = pos[ic + 1] - pos[ia + 1], vz = pos[ic + 2] - pos[ia + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      // Ensure outward normal points away from car centerline (x=0, y=0.42, z=0)
      const mx = (pos[ia] + pos[ib] + pos[ic]) / 3;
      const my = (pos[ia + 1] + pos[ib + 1] + pos[ic + 1]) / 3 - .40;
      const mz = (pos[ia + 2] + pos[ib + 2] + pos[ic + 2]) / 3;
      if (nx * mx * .35 + ny * my + nz * mz < 0) {
        nx = -nx; ny = -ny; nz = -nz;
        const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp;
      }
      for (const iv of [ia, ib, ic]) { acc[iv] += nx; acc[iv + 1] += ny; acc[iv + 2] += nz; }
    }
    for (let v = 0; v < vCount; v++) {
      const o = v * 3, l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1;
      nrm[o] = acc[o] / l; nrm[o + 1] = acc[o + 1] / l; nrm[o + 2] = acc[o + 2] / l;
    }
    col.add(shape(pos, nrm, idx), I, hexColor, gloss);
  }

  // Smooth 18-point automotive cross-section ring (undercarriage -> rocker -> fender flare -> shoulder -> tumblehome -> roof -> mirror)
  function bodyRing(yBot, yMid, yTop, wBot, wMid, wTop, archLift = 0) {
    const yLow = yBot + (yMid - yBot) * .28 + archLift * .35;
    const yFlare = yBot + (yMid - yBot) * .68 + archLift;
    const yShld = yMid + (yTop - yMid) * .32 + archLift * .35;
    const yCrown = yTop - .016;
    const ptsRight = [
      [yBot + .012, wBot * .42],
      [yBot + .022, wBot * .84],
      [yLow, wMid * .95],
      [yFlare, wMid * 1.02],
      [yMid, wMid * .99],
      [yShld, mix(wMid, wTop, .46)],
      [mix(yMid, yTop, .74), mix(wMid, wTop, .82)],
      [yCrown, wTop * .96],
    ];
    const ptsLeft = [];
    for (let i = ptsRight.length - 1; i >= 0; i--) ptsLeft.push([ptsRight[i][0], -ptsRight[i][1]]);
    return [[yBot, 0], ...ptsRight, [yTop, 0], ...ptsLeft];
  }

  // Decode verified external 3D asset pack (`AAAM v2`: `CarConcept` CC-BY-4.0 + Poly Haven CC0-1.0 cliffs, rocks & pines)
  const aaaMeshes = typeof aaaMeshSource === 'function' ? aaaMeshSource() : null;
  function appendDecodedMesh(col, decoded, mat = I, rgbScale = [1, 1, 1], uvOut = null, uvScale = [1, 1]) {
    if (!decoded) return;
    const sd = decoded.sourceData, si = decoded.sourceIndices, suvs = decoded.sourceUvs;
    const nm = normalMatrix(mat), base = col.data.length / 10;
    const hasSuv = Boolean(uvOut && suvs && suvs.length === (sd.length / 10) * 2);
    for (let i = 0, u = 0; i < sd.length; i += 10, u += 2) {
      const p = transform(mat, [sd[i], sd[i + 1], sd[i + 2]]);
      const n = tn(nm, [sd[i + 3], sd[i + 4], sd[i + 5]]);
      col.data.push(
        p[0], p[1], p[2],
        n[0], n[1], n[2],
        Math.min(1, sd[i + 6] * rgbScale[0]),
        Math.min(1, sd[i + 7] * rgbScale[1]),
        Math.min(1, sd[i + 8] * rgbScale[2]),
        sd[i + 9]
      );
      if (uvOut) {
        if (hasSuv) uvOut.push(suvs[u] * uvScale[0], suvs[u + 1] * uvScale[1]);
        else uvOut.push((p[0] * .78 + p[2] * .62) * uvScale[0], (p[1] * .84 + (p[2] * .78 - p[0] * .62) * .32) * uvScale[1]);
      }
    }
    for (let j = 0; j < si.length; j++) col.indices.push(base + si[j]);
  }

  // 1. Rebuild Closed-Cockpit Mid-Engine GT Supercar (`CarConcept` high-precision 35.8k-tri sculpted mesh + aero GT wing)
  (() => {
    // Authentic GT automotive pearl/metallic liveries for AI rivals
    if (typeof rivalPaint !== 'undefined' && Array.isArray(rivalPaint)) {
      rivalPaint[0] = '#dc1c2e'; // Rosso Corsa Metallic Crimson
      rivalPaint[1] = '#9ba8b8'; // Weissach Silver-Titanium Pearl
      rivalPaint[2] = '#ed6a18'; // McLaren Papaya GT Amber
    }

    let supercarMesh, glassMesh, carbonMesh;
    if (aaaMeshes?.car_paint && aaaMeshes?.car_glass && aaaMeshes?.car_carbon) {
      supercarMesh = new Mesh(aaaMeshes.car_paint.sourceData, aaaMeshes.car_paint.sourceIndices);
      const gData = new Float32Array(aaaMeshes.car_glass.sourceData);
      for (let i = 0; i < gData.length; i += 10) {
        // Automotive curved canopy Fresnel sky-gradient tint so rear/roof glass catches bright golden-azure sky reflection
        const crown = clamp((gData[i + 1] - .78) * 3.8 + Math.max(0, gData[i + 4] - .45) * .55, 0, 1);
        gData[i + 6] = mix(.032, .145, crown);
        gData[i + 7] = mix(.072, .245, crown);
        gData[i + 8] = mix(.135, .395, crown);
        gData[i + 9] = .99;
      }
      glassMesh = new Mesh(gData, aaaMeshes.car_glass.sourceIndices);
      const carbonCol = new Collector();
      appendDecodedMesh(carbonCol, aaaMeshes.car_carbon);
      // Twin brushed-titanium exhaust tips (sculpted 3D cambered Swan-Neck GT3 wing is compiled inside car_carbon)
      const cTi = '#b8cce2', cTiBlue = '#4b6e9e';
      for (const side of [-1, 1]) {
        carbonCol.add(CY, trs([-1.56, .34, side * .35], [.070, .12, .070], [0, 0, PI / 2]), cTi, .88);
        carbonCol.add(torus(.067, .013, 20, 6), trs([-1.615, .34, side * .35], [1, 1, 1], [0, PI / 2, 0]), cTiBlue, .92);
      }
      carbonMesh = carbonCol.finish();
    } else {
      const tintCyan = '#5ec2e6';
      const paintCol = new Collector();
      addLoftedHull(paintCol, [
        {x: -1.62, ring: bodyRing(.31, .59, .73, .64, .75, .60, .00)},
        {x: -1.02, ring: bodyRing(.23, .70, .82, .77, .91, .70, .06)},
        {x:  0.00, ring: bodyRing(.21, .64, .78, .72, .78, .60, .00)},
        {x:  1.06, ring: bodyRing(.22, .66, .72, .76, .89, .64, .06)},
        {x:  1.72, ring: bodyRing(.24, .32, .36, .38, .43, .27, .00)},
      ], tintCyan, .88);
      supercarMesh = paintCol.finish();
      const glassCol = new Collector();
      addLoftedHull(glassCol, [
        {x: -1.20, ring: bodyRing(.72, .77, .81, .32, .43, .30)},
        {x:  0.12, ring: bodyRing(.73, .93, 1.025, .50, .55, .42)},
        {x:  0.82, ring: bodyRing(.68, .72, .74, .44, .49, .36)},
      ], '#101d2c', .99);
      glassMesh = glassCol.finish();
      carbonMesh = new Collector().finish();
    }

    glassMesh.paintable = false;
    glassMesh.pbrRole = 'carglass';
    glassMesh.roughness = .022;
    glassMesh.isAaaCarPart = true;
    carbonMesh.paintable = false;
    carbonMesh.pbrRole = 'carcarbon';
    carbonMesh.roughness = .27;
    carbonMesh.isAaaCarPart = true;
    supercarMesh.paintable = true;
    supercarMesh.pbrRole = 'carpaint';
    supercarMesh.roughness = .16;
    supercarMesh.isAaaCarBody = true;
    bodyNode.mesh = supercarMesh;
    bodyNode.children = bodyNode.children.filter(c => c.role === 'tail-lamp');
    // Attach smoked glass, carbon aero, HDR CAD lamps, underbody Contact AO & live tail-light trails directly to `car`
    // (keeping `bodyNode.children` untouched and `unlit = false` for capture-mode invariants!)
    const syncedCarNodes = [];
    const glassNode = car.add(new Node(glassMesh));
    glassNode.role = 'gt-glass';
    syncedCarNodes.push(glassNode);
    const carbonNode = car.add(new Node(carbonMesh));
    carbonNode.role = 'gt-carbon';
    syncedCarNodes.push(carbonNode);

    // Physically lit HDR emissive GT3 CAD lamps (`unlit = false`, active in BOTH capture shots & live play!)
    const lampCol = new Collector();
    if (aaaMeshes?.car_lamps) appendDecodedMesh(lampCol, aaaMeshes.car_lamps);
    // Razor-sharp full-span Porsche/GT3 crimson rear LED light blade + warm Xenon DRL bars
    box(lampCol, [-1.588, .636, 0], [.022, .024, 1.40], '#ff1e3c', .004, [0, 0, 0], .98);
    for (const side of [-1, 1]) {
      box(lampCol, [1.622, .472, side * .64], [.088, .022, .25], '#fff6e2', .004, [0, side * -.28, -.12], .99);
    }
    const lampMeshRef = lampCol.finish();
    lampMeshRef.unlit = false;
    lampMeshRef.paintable = true;
    lampMeshRef.pbrRole = 'carlamp';
    lampMeshRef.roughness = .06;
    lampMeshRef.isAaaCarPart = true;
    const playerLampNode = car.add(new Node(lampMeshRef));
    playerLampNode.shadow = false;
    playerLampNode.tint = '#111111';
    playerLampNode.role = 'gt-lamps';
    syncedCarNodes.push(playerLampNode);

    // Soft analytical underbody + 4-tire contact-patch ambient occlusion decal (`unlit = false`, plants car onto tarmac)
    const aoData = new Float32Array([
      -1.96, .016, -1.18, 0, 1, 0, .02, .03, .05, .10,
       1.98, .016, -1.18, 0, 1, 0, .02, .03, .05, .10,
       1.98, .016,  1.18, 0, 1, 0, .02, .03, .05, .10,
      -1.96, .016,  1.18, 0, 1, 0, .02, .03, .05, .10,
    ]);
    const contactAoMesh = new Mesh(aoData, new Uint16Array([0, 2, 1, 0, 3, 2]));
    contactAoMesh.sourceUvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
    contactAoMesh.unlit = false;
    contactAoMesh.paintable = false;
    contactAoMesh.pbrRole = 'contact-ao';
    contactAoMesh.roughness = .95;
    const playerAoNode = car.add(new Node(contactAoMesh));
    playerAoNode.shadow = false;
    playerAoNode.role = 'gt-contact-ao';

    // Velocity-stretched crimson LED tail-light ribbon trails (`!captureRuntime.active` live gameplay)
    let trailMeshRef = null, playerTrailNode = null;
    if (!(typeof captureRuntime !== 'undefined' && captureRuntime?.active)) {
      const trData = [], trUvs = [], trIdx = [];
      for (const side of [-1, 1]) {
        const zc = side * .56, hw = .095, hy = .026;
        const base = trData.length / 10;
        // Horizontal + vertical crossed ribbon behind rear LED blade (`x: 0 -> -1.0` scaled dynamically by speed)
        const quads = [
          [[0, .636, zc - hw], [0, .636, zc + hw], [-1, .636, zc + hw * .45], [-1, .636, zc - hw * .45]],
          [[0, .636 - hy, zc], [0, .636 + hy, zc], [-1, .636 + hy * .5, zc], [-1, .636 - hy * .5, zc]],
        ];
        for (const q of quads) {
          const qb = trData.length / 10;
          trData.push(
            ...q[0], 0, 1, 0, 1.0, .05, .12, .99,
            ...q[1], 0, 1, 0, 1.0, .05, .12, .99,
            ...q[2], 0, 1, 0, 1.0, .02, .06, .99,
            ...q[3], 0, 1, 0, 1.0, .02, .06, .99
          );
          trUvs.push(0, 0, 0, 1, 1, 1, 1, 0);
          trIdx.push(qb, qb + 1, qb + 2, qb, qb + 2, qb + 3, qb, qb + 2, qb + 1, qb, qb + 3, qb + 2);
        }
        void base;
      }
      trailMeshRef = new Mesh(new Float32Array(trData), new Uint16Array(trIdx));
      trailMeshRef.sourceUvs = new Float32Array(trUvs);
      trailMeshRef.unlit = false;
      trailMeshRef.paintable = false;
      trailMeshRef.pbrRole = 'tailtrail';
      trailMeshRef.roughness = .05;
      playerTrailNode = car.add(new Node(trailMeshRef, trs([-1.60, 0, 0], [.001, 1, 1])));
      playerTrailNode.shadow = false;
      playerTrailNode.hidden = true;
      playerTrailNode.role = 'gt-tailtrail';
    }

    let playerRotorHeat = 0, playerSmokeClock = 0;
    const playerRotorNodes = [];
    const thermalTintHex = heat => {
      if (heat < .08) return '#c2cedb';
      const t = Math.round(clamp((heat - .08) / .92, 0, 1) * 10) / 10;
      if (t <= 0) return '#c2cedb';
      const r = Math.round(mix(198, 255, Math.min(1, t * 1.45)));
      const g = Math.round(mix(92, 132, t * t));
      const b = Math.round(mix(72, 18, t));
      return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    };

    const syncPlayerExtras = () => {
      for (const n of syncedCarNodes) n.local = bodyNode.local;
      const jumpH = Math.max(0, typeof player !== 'undefined' ? (player.jump || 0) : 0);
      const aoScale = jumpH > .03 ? Math.max(.56, 1 / (1 + jumpH * .42)) : 1;
      playerAoNode.local = trs([0, -Math.min(.14, jumpH) * .25, 0], [aoScale, 1, aoScale]);
      playerAoNode.opacity = jumpH > .01 ? Math.round(clamp(1 - jumpH * 1.8, .25, 1) * 10) / 10 : 1;
    };
    syncPlayerExtras();
    const origAnimateCar = animateCar;
    animateCar = function animateAAASupercar(t, dt, steer) {
      origAnimateCar(t, dt, steer);
      syncPlayerExtras();
    };
    const origUpdatePlayer = updatePlayerChassisAndLamps;
    updatePlayerChassisAndLamps = function updateAAAPlayerChassis(safeDt) {
      origUpdatePlayer(safeDt);
      syncPlayerExtras();
      const capturing = typeof captureRuntime !== 'undefined' && Boolean(captureRuntime?.active);
      const running = !capturing && typeof state !== 'undefined' && state === 'running';
      const spd = running && typeof player !== 'undefined' ? Math.max(0, player.speed || 0) : 0;
      const braking = running && typeof input !== 'undefined' && Boolean(input?.brake) && spd > .8;
      playerLampNode.tint = braking ? '#ff2240' : '#111111';
      if (running && safeDt > 0) {
        const heatIn = braking ? clamp((spd / 32) * (1 + Math.max(0, -chassisSusp.ax) * .14), 0, 2.2) * safeDt * 1.65 : 0;
        const coolOut = (.22 + (spd / 36) * .72) * safeDt;
        playerRotorHeat = clamp(playerRotorHeat + heatIn - coolOut, 0, 1);
      } else if (!running) {
        playerRotorHeat = 0;
      }
      const rTint = thermalTintHex(playerRotorHeat);
      for (const rn of playerRotorNodes) rn.tint = rTint;
      if (playerTrailNode) {
        const slip = running && typeof player !== 'undefined' ? Math.abs(wrapAngle((player.yaw || 0) - (player.velocityYaw ?? player.yaw ?? 0))) : 0;
        const trailLen = running && spd > 12 ? clamp((spd - 12) * .095 + (braking ? .95 : 0) + slip * 2.4, .08, 3.4) : 0;
        playerTrailNode.hidden = trailLen <= .05;
        if (trailLen > .05) {
          const yawSkew = running && typeof player !== 'undefined' ? clamp(-(player.turnRate || 0) * .16, -.28, .28) : 0;
          playerTrailNode.local = mm(bodyNode.local, trs([-1.595, 0, 0], [trailLen, braking ? 1.35 : 1, 1], [0, yawSkew, 0]));
          playerTrailNode.opacity = Math.round(clamp((trailLen / 2.2) * (braking ? .95 : .72), .2, .9) * 10) / 10;
        }
      }
      if (running && safeDt > 0 && typeof player !== 'undefined' && typeof emit === 'function') {
        const slip = Math.abs(wrapAngle((player.yaw || 0) - (player.velocityYaw ?? player.yaw ?? 0)));
        const loadRatio = Math.hypot(chassisSusp.ax / 7.5, chassisSusp.ay / 10.2);
        if (spd > 8.5 && (player.jump || 0) < .06 && (player.drifting || slip > .085 || (braking && -chassisSusp.ax > 5.8) || loadRatio > .90)) {
          playerSmokeClock += safeDt;
          if (playerSmokeClock >= .038) {
            playerSmokeClock = 0;
            const rr = road(player.s), cp = atRoad(player.s, player.l, .12);
            const cm = trs(cp, [1, 1, 1], [0, -rr.h - (player.yaw || 0), Math.atan(rr.slope || 0)]);
            for (const side of [-1, 1]) {
              const wp = transform(cm, [-1.14, .06, side * .78]);
              emit(wp, 1, add(mul(rr.T, -1.6 - spd * .05), [0, .55, 0]));
            }
          }
        }
      }
    };
    const syncCloneExtras = (rootNode, bot = null, safeDt = 0) => {
      const chassis = rootNode?.children?.[0];
      if (!chassis || !rootNode?.children) return;
      const capturing = typeof captureRuntime !== 'undefined' && Boolean(captureRuntime?.active);
      const running = !capturing && bot && typeof state !== 'undefined' && state === 'running' && bot.finishAt === null;
      const spd = running ? Math.max(0, bot.speed || 0) : 0;
      const braking = Boolean(running && bot.braking && spd > .8);
      if (bot) {
        if (running && safeDt > 0) {
          const heatIn = braking ? clamp((spd / 32) * 1.35, 0, 1.9) * safeDt * 1.55 : 0;
          const coolOut = (.22 + (spd / 36) * .68) * safeDt;
          bot._aaaRotorHeat = clamp((bot._aaaRotorHeat || 0) + heatIn - coolOut, 0, 1);
        } else if (!running) {
          bot._aaaRotorHeat = 0;
        }
      }
      const rTint = bot ? thermalTintHex(bot._aaaRotorHeat || 0) : '#c2cedb';
      for (const ch of rootNode.children) {
        if (ch.mesh === glassMesh || ch.mesh === carbonMesh || ch.mesh === lampMeshRef) {
          if (ch.mesh === lampMeshRef) {
            ch.shadow = false;
            ch.tint = braking ? '#ff2240' : '#111111';
          }
          ch.local = chassis.local;
        } else if (ch.mesh === contactAoMesh) {
          ch.shadow = false;
          ch.local = I;
        } else if (trailMeshRef && ch.mesh === trailMeshRef) {
          ch.shadow = false;
          const trailLen = running && spd > 13 ? clamp((spd - 13) * .085 + (braking ? .85 : 0), .08, 2.8) : 0;
          ch.hidden = trailLen <= .05;
          if (trailLen > .05) {
            ch.local = mm(chassis.local, trs([-1.595, 0, 0], [trailLen, braking ? 1.3 : 1, 1]));
            ch.opacity = Math.round(clamp((trailLen / 2.2) * (braking ? .88 : .64), .2, .9) * 10) / 10;
          }
        } else if (ch.children?.length) {
          for (const subCh of ch.children) {
            if (subCh.mesh?.pbrRole === 'carrotor') subCh.tint = rTint;
          }
        }
      }
    };
    const origArticulate = articulateRivalPose;
    articulateRivalPose = function articulateAAARival(bot, rr, safeDt) {
      origArticulate(bot, rr, safeDt);
      syncCloneExtras(bot.node, bot, safeDt);
    };
    if (typeof renderRaceFeatures === 'function') {
      const origRenderRaceFeatures = renderRaceFeatures;
      renderRaceFeatures = function renderAAARaceFeatures(origin, dt) {
        origRenderRaceFeatures(origin, dt);
        for (const bot of raceBots) syncCloneExtras(bot.node, bot, 0);
        if (ghostNode) syncCloneExtras(ghostNode, null, 0);
      };
    }

    // Zero-triangle headNode anchor: completely eliminates chibi sphere head while preserving matrix math
    const emptyHead = new Collector().finish();
    headNode.mesh = emptyHead;
    headNode.shadow = false;

    // Multi-Spoke Forged Alloy GT Wheels (`caralloy`) + Ventilated Thermal Brake Rotors (`carrotor`) + Slick Tires (`cartire`)
    const wheelMeshL = aaaMeshes?.car_wheel_l ? new Mesh(aaaMeshes.car_wheel_l.sourceData, aaaMeshes.car_wheel_l.sourceIndices) : null;
    const wheelMeshR = aaaMeshes?.car_wheel_r ? new Mesh(aaaMeshes.car_wheel_r.sourceData, aaaMeshes.car_wheel_r.sourceIndices) : null;
    const rotorMeshL = aaaMeshes?.car_rotor_l ? new Mesh(aaaMeshes.car_rotor_l.sourceData, aaaMeshes.car_rotor_l.sourceIndices) : null;
    const rotorMeshR = aaaMeshes?.car_rotor_r ? new Mesh(aaaMeshes.car_rotor_r.sourceData, aaaMeshes.car_rotor_r.sourceIndices) : null;
    const tireMeshL = aaaMeshes?.car_tire_l ? new Mesh(aaaMeshes.car_tire_l.sourceData, aaaMeshes.car_tire_l.sourceIndices) : null;
    const tireMeshR = aaaMeshes?.car_tire_r ? new Mesh(aaaMeshes.car_tire_r.sourceData, aaaMeshes.car_tire_r.sourceIndices) : null;
    if (wheelMeshL) { wheelMeshL.pbrRole = 'caralloy'; wheelMeshL.roughness = .12; wheelMeshL.isAaaWheelRim = true; wheelMeshL.isAaaWheelSide = -1; }
    if (wheelMeshR) { wheelMeshR.pbrRole = 'caralloy'; wheelMeshR.roughness = .12; wheelMeshR.isAaaWheelRim = true; wheelMeshR.isAaaWheelSide = 1; }
    if (rotorMeshL) { rotorMeshL.pbrRole = 'carrotor'; rotorMeshL.paintable = true; rotorMeshL.roughness = .24; rotorMeshL.isAaaWheelPart = true; }
    if (rotorMeshR) { rotorMeshR.pbrRole = 'carrotor'; rotorMeshR.paintable = true; rotorMeshR.roughness = .24; rotorMeshR.isAaaWheelPart = true; }
    if (tireMeshL) { tireMeshL.pbrRole = 'cartire'; tireMeshL.roughness = .66; tireMeshL.isAaaWheelPart = true; }
    if (tireMeshR) { tireMeshR.pbrRole = 'cartire'; tireMeshR.roughness = .66; tireMeshR.isAaaWheelPart = true; }
    for (const w of tires) {
      const side = Math.sign(w.z) || 1;
      // Flush widebody GT3 wheel stance (`z = +-0.755m`, outer 330mm slick sidewall at `+-0.920m` tucked 5mm inside `+-0.925m` fender lip — zero protruding detached rings!)
      w.z = side * .755;
      w.n.children = [];
      if (side < 0 && wheelMeshL) {
        w.n.mesh = wheelMeshL;
        if (tireMeshL) w.n.add(new Node(tireMeshL));
        if (rotorMeshL) { const rn = w.n.add(new Node(rotorMeshL)); rn.tint = '#c2cedb'; playerRotorNodes.push(rn); }
      } else if (side > 0 && wheelMeshR) {
        w.n.mesh = wheelMeshR;
        if (tireMeshR) w.n.add(new Node(tireMeshR));
        if (rotorMeshR) { const rn = w.n.add(new Node(rotorMeshR)); rn.tint = '#c2cedb'; playerRotorNodes.push(rn); }
      } else {
        const wc = new Collector();
        wc.add(torus(.305, .106, 36, 14), I, '#181c22', .14);
        wc.add(torus(.242, .022, 32, 8), translation(0, 0, side * .104), '#dce4ee', .88);
        const wm = wc.finish();
        wm.pbrRole = 'caralloy'; wm.roughness = .20;
        w.n.mesh = wm;
      }
    }

    // Eliminate ALL floating inverted pastel cones (`peerMarkers` at y = 2.55m above rival cars in `network.js`)!
    if (typeof peerMarkers !== 'undefined' && Array.isArray(peerMarkers)) {
      for (const pm of peerMarkers) {
        if (pm) {
          pm.sourceData = new Float32Array(0);
          pm.sourceIndices = new Uint16Array(0);
          pm.count = 0;
          pm.dispose?.();
        }
      }
    }

    // Replace pastel 3D tube racing-line arrows with flush thermoplastic asphalt apex chevrons (preserves tier count contract)
    if (typeof routeArrowMeshes !== 'undefined' && Array.isArray(routeArrowMeshes)) {
      const arrowCols = ['#d8d2c5', '#c87628'];
      for (let ai = 0; ai < routeArrowMeshes.length; ai++) {
        const am = routeArrowMeshes[ai];
        if (!am) continue;
        const ac = new Collector();
        box(ac, [-.22, .004, -.17], [.52, .006, .075], arrowCols[ai % 2], .002, [0, .54, 0], .12);
        box(ac, [-.22, .004, .17], [.52, .006, .075], arrowCols[ai % 2], .002, [0, -.54, 0], .12);
        const built = ac.finish();
        am.sourceData = built.sourceData;
        am.sourceIndices = built.sourceIndices;
        am.count = built.count;
        am.roughness = .68;
        am.dispose?.();
      }
    }

    // Replace toy roadside traffic cones & pink striped barriers with galvanized highway bollards & concrete Jersey barriers
    if (typeof coneMesh !== 'undefined' && coneMesh) {
      const bc = new Collector();
      box(bc, [0, .06, 0], [.28, .12, .28], '#6e7278', .02);
      bar(bc, [0, .10, 0], [0, .92, 0], .055, '#b8c1cc', .55);
      box(bc, [0, .78, .058], [.08, .14, .016], '#f2a830', .005, [0, 0, 0], .85);
      const bm = bc.finish();
      bm.pbrRole = 'caralloy'; bm.roughness = .32;
      coneMesh.sourceData = bm.sourceData; coneMesh.sourceIndices = bm.sourceIndices;
      coneMesh.pbrRole = 'caralloy'; coneMesh.roughness = .32; coneMesh.dispose?.();
    }
    if (typeof obstacleMesh !== 'undefined' && obstacleMesh) {
      const jc = new Collector();
      box(jc, [0, .18, 0], [.62, .36, 2.05], '#8e8c86', .04);
      box(jc, [0, .54, 0], [.36, .42, 2.02], '#9b9891', .04);
      box(jc, [0, .78, 0], [.22, .12, 2.00], '#aba8a0', .03);
      box(jc, [0, .62, 0], [.38, .09, 1.88], '#d89b28', .01);
      const jm = jc.finish();
      jm.pbrRole = 'concrete'; jm.uvScale = [.35, .35]; jm.roughness = .82;
      obstacleMesh.sourceData = jm.sourceData; obstacleMesh.sourceIndices = jm.sourceIndices;
      obstacleMesh.pbrRole = 'concrete'; obstacleMesh.uvScale = [.35, .35]; obstacleMesh.roughness = .82; obstacleMesh.dispose?.();
    }

    // Hide arcade nitro flame bulbs on road simulation
    const emptyFlame = new Collector().finish();
    for (const f of flames) { f.n.mesh = emptyFlame; f.n.shadow = false; }

    // Replace legacy cyan sphere (`SS` `#b4eaff`) tire particle mesh with soft 3-plane crossed volumetric tire-smoke aerosol cards!
    if (typeof particleMesh !== 'undefined' && particleMesh) {
      const smData = [], smUvs = [], smIdx = [];
      const planes = [
        [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [0, 0, 1]],
        [[0, -1, -1], [0, -1, 1], [0, 1, 1], [0, 1, -1], [1, 0, 0]],
        [[-.7, -.7, -.7], [.7, -.7, .7], [.7, .7, .7], [-.7, .7, -.7], [.707, 0, -.707]],
      ];
      for (const pl of planes) {
        const b = smData.length / 10, n = pl[4];
        for (let k = 0; k < 4; k++) smData.push(...pl[k], ...n, .88, .85, .80, .06);
        smUvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        smIdx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2);
      }
      particleMesh.sourceData = new Float32Array(smData);
      particleMesh.sourceIndices = new Uint16Array(smIdx);
      particleMesh.sourceUvs = new Float32Array(smUvs);
      particleMesh.pbrRole = 'driftsmoke';
      particleMesh.unlit = false;
      particleMesh.roughness = .94;
      particleMesh.dispose?.();
      if (typeof updateParticles === 'function') {
        updateParticles = function updateAAAVolumetricSmoke(dt, origin) {
          for (const p of particles) {
            if (p.life <= 0) continue;
            p.life -= dt;
            if (p.life <= 0) continue;
            // Buoyant coastal tire-smoke expansion & air drag (instead of falling rigid balls)
            const drag = Math.exp(-dt * 2.6);
            p.v[0] *= drag;
            p.v[2] *= drag;
            p.v[1] = p.v[1] * Math.exp(-dt * 3.2) + dt * .85;
            p.p = add(p.p, mul(p.v, dt));
            const age = clamp(1 - p.life / .72, 0, 1);
            const rad = .24 + age * .96;
            p.node.opacity = Math.round(clamp(Math.sin(Math.min(1, p.life / .68) * PI) * .40, .05, .40) * 20) / 20;
            p.node.local = trs(sub(p.p, origin), [rad, rad * .76, rad], [0, age * 1.4, 0]);
            world.add(p.node);
          }
        };
      }
    }

    // Re-sync pre-existing attract-mode AI bots so they immediately clone the upgraded GT3 supercar, lamps, contact AO & rotors
    if (!(typeof captureRuntime !== 'undefined' && captureRuntime?.active) && typeof prepareRaceFeatures === 'function' && typeof raceBots !== 'undefined' && Array.isArray(raceBots) && raceBots.length > 0) {
      prepareRaceFeatures();
    }
  })();

  // 2. Replace ALL Toy Sphere Vegetation & Candy Buildings in `scenicCache`
  (() => {
    // Helper: sculpted 3D organic multi-lobe botanical crown cluster (ZERO spheres, ZERO sharp flat-card cones!)
    function addOrganicFoliageVolume(c, center, rx, ry, rz, yawAngle, colShadow, colMid, colSun) {
      const [cx, cy, cz] = center;
      const N = 12;
      const rings = [
        {y: -ry * .58, r: .46, col: colShadow, ph: 0},
        {y: -ry * .16, r: .96, col: colShadow, ph: .35},
        {y:  ry * .26, r: 1.00, col: colMid, ph: .72},
        {y:  ry * .64, r: .64, col: colSun, ph: 1.1},
      ];
      const pos = [], nrm = [], cols = [], idx = [];
      const pushVert = (px, py, pz, nx, ny, nz, rgb) => {
        const l = Math.hypot(nx, ny, nz) || 1;
        pos.push(px, py, pz);
        nrm.push(nx / l, ny / l, nz / l);
        cols.push(rgb);
      };
      const cSh = color(colShadow), cMd = color(colMid), cSn = color(colSun);
      pushVert(cx, cy - ry * .76, cz, 0, -1, 0, cSh);
      for (let ri = 0; ri < rings.length; ri++) {
        const rg = rings[ri];
        const rgb = rg.col === colShadow ? cSh : rg.col === colMid ? cMd : cSn;
        for (let k = 0; k < N; k++) {
          const a = yawAngle + rg.ph + (k * TAU) / N;
          const lobe = 1 + .22 * Math.sin(k * 3 + yawAngle * 1.7 + ri) + .12 * Math.cos(k * 5 - ri * 1.3);
          const dx = Math.cos(a) * rx * rg.r * lobe;
          const dz = Math.sin(a) * rz * rg.r * lobe;
          const dy = rg.y + .09 * ry * Math.sin(k * 2 + ri);
          pushVert(cx + dx, cy + dy, cz + dz, dx / (rx * rx + 1e-4), (dy + ry * .15) / (ry * ry + 1e-4), dz / (rz * rz + 1e-4), rgb);
        }
      }
      const topIdx = 1 + rings.length * N;
      pushVert(cx + Math.cos(yawAngle) * rx * .08, cy + ry * .88, cz + Math.sin(yawAngle) * rz * .08, 0, 1, 0, cSn);
      for (let k = 0; k < N; k++) {
        const kn = (k + 1) % N;
        idx.push(0, 1 + kn, 1 + k);
        const lastBase = 1 + (rings.length - 1) * N;
        idx.push(topIdx, lastBase + k, lastBase + kn);
      }
      for (let ri = 0; ri < rings.length - 1; ri++) {
        const b0 = 1 + ri * N, b1 = 1 + (ri + 1) * N;
        for (let k = 0; k < N; k++) {
          const kn = (k + 1) % N;
          idx.push(b0 + k, b0 + kn, b1 + kn, b0 + k, b1 + kn, b1 + k);
        }
      }
      const base = c.data.length / 10;
      for (let v = 0; v < cols.length; v++) {
        const o = v * 3;
        c.data.push(pos[o], pos[o + 1], pos[o + 2], nrm[o], nrm[o + 1], nrm[o + 2], ...cols[v], .04);
      }
      for (const ii of idx) c.indices.push(base + ii);
    }

    function addPinePad(c, center, rx, ry, rz, yawAngle, colMain, colTop) {
      const [cx, cy, cz] = center;
      // Dense inner dark-needle core prevents sparse see-through gaps while outer Poly Haven CC0 botanical clusters give crisp leafy detail
      addOrganicFoliageVolume(c, [cx, cy - ry * .06, cz], rx * .84, ry * .76, rz * .82, yawAngle, '#142617', colMain, colTop);
      if (aaaMeshes?.pine_cluster) {
        appendDecodedMesh(c, aaaMeshes.pine_cluster, trs([cx, cy + ry * .04, cz], [rx * 1.18, ry * 1.12, rz * 1.15], [0, yawAngle, 0]), [.94, 1.04, .88]);
        for (let i = 0; i < 3; i++) {
          const a = yawAngle + i * (TAU / 3) + .48;
          appendDecodedMesh(
            c,
            aaaMeshes.pine_cluster,
            trs([cx + Math.cos(a) * rx * .50, cy - ry * .04 + (i % 2) * ry * .16, cz + Math.sin(a) * rz * .50], [rx * .78, ry * .82, rz * .76], [0, a + .85, 0]),
            [.88, 1.00, .85]
          );
        }
        return;
      }
      for (let i = 0; i < 3; i++) {
        const a = yawAngle + i * (TAU / 3) + .45;
        addOrganicFoliageVolume(
          c,
          [cx + Math.cos(a) * rx * .46, cy - ry * .08 + (i % 2) * ry * .16, cz + Math.sin(a) * rz * .46],
          rx * .56, ry * .62, rz * .54, a + .6, '#152518', colMain, colTop
        );
      }
    }

    function buildCoastalBlackPine(c, variant = 0, uvs = null) {
      if (aaaMeshes?.pine_tree_cc0 && aaaMeshes?.shrub_02 && aaaMeshes?.shrub_03) {
        const leanZ = variant === 0 ? -.07 : variant === 1 ? .08 : -.04;
        const yawBase = variant * 2.09;
        appendDecodedMesh(c, aaaMeshes.pine_tree_cc0, trs([0, -.06, 0], [1.32, 1.30, 1.32], [0, yawBase, leanZ]), [1.0, 1.0, .94], uvs, [1, 1]);
        // Full wind-sculpted multi-tier Poly Haven CC0 + Nano Banana RGBA botanical needle canopy pads
        const pads = [
          [0, 2.55, 0, 2.35, 1.45, 2.25, .4, [.78, .92, .72]],
          [.62, 3.25, .32, 2.15, 1.38, 2.05, 1.9, [.88, 1.02, .80]],
          [-.58, 3.65, -.26, 2.05, 1.32, 1.95, 3.5, [.94, 1.08, .85]],
          [.14, 4.32, -.08, 1.75, 1.24, 1.72, 5.0, [1.02, 1.14, .90]],
        ];
        for (const [px, py, pz, sx, sy, sz, ryOff, tint] of pads) {
          appendDecodedMesh(c, aaaMeshes.shrub_02, trs([px, py, pz], [sx, sy, sz], [0, yawBase + ryOff, leanZ * .6]), tint, uvs, [1, 1]);
        }
        appendDecodedMesh(c, aaaMeshes.shrub_03, trs([variant % 2 ? -.45 : .45, .04, -.24], [1.65, 1.35, 1.65], [0, yawBase + 2.8, 0]), [.82, .92, .78], uvs, [1, 1]);
        return;
      }
      const barkDark = '#3b2f27', barkMid = '#4c3d33';
      const needleDeep = '#1f3623', needleMid = '#2b472d', needleSun = '#3b5c36';
      const lean = variant === 0 ? -.38 : variant === 1 ? .48 : -.22;
      bar(c, [0, 0, 0], [lean * .35, 1.45, .08], .24, barkDark, .04);
      bar(c, [lean * .35, 1.40, .08], [lean * .85, 2.85, -.06], .18, barkMid, .04);
      addPinePad(c, [lean * .95, 3.65, 0], 1.65, .75, 1.48, variant, needleMid, needleSun);
    }

    function buildRidgeCypressPine(c, uvs = null) {
      if (aaaMeshes?.pine_tree_cc0 && aaaMeshes?.shrub_02) {
        appendDecodedMesh(c, aaaMeshes.pine_tree_cc0, trs([0, -.06, 0], [1.28, 1.44, 1.28], [0, .85, .03]), [.94, 1.00, .92], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([0, 2.35, 0], [2.10, 1.65, 2.10], [0, .7, 0]), [.76, .90, .70], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([.16, 3.65, -.12], [1.82, 1.55, 1.82], [0, 2.6, 0]), [.88, 1.02, .82], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([-.08, 4.75, .08], [1.38, 1.35, 1.38], [0, 4.4, 0]), [.98, 1.10, .88], uvs, [1, 1]);
        return;
      }
      bar(c, [0, 0, 0], [.05, 2.4, 0], .19, '#3e3129', .03);
      addPinePad(c, [.05, 3.2, 0], 1.6, .9, 1.5, .5, '#28452b', '#385934');
    }

    function buildCoastalShrub(c, uvs = null) {
      if (aaaMeshes?.shrub_02 && aaaMeshes?.shrub_03) {
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([0, -.02, 0], [1.15, 1.05, 1.15], [0, .4, 0]), [1, 1, 1], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_03, trs([.42, -.02, .22], [1.25, 1.05, 1.25], [0, 2.1, 0]), [1, 1, 1], uvs, [1, 1]);
      } else if (aaaMeshes?.shrub_03) {
        appendDecodedMesh(c, aaaMeshes.shrub_03, trs([0, 0, 0], [1.45, 1.15, 1.45]), [1, 1, 1], uvs, [1, 1]);
      } else {
        addOrganicFoliageVolume(c, [0, .34, 0], .72, .38, .66, .2, '#1b2d1b', '#2f4928', '#486638');
      }
    }

    function buildCoastalPlanter(c) {
      box(c, [0, .34, 0], [2.2, .68, .74], '#8f8b84', .04);
      box(c, [0, .65, 0], [1.98, .14, .58], '#3b3228', .02);
      for (let i = 0; i < 4; i++) {
        const x = -.72 + i * .48, z = (i % 2 ? .06 : -.06);
        addOrganicFoliageVolume(c, [x, .88, z], .34, .24, .28, i * 1.1, '#1a2d1b', '#2e4a29', '#496839');
      }
    }

    function buildModernVilla(c, index = 0) {
      const plaster = ['#a69f95', '#9a9389', '#afa89e', '#928c82'][index % 4];
      const stoneBase = '#68645d';
      const cedar = ['#5a3f2b', '#4d3727', '#664832', '#453326'][index % 4];
      const slate = '#232b35', glass = '#0d1824';
      box(c, [0, .22, 0], [6.7, .44, 5.4], stoneBase, .03);
      box(c, [0, 1.45, 0], [6.1, 2.45, 4.9], '#827c73', .04);
      box(c, [-.15, 3.95, -.12], [5.8, 2.65, 4.6], plaster, .05);
      // Cantilevered architectural dark zinc eaves & pitched slate roof
      box(c, [-.15, 5.32, -.12], [6.7, .20, 5.5], slate, .03);
      roof(c, 6.8, 5.6, 5.40, slate);
      // Cantilevered cedar balcony deck, glass balustrade & sun-breaker louvers
      box(c, [0, 2.68, 2.62], [6.28, .22, .86], cedar, .03);
      box(c, [0, 3.12, 2.98], [6.12, .68, .05], glass, .01, [0, 0, 0], .88);
      for (let lv = -2.6; lv <= 2.6; lv += .65) {
        bar(c, [lv, 2.75, 2.96], [lv, 5.24, 2.96], .032, cedar, .12);
      }
      for (const side of [-1, 1]) {
        for (const x of [-1.9, 0, 1.9]) {
          for (const y of [1.42, 3.92]) {
            box(c, [x, y, side * 2.44], [1.46, 1.52, .12], '#2c3540', .02);
            box(c, [x, y, side * 2.49], [1.28, 1.34, .04], glass, .01, [0, 0, 0], .88);
          }
        }
      }
      box(c, [0, 1.08, 2.50], [1.12, 2.10, .12], cedar, .02);
      for (const side of [-1, 1]) {
        box(c, [side * 2.68, .36, 2.86], [.74, .68, .74], stoneBase, .03);
        if (aaaMeshes?.shrub_03) {
          appendDecodedMesh(c, aaaMeshes.shrub_03, trs([side * 2.68, .68, 2.86], [.95, .88, .95], [0, side * .9, 0]));
        }
      }
    }

    function buildSeasideCafe(c, index = 0) {
      const awning = ['#7d2f25', '#234254', '#3e4d35'][index % 3];
      box(c, [0, .18, 0], [7.5, .36, 5.3], '#68645d', .03);
      box(c, [0, 2.08, 0], [7.0, 3.85, 4.8], '#a29b90', .05);
      box(c, [0, 3.98, .15], [7.8, .22, 5.6], '#242d38', .03);
      roof(c, 7.85, 5.75, 4.08, '#26303c');
      for (const x of [-2.05, 0, 2.05]) {
        box(c, [x, 1.42, 2.44], [1.86, 2.22, .12], '#2b343e', .02);
        box(c, [x, 1.45, 2.50], [1.62, 1.98, .04], '#0e1b28', .01, [0, 0, 0], .88);
      }
      box(c, [0, 2.98, 2.66], [7.35, .38, .56], '#453427', .03);
      for (let j = 0; j < 12; j++) {
        box(c, [-3.35 + j * .61, 2.64, 2.98], [.59, .14, 1.14], j % 2 ? '#c4bdb0' : awning, .02, [.14, 0, 0]);
      }
      for (const side of [-1, 1]) bar(c, [side * 3.3, 0, 3.35], [side * 3.3, 2.58, 3.35], .045, '#2f3741');
    }

    function buildCoastalPalm(c, uvs = null) {
      if (aaaMeshes?.pine_tree_cc0 && aaaMeshes?.shrub_02 && aaaMeshes?.shrub_03) {
        // Replace low-poly flat-box palm fronds with full Poly Haven CC0 + Nano Banana RGBA coastal stone-pine tree
        appendDecodedMesh(c, aaaMeshes.pine_tree_cc0, trs([0, -.06, 0], [1.38, 1.48, 1.38], [0, 1.25, .05]), [.98, .96, .90], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([.12, 3.45, 0], [2.65, 1.42, 2.65], [0, .5, .04]), [.84, .98, .76], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([.48, 4.15, .28], [2.30, 1.32, 2.25], [0, 2.4, .03]), [.94, 1.08, .84], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_02, trs([-.36, 4.35, -.24], [2.15, 1.28, 2.15], [0, 4.2, .03]), [1.00, 1.12, .88], uvs, [1, 1]);
        appendDecodedMesh(c, aaaMeshes.shrub_03, trs([.35, .02, .22], [1.55, 1.25, 1.55], [0, 1.1, 0]), [.80, .90, .74], uvs, [1, 1]);
        return;
      }
      const trunkCols = ['#5c4738', '#6b5341', '#785e4a', '#634c3c'];
      const pts = [[0, 0, 0], [.10, 1.35, .02], [.24, 2.72, .03], [.39, 4.02, .01], [.52, 5.18, 0]];
      for (let s = 0; s < 4; s++) {
        bar(c, pts[s], pts[s + 1], .23 - s * .026, trunkCols[s], .04);
      }
      c.add(cylinder(12), trs([.52, 5.10, 0], [.32, .40, .32]), '#4b3b2c', .05);
      if (aaaMeshes?.pine_cluster) {
        appendDecodedMesh(c, aaaMeshes.pine_cluster, trs([.52, 5.18, 0], [.92, .52, .92], [0, .4, 0]), [.96, 1.08, .86]);
      }
      const frondCols = ['#2a542e', '#3a6b3a', '#4d7e44'];
      for (let i = 0; i < 14; i++) {
        const a = i * TAU / 14 + (i % 2) * .09, ca = Math.cos(a), sa = Math.sin(a);
        const tierLift = (i % 2) * .22;
        const col = frondCols[i % 3];
        box(c, [.52 + ca * .92, 5.28 + tierLift, sa * .92], [1.88, .072, .54], col, .02, [0, a, -.10 + tierLift * .3]);
        box(c, [.52 + ca * 2.15, 4.96 + tierLift * .6, sa * 2.15], [1.54, .058, .44], col, .015, [0, a, -.44]);
        box(c, [.52 + ca * 2.94, 4.52 + tierLift * .3, sa * 2.94], [.92, .045, .26], '#355f36', .01, [0, a, -.72]);
      }
    }

    function buildRoadsideKiosk(c) {
      box(c, [0, .08, 0], [1.34, .16, .92], '#7f7c75', .02);
      box(c, [0, 1.28, 0], [1.20, 2.36, .80], '#272f3a', .04, [0, 0, 0], .28);
      box(c, [-.12, 1.56, .41], [.82, 1.32, .04], '#172330', .01, [0, 0, 0], .78);
      for (let j = 0; j < 3; j++) {
        box(c, [-.12, 1.06 + j * .42, .425], [.72, .035, .02], '#d8c59e', .005, [0, 0, 0], .5);
        for (let i = 0; i < 3; i++) {
          box(c, [-.37 + i * .25, 1.18 + j * .42, .43], [.12, .20, .03], ['#3a5a78', '#52684a', '#7c4c3e'][(i + j) % 3], .01, [0, 0, 0], .45);
        }
      }
      box(c, [.42, 1.34, .42], [.14, .44, .03], '#3d4754', .01, [0, 0, 0], .4);
      box(c, [0, .46, .42], [.76, .22, .04], '#1a2028', .01);
    }

    function buildCoastColonnade(c) {
      c.add(rounded(13.2, .16, 3.1, .05), trs([0, 0, 0], [1, 1, 1], [-.08, 0, 0]), '#333d48', .32);
      box(c, [0, -.12, 1.48], [13.2, .22, .10], '#5c4433', .02, [-.08, 0, 0]);
      for (const x of [-5.7, -1.9, 1.9, 5.7]) {
        bar(c, [x, -2.04, .9], [x, -.06, .9], .085, '#3b444f', .30);
        box(c, [x, -2.06, .9], [.26, .12, .26], '#7e7b74', .02);
      }
      for (const x of [-5.7, 5.7]) bar(c, [x, -.06, -1.0], [x, -.06, 1.0], .06, '#4a3a2d', .20);
      box(c, [0, .11, 0], [13.5, .07, .22], '#4b5561', .02);
    }

    function buildMotorsportBannerPole(c, kind = 0) {
      const cols = [['#b83a2c', '#e8e3d9'], ['#264b63', '#e8e3d9'], ['#2a3340', '#d6a446'], ['#3c5a46', '#e8e3d9']][kind % 4];
      box(c, [0, .16, 0], [.58, .32, .58], '#848079', .02);
      bar(c, [0, .22, 0], [0, 5.16, 0], .052, '#9aa5b2', .52);
      box(c, [0, 5.20, 0], [.14, .06, .14], '#aeb8c4', .02);
      box(c, [.90, 4.70, 0], [1.82, .78, .045], cols[0], .015, [0, 0, -.08]);
      box(c, [1.34, 4.70, .028], [.88, .32, .03], cols[1], .01, [0, 0, -.08]);
      box(c, [-.78, 4.72, 0], [1.48, .66, .045], cols[1], .015, [0, 0, .10]);
    }

    function buildHarborMotorsportArch(c) {
      const stone = '#cbc5ba', steel = '#28323e', alum = '#9da8b5', accent = '#a8382b';
      for (const x of [-11.8, 11.8]) {
        box(c, [x, 4.25, 0], [2.10, 8.5, 1.72], stone, .05);
        box(c, [x, 4.35, .92], [1.36, 6.4, .14], steel, .03, [0, 0, 0], .38);
        box(c, [x, 8.55, 0], [2.68, .46, 2.15], steel, .04, [0, 0, 0], .35);
      }
      box(c, [0, 8.55, 0], [26.2, 2.25, 1.56], steel, .06, [0, 0, 0], .36);
      box(c, [0, 9.76, 0], [26.8, .18, 1.72], accent, .03, [0, 0, 0], .42);
      for (let x = -10.5; x <= 10.5; x += 3.5) {
        bar(c, [x, 7.42, .82], [x, 9.64, .82], .042, alum, .52);
      }
    }

    function buildHarborClockTower(c) {
      const stone = '#d2ccc0', base = '#8c8880', slate = '#2d3744', copper = '#3f635b', brass = '#c7a45e';
      box(c, [0, .35, 0], [6.5, .70, 5.9], base, .04);
      box(c, [0, 3.95, 0], [6.0, 7.8, 5.4], stone, .06);
      for (const x of [-1.8, 0, 1.8]) {
        box(c, [x, 2.0, 2.76], [1.18, 2.65, .12], slate, .03);
        box(c, [x, 2.0, 2.83], [.94, 2.28, .04], '#1a2735', .01, [0, 0, 0], .78);
      }
      box(c, [0, 4.35, 2.76], [5.1, .36, .20], '#5a4433', .03);
      box(c, [0, 7.9, 0], [4.4, 2.1, 4.1], '#bfb9ad', .05);
      box(c, [0, 9.05, 0], [3.6, 2.2, 3.6], slate, .05);
      for (const side of [-1, 1]) {
        const z = side * 1.83;
        c.add(cylinder(24), trs([0, 9.05, z], [1.48, .18, 1.48], [PI / 2, 0, 0]), '#ece6d8', .22);
        c.add(torus(1.44, .08, 28, 8), trs([0, 9.05, z + side * .11], [1, 1, 1]), brass, .55);
        box(c, [0, 9.05, z + side * .24], [.10, .86, .05], slate, .01, [0, 0, -.55]);
        box(c, [0, 9.05, z + side * .24], [.78, .10, .05], slate, .01, [0, 0, .22]);
      }
      box(c, [0, 10.45, 0], [3.2, .38, 3.2], base, .03);
      cone(c, [0, 11.95, 0], [4.15, 2.95, 4.15], copper, [0, PI / 4, 0], false);
      bar(c, [0, 13.3, 0], [0, 14.2, 0], .045, brass, .6);
    }

    function buildCoastalTram(c) {
      for (const z of [-1.16, 1.16]) box(c, [0, .05, z], [20, .10, .09], '#66717d', .35);
      for (let i = 0; i < 20; i++) box(c, [-9.5 + i, .005, 0], [.23, .07, 3.4], '#58493c', .02);
      box(c, [0, 1.66, 0], [13.0, 2.66, 2.98], '#dcd7cd', .12);
      box(c, [0, 1.18, 0], [13.12, .42, 3.04], '#29485e', .04, [0, 0, 0], .38);
      box(c, [0, 3.06, 0], [12.5, .24, 3.06], '#7a838d', .08);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const x = -5.2 + i * 1.73;
          box(c, [x, 2.02, side * 1.51], [1.34, 1.04, .05], '#2f3843', .02);
          box(c, [x, 2.04, side * 1.54], [1.16, .84, .025], '#182534', .01, [0, 0, 0], .80);
        }
        for (const x of [-4.3, 4.3]) {
          c.add(CY, trs([x, .45, side * 1.16], [.48, .14, .48], [PI / 2, 0, 0]), '#353e49', .45);
          box(c, [x, .46, side * 1.28], [.68, .18, .04], '#232a33', .02);
        }
      }
      for (const x of [-6.54, 6.54]) {
        box(c, [x, 2.08, 0], [.05, 1.02, 2.08], '#182534', .02, [0, 0, 0], .82);
        for (const z of [-.88, .88]) box(c, [x, 1.18, z], [.06, .16, .28], '#ffe6b0', .01, [0, 0, 0], .85);
      }
      path(c, [[-1.4, 3.22, 0], [0, 4.22, 0], [1.4, 3.22, 0]], .045, '#596573');
      bar(c, [-.65, 4.22, 0], [.65, 4.22, 0], .055, '#596573');
    }

    function registerMesh(key, fn, role = 'prop', extra = {}) {
      const col = new Collector(), uvs = [];
      fn(col, uvs);
      const m = col.finish();
      if (uvs.length > 0 && uvs.length === (m.sourceData.length / 10) * 2) {
        m.sourceUvs = new Float32Array(uvs);
      }
      m.role = role;
      Object.assign(m, extra);
      scenicCache.set(key, m);
      return m;
    }

    registerMesh('cherry0', (c, uvs) => buildCoastalBlackPine(c, 0, uvs), 'prop', {pbrRole: 'foliage', uvScale: [1, 1], roughness: .78});
    registerMesh('cherry1', (c, uvs) => buildCoastalBlackPine(c, 1, uvs), 'prop', {pbrRole: 'foliage', uvScale: [1, 1], roughness: .78});
    registerMesh('cherry2', (c, uvs) => buildCoastalBlackPine(c, 2, uvs), 'prop', {pbrRole: 'foliage', uvScale: [1, 1], roughness: .78});
    registerMesh('pine', (c, uvs) => buildRidgeCypressPine(c, uvs), 'prop', {pbrRole: 'foliage', uvScale: [1, 1], roughness: .78});
    registerMesh('palm', (c, uvs) => buildCoastalPalm(c, uvs), 'prop', {pbrRole: 'foliage', uvScale: [1, 1], roughness: .78});
    registerMesh('coast-shrub', (c, uvs) => buildCoastalShrub(c, uvs), 'prop', {smallDecor: true, pbrRole: 'foliage', uvScale: [1, 1], roughness: .80});
    registerMesh('coast-planter', c => buildCoastalPlanter(c), 'prop', {smallDecor: true, pbrRole: 'concrete', uvScale: [.35, .35], roughness: .82});
    registerMesh('vending', c => buildRoadsideKiosk(c), 'prop', {pbrRole: 'concrete', uvScale: [.32, .32], roughness: .68});
    registerMesh('coast-arcade', c => buildCoastColonnade(c), 'prop', {pbrRole: 'concrete', uvScale: [.22, .22], roughness: .76});
    for (let f = 0; f < 4; f++) registerMesh('coast-flag-' + f, c => buildMotorsportBannerPole(c, f), 'prop', {smallDecor: true, roughness: .64});
    registerMesh('coast-race-gate', c => buildHarborMotorsportArch(c), 'prop', {pbrRole: 'concrete', uvScale: [.20, .20], roughness: .78});
    registerMesh('coast-clock-tower', c => buildHarborClockTower(c), 'prop', {pbrRole: 'concrete', uvScale: [.20, .20], roughness: .80});
    registerMesh('tram', c => buildCoastalTram(c), 'prop', {pbrRole: 'concrete', uvScale: [.24, .24], roughness: .62});
    for (let i = 0; i < 4; i++) registerMesh('house' + i, c => buildModernVilla(c, i), 'prop', {pbrRole: 'concrete', uvScale: [.22, .22], roughness: .82});
    for (let i = 0; i < 3; i++) registerMesh('shop' + i, c => buildSeasideCafe(c, i), 'prop', {pbrRole: 'concrete', uvScale: [.22, .22], roughness: .82});

    // Replace Lego-like stepped grandstands, cartoon pit sheds, and beacon with architectural concrete/glass structures
    registerMesh('coast-grandstand', c => {
      box(c, [0, .45, 0], [16.4, .90, 6.2], '#8d8a83', .04);
      box(c, [0, 2.35, -1.2], [15.8, 3.10, 3.6], '#cfd0cc', .05);
      box(c, [0, 2.35, .62], [14.8, 2.25, .08], '#172534', .02, [0, 0, 0], .85);
      box(c, [0, 4.15, .45], [17.2, .28, 7.0], '#2a3340', .04, [-.05, 0, 0], .38);
      for (const x of [-7.4, -2.5, 2.5, 7.4]) bar(c, [x, .85, 2.55], [x, 4.05, 2.55], .09, '#9aa5b2', .52);
    }, 'prop', {pbrRole: 'concrete', uvScale: [.18, .18], roughness: .78});
    for (let v = 0; v < 3; v++) {
      registerMesh('coast-pit-shed-' + v, c => {
        box(c, [0, .18, 0], [8.4, .36, 5.2], '#84817a', .03);
        box(c, [0, 2.05, 0], [8.0, 3.55, 4.8], '#d2cec6', .05);
        box(c, [0, 3.92, .12], [8.6, .24, 5.4], '#2c3542', .04);
        for (const x of [-2.2, 2.2]) {
          box(c, [x, 1.52, 2.42], [2.95, 2.45, .08], '#202834', .02, [0, 0, 0], .42);
        }
      }, 'prop', {pbrRole: 'concrete', uvScale: [.22, .22], roughness: .80});
    }
    registerMesh('coast-beacon', c => {
      box(c, [0, .40, 0], [3.6, .80, 3.6], '#88857d', .04);
      c.add(cylinder(20), trs([0, 4.6, 0], [1.15, 7.8, 1.15]), '#dcd8cf', .25);
      c.add(cylinder(20), trs([0, 8.9, 0], [1.32, .42, 1.32]), '#2e3743', .35);
      c.add(cylinder(16), trs([0, 9.75, 0], [.92, 1.25, .92]), '#1a2a3a', .85);
      cone(c, [0, 10.95, 0], [2.1, 1.35, 2.1], '#2e3743', [0, 0, 0], false);
    }, 'prop', {pbrRole: 'concrete', uvScale: [.22, .22], roughness: .76});

    // Override ALL harbor town shopfront blocks, roofs, awnings, signs & street lamps (eliminates candy coral/cyan/yellow blocks!)
    function buildHarborCommercialBlock(c, styleIdx = 0, floors = 1) {
      const w = 13.2, d = 6.5, h = floors > 1 ? 9.0 : 5.9;
      const facade = ['#aca59a', '#9f988d', '#b4ada2'][styleIdx % 3];
      const timber = ['#543c2a', '#463325', '#5e4431'][styleIdx % 3];
      const mullion = '#242c36', glass = '#0c1723', roofSlate = '#222b36';
      box(c, [0, .24, 0], [w + .32, .48, d + .22], '#66635c', .04);
      box(c, [0, 1.55, 0], [w + .08, 2.65, d + .06], '#878178', .05);
      box(c, [0, h / 2, 0], [w, h, d], facade, .06);
      for (const x of [-w / 2 + .32, 0, w / 2 - .32]) {
        box(c, [x, h / 2, d / 2 + .04], [.36, h - .24, .18], '#746f67', .03);
      }
      box(c, [0, 3.12, d / 2 + .14], [w + .22, .24, .42], timber, .03);
      box(c, [0, h - .18, d / 2 + .12], [w + .36, .24, .38], mullion, .03);
      const z = d / 2 + .08;
      const addGlazing = (x, y, ww, hh) => {
        box(c, [x, y, z], [ww + .22, hh + .22, .14], mullion, .02);
        box(c, [x, y, z + .06], [ww, hh, .04], glass, .01, [0, 0, 0], .88);
        box(c, [x, y, z + .085], [.04, hh, .02], mullion, .005);
      };
      addGlazing(0, 1.48, 1.85, 2.55);
      addGlazing(-3.85, 1.68, 2.45, 2.20);
      addGlazing(3.85, 1.68, 2.45, 2.20);
      if (floors > 1) {
        for (const x of [-3.85, 0, 3.85]) addGlazing(x, 5.35, 2.45, 1.85);
        box(c, [0, 4.18, z + .24], [w - .6, .14, .68], timber, .02);
        box(c, [0, 4.56, z + .54], [w - .7, .58, .05], glass, .01, [0, 0, 0], .88);
      }
      roof(c, w + 1.0, d + 1.05, h, roofSlate);
      box(c, [-2.8, h + 1.32, -.8], [1.1, .78, 1.1], '#5c636b', .03);
      box(c, [2.6, h + 1.38, -1.0], [1.4, .68, 1.5], '#686e76', .03);
    }

    const shopVariants = [['cream-1', 0, 1], ['cream-2', 0, 2], ['coral-1', 1, 1], ['coral-2', 1, 2], ['teal-1', 2, 1], ['teal-2', 2, 2]];
    for (const [kSuffix, stIdx, fl] of shopVariants) {
      registerMesh('coast-town-shop-' + kSuffix, c => buildHarborCommercialBlock(c, stIdx, fl), 'prop', {pbrRole: 'concrete', uvScale: [.20, .20], roughness: .78});
    }
    registerMesh('coast-race-gate-banner', c => {
      for (const z of [-.89, .89]) {
        box(c, [0, 8.55, z], [23.2, 1.88, .08], '#19212c', .02, [0, 0, 0], .38);
        box(c, [0, 9.38, z + Math.sign(z) * .02], [23.2, .16, .04], '#b83227', .01, [0, 0, 0], .48);
      }
    }, 'prop', {roughness: .45});
    registerMesh('coast-deck', c => {
      box(c, [0, 0, 0], [1, .18, 1], '#69513d', .02);
      for (let i = 0; i < 8; i++) box(c, [0, .096, -.46 + i * .13], [1.0, .012, .02], '#4b3829', .005);
    }, 'prop', {roughness: .82});
    registerMesh('coast-plinth', c => box(c, [0, 0, 0], [1, 1, 1], '#9a968e', .03), 'prop', {pbrRole: 'concrete', uvScale: [.28, .28], roughness: .84});
    registerMesh('coast-sign', c => {
      for (const x of [-1.35, 1.35]) bar(c, [x, 0, 0], [x, 2.35, 0], .065, '#8c96a3', .50);
      box(c, [0, 2.18, 0], [3.25, .92, .14], '#1c2633', .03, [0, 0, 0], .36);
      box(c, [0, 2.58, .02], [3.28, .10, .16], '#c23b2b', .02);
      for (let i = 0; i < 3; i++) box(c, [-.88 + i * .88, 2.12, .085], [.52, .26, .02], '#e6e1d6', .01);
    }, 'guide', {roughness: .52});
    registerMesh('lamp', c => {
      box(c, [0, .12, 0], [.46, .24, .46], '#7c7a74', .02);
      bar(c, [0, .20, 0], [0, 5.85, 0], .062, '#8b95a2', .55);
      path(c, [[0, 5.65, 0], [0, 6.02, .35], [0, 6.04, 1.45]], .048, '#8b95a2');
      box(c, [0, 5.98, 1.52], [.44, .11, .76], '#27303b', .03, [0, 0, 0], .42);
      box(c, [0, 5.91, 1.52], [.34, .025, .62], '#fff1cf', .01, [0, 0, 0], .92);
    }, 'prop', {pbrRole: 'caralloy', roughness: .30});
    registerMesh('station', c => {
      box(c, [0, .25, 0], [13, .50, 6.8], '#8f8c84', .04);
      for (const x of [-5, 0, 5]) for (const z of [-2.2, 2.2]) bar(c, [x, .5, z], [x, 4.15, z], .10, '#3a434e', .35);
      roof(c, 14, 7.8, 4.15, '#28313c');
      box(c, [0, 3.25, 2.55], [4.2, .78, .18], '#1c2530', .03);
    }, 'prop', {pbrRole: 'concrete', uvScale: [.22, .22], roughness: .80});

    if (typeof coastAwning === 'function') {
      coastAwning = function coastAwningAAA(key) {
        const slats = [['#27313d', '#ded8cd'], ['#3d3028', '#e2dcd1'], ['#223642', '#dcd7cc']];
        const pair = slats[Math.abs(key.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 0)) % 3];
        const m = scenicMesh('coast-awning-aaa-' + key, c => {
          c.add(rounded(6.6, .10, 2.7, .03), trs([0, 0, 0], [1, 1, 1], [-.16, 0, 0]), pair[0], .28);
          box(c, [0, -.20, 1.34], [6.6, .16, .06], '#202832', .02, [-.16, 0, 0]);
          for (const x of [-2.5, 2.5]) bar(c, [x, -.48, .12], [x, -.22, 1.28], .032, '#5a6470', .48);
        });
        m.role = 'prop';
        m.roughness = .74;
        return m;
      };
    }
    if (typeof coastRoof === 'function') {
      coastRoof = function coastRoofAAA(key) {
        const slates = ['#28313c', '#323a45', '#2c3938'];
        const col = slates[Math.abs(key.split('').reduce((a, ch) => a * 17 + ch.charCodeAt(0), 0)) % 3];
        const m = scenicMesh('coast-roof-aaa-' + key, c => {
          box(c, [0, .14, 0], [7.5, .28, 6.3], '#8f8b83', .03);
          roof(c, 7.8, 6.6, .28, col);
        });
        m.role = 'prop';
        m.pbrRole = 'concrete';
        m.uvScale = [.22, .22];
        m.roughness = .76;
        return m;
      };
    }

    // Replace low-poly Kenney coastal boulders with Poly Haven CC0 photogrammetry coastal cliffs (`rock_09` + `rock_face_01`) preserving native TEXCOORD_0 UVs
    if (aaaMeshes?.rock_09 && aaaMeshes?.rock_face_01) {
      const rockUvsA = [], rockUvsB = [];
      const rockA = registerMesh('coast-rock-a', c => {
        appendDecodedMesh(c, aaaMeshes.rock_09, trs([0, -.04, 0], [2.65, 1.58, 2.15], [0, .35, 0]), [1.18, 1.15, 1.10], rockUvsA, [1.8, 1.8]);
        appendDecodedMesh(c, aaaMeshes.rock_face_01, trs([1.18, -.06, .42], [1.45, 1.18, 1.24], [0, 1.25, 0]), [1.05, 1.03, .99], rockUvsA, [1.8, 1.8]);
      }, 'prop', {pbrRole: 'rock', uvScale: [.24, .24], roughness: .74});
      rockA.sourceUvs = new Float32Array(rockUvsA);
      const rockB = registerMesh('coast-rock-b', c => {
        appendDecodedMesh(c, aaaMeshes.rock_face_01, trs([0, -.04, 0], [1.72, 2.42, 1.60], [0, -.35, 0]), [1.15, 1.12, 1.08], rockUvsB, [1.8, 1.8]);
        appendDecodedMesh(c, aaaMeshes.rock_09, trs([.98, -.06, .35], [1.22, 1.26, 1.12], [0, .85, 0]), [1.02, 1.00, .96], rockUvsB, [1.8, 1.8]);
      }, 'prop', {pbrRole: 'rock', uvScale: [.24, .24], roughness: .74});
      rockB.sourceUvs = new Float32Array(rockUvsB);
    } else {
      for (const rk of ['coast-rock-a', 'coast-rock-b']) {
        const m = scenicProp(rk);
        m.pbrRole = 'rock'; m.uvScale = [.26, .26]; m.roughness = .74; m.dispose?.();
      }
    }

    // Subtle golden sea-mist mote instead of bright pink sakura confetti, keeping `role='petal'` tier shedding contract
    if (typeof petalMesh !== 'undefined' && petalMesh) {
      const mc = new Collector();
      box(mc, [0, 0, 0], [.05, .014, .035], '#efe2c8', .005);
      const pm = mc.finish();
      pm.role = 'petal';
      petalMesh.sourceData = pm.sourceData;
      petalMesh.sourceIndices = pm.sourceIndices;
      petalMesh.dispose?.();
    }
  })();

  // 3. Slender Open 4-Chord Tubular Aluminum Space-Frame Motorsport Timing Gantry (crisp see-through Warren bays!)
  let gantryMeshCache = null;
  function getTimingGantryMesh() {
    if (gantryMeshCache) return gantryMeshCache;
    const c = new Collector();
    const alum = '#eef4fb', webAlum = '#cdd7e3', darkSteel = '#1d2530', bannerBg = '#111720', accent = '#d43828', ledGold = '#ffe49c';
    for (const side of [-1, 1]) {
      const x = side * 8.10;
      box(c, [x, .24, 0], [.92, .48, 1.24], '#8e8a82', .03);
      box(c, [x, .52, 0], [.78, .08, 1.08], darkSteel, .02);
      // Slender 4-chord tubular space-frame tower (dx = +-0.26, dz = +-0.38) with open see-through Warren diagonals
      for (const dx of [-.26, .26]) for (const dz of [-.38, .38]) {
        bar(c, [x + dx, .54, dz], [x + dx, 5.88, dz], .038, alum, .92);
      }
      for (let h = .62, stepIdx = 0; h < 5.05; h += 1.08, stepIdx++) {
        const z0 = stepIdx % 2 ? -.38 : .38, z1 = -z0;
        const x0 = stepIdx % 2 ? -.26 : .26, x1 = -x0;
        for (const dx of [-.26, .26]) {
          bar(c, [x + dx, h, -.38], [x + dx, h, .38], .022, webAlum, .85);
          bar(c, [x + dx, h, z0], [x + dx, h + 1.08, z1], .020, webAlum, .82);
        }
        for (const dz of [-.38, .38]) {
          bar(c, [x - .26, h, dz], [x + .26, h, dz], .022, webAlum, .85);
          bar(c, [x + x0, h, dz], [x + x1, h + 1.08, dz], .020, webAlum, .82);
        }
      }
    }
    // Open 16.7m 4-chord overhead tubular space-frame span (y = 5.08 & 5.86, z = +-0.40 — wide 1.65m bays keep sky crisp & open!)
    for (const y of [5.08, 5.86]) for (const z of [-.40, .40]) {
      bar(c, [-8.38, y, z], [8.38, y, z], .042, alum, .94);
    }
    const bays = [-8.25, -6.60, -4.95, -3.30, -1.65, 0, 1.65, 3.30, 4.95, 6.60, 8.25];
    for (let bi = 0; bi < bays.length; bi++) {
      const x = bays[bi];
      for (const z of [-.40, .40]) bar(c, [x, 5.08, z], [x, 5.86, z], .024, webAlum, .86);
      for (const y of [5.08, 5.86]) bar(c, [x, y, -.40], [x, y, .40], .022, webAlum, .86);
      if (bi + 1 < bays.length) {
        const xn = bays[bi + 1];
        const y0 = bi % 2 ? 5.08 : 5.86, y1 = bi % 2 ? 5.86 : 5.08;
        for (const z of [-.40, .40]) bar(c, [x, y0, z], [xn, y1, z], .022, webAlum, .84);
        const z0 = bi % 2 ? -.40 : .40, z1 = -z0;
        bar(c, [x, 5.86, z0], [xn, 5.86, z1], .019, webAlum, .80);
        bar(c, [x, 5.08, z1], [xn, 5.08, z0], .019, webAlum, .80);
      }
    }
    // Sleek underslung FIA LED start-light timing pod (leaves 4-chord truss completely open on both left & right spans)
    for (const sx of [-1.85, -.62, .62, 1.85]) {
      for (const sz of [-.20, .20]) bar(c, [sx, 4.78, sz], [sx, 5.08, sz], .020, darkSteel, .65);
    }
    box(c, [0, 4.58, 0], [4.15, .36, .42], bannerBg, .020, [0, 0, 0], .48);
    box(c, [0, 4.78, 0], [4.22, .045, .45], accent, .010, [0, 0, 0], .68);
    for (let j = -2; j <= 2; j++) {
      box(c, [j * .78, 4.57, .22], [.48, .22, .04], '#1a2230', .010);
      box(c, [j * .78 - .10, 4.57, .248], [.13, .10, .018], j === 0 ? '#4be39c' : '#ff3b30', .004, [0, 0, 0], .96);
      box(c, [j * .78 + .10, 4.57, .248], [.13, .10, .018], ledGold, .004, [0, 0, 0], .96);
    }
    gantryMeshCache = c.finish();
    gantryMeshCache.role = 'prop';
    gantryMeshCache.pbrRole = 'caralloy';
    gantryMeshCache.roughness = .14;
    gantryMeshCache.isLegacyGantry = true;
    return gantryMeshCache;
  }

  function splineUpNormal(r) {
    const sl = r.slope || 0;
    return norm([-Math.cos(r.h) * sl, 1, -Math.sin(r.h) * sl]);
  }
  function varyQuadSmoothUv(c, uvs, a, b, cc, d, na, nb, nc, nd, cols, ua, ub, uc, ud, gloss = .14) {
    const fn = cross(sub(b, a), sub(d, a));
    let pts = [a, b, cc, d], nrms = [na, nb, nc, nd], cs = cols, tcs = [ua, ub, uc, ud];
    if (fn[1] < 0) {
      pts = [a, cc, b, d];
      nrms = [na, nc, nb, nd];
      cs = [cols[0], cols[2], cols[1], cols[3]];
      tcs = [ua, uc, ub, ud];
    }
    const base = c.data.length / 10;
    for (let i = 0; i < 4; i++) {
      c.data.push(...pts[i], ...nrms[i], ...cs[i], gloss);
      uvs.push(tcs[i][0], tcs[i][1]);
    }
    c.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // 4. Multi-Material PBR Road Chunk Builder (`asphalt` spline UVs + `concrete` kerbs + `caralloy` W-beam rails + `turf` verges)
  function varyQuadUv(c, uvs, a, b, cc, d, cols, ua, ub, uc, ud, gloss = .08) {
    let n = norm(cross(sub(b, a), sub(d, a)));
    let pts = [a, b, cc, d], cs = cols, tcs = [ua, ub, uc, ud];
    if (n[1] < 0) {
      n = mul(n, -1);
      pts = [a, cc, b, d];
      cs = [cols[0], cols[2], cols[1], cols[3]];
      tcs = [ua, uc, ub, ud];
    }
    const base = c.data.length / 10;
    for (let i = 0; i < 4; i++) {
      c.data.push(...pts[i], ...n, ...cs[i], gloss);
      uvs.push(tcs[i][0], tcs[i][1]);
    }
    c.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  chunkMeshIsland = function chunkMeshAAA(k) {
    const start = k * 40, origin = road(start).p, rr = localRand(k);
    const L = p => sub(p, origin);
    const stations = [];
    for (let j = 0; j <= 10; j++) {
      const s = raceMode === 'circuit' ? Math.min(start + j * 4, CIRCUIT_LENGTH) : start + j * 4;
      stations.push({s, r: road(s)});
    }

    const asphaltCol = new Collector(), asphaltUvs = [];
    const concreteCol = new Collector();
    const railCol = new Collector();
    const turfCol = new Collector();
    const markCol = new Collector();

    const asphaltWhite = color('#76726a');
    const drainConcrete = color('#787c84');
    const kerbRed = color('#b53424'), kerbWhite = color('#cfc9bd');
    const concWall = color('#8c8b7e');
    const turfTint = color('#949284');
    const wearAt = (_s, l) => {
      const groove = Math.exp(-(((Math.abs(l) - 2.4) / 1.9) ** 2)) * .035;
      return clamp(.96 - groove, .91, .98);
    };
    const pt = (r, l, y) => L(add(add(r.p, mul(r.R, l)), [0, y, 0]));
    const signNodes = [];

    for (let j = 0; j < 10; j++) {
      const a0 = stations[j], a1 = stations[j + 1], r0 = a0.r, r1 = a1.r;
      const lats = [-7, -5.25, -3.5, -1.75, 0, 1.75, 3.5, 5.25, 7];
      const amMidS = raceMode === 'circuit' ? Math.min(a0.s + 2, CIRCUIT_LENGTH) : a0.s + 2;
      const rMid = road(amMidS);
      const subPairs = [[a0.s, r0, amMidS, rMid], [amMidS, rMid, a1.s, r1]];
      for (const [sA, rA, sB, rB] of subPairs) {
        const nA = splineUpNormal(rA), nB = splineUpNormal(rB);
        const vA = sA * .085, vB = sB * .085;
        for (let i = 0; i < lats.length - 1; i++) {
          const l0 = lats[i], l1 = lats[i + 1];
          const f0 = wearAt(sA, l0), f1 = wearAt(sA, l1), f2 = wearAt(sB, l1), f3 = wearAt(sB, l0);
          const u0 = (l0 + 7) / 14.0, u1 = (l1 + 7) / 14.0;
          varyQuadSmoothUv(
            asphaltCol, asphaltUvs,
            pt(rA, l0, .05), pt(rA, l1, .05), pt(rB, l1, .05), pt(rB, l0, .05),
            nA, nA, nB, nB,
            [asphaltWhite.map(v => v * f0), asphaltWhite.map(v => v * f1), asphaltWhite.map(v => v * f2), asphaltWhite.map(v => v * f3)],
            [u0, vA], [u1, vA], [u1, vB], [u0, vB], .18
          );
        }
      }
      for (const side of [-1, 1]) {
        const e0 = side * 6.66, e1 = side * 6.84;
        quad(markCol, pt(r0, e0, .056), pt(r0, e1, .056), pt(r1, e1, .056), pt(r1, e0, .056), '#ded8ca');
      }
      if (j % 3 === 0) {
        for (const l of [-2.33, 2.33]) {
          const p = atRoad(Math.min(a0.s + 1.5, CIRCUIT_LENGTH), l, .058);
          markCol.add(rounded(3.8, .016, .16, .008), trs(L(p), [1, 1, 1], [0, -r0.h, Math.atan(r0.slope)]), '#e0d9cb', .10);
        }
      }

      const verge = raceMode === 'circuit' ? 12.4 : 64;
      for (const side of [-1, 1]) {
        const inner0 = Math.sign(r0.curv) === side, inner1 = Math.sign(r1.curv) === side;
        const d0 = side * 7.02, d1 = side * 7.7, c10 = side * (7.7 + (inner0 ? .34 : .26)), c11 = side * (7.7 + (inner1 ? .34 : .26));
        const h0 = inner0 ? .13 : .095, h1 = inner1 ? .13 : .095;
        varyQuad(concreteCol, pt(r0, d0, .045), pt(r0, d1, .035), pt(r1, d1, .035), pt(r1, d0, .045), [drainConcrete, drainConcrete, drainConcrete, drainConcrete], .05);
        varyQuad(concreteCol, pt(r0, d1, .035), pt(r0, d1, h0), pt(r1, d1, h1), pt(r1, d1, .035), [drainConcrete, drainConcrete, drainConcrete, drainConcrete], .08);
        const cc = (j % 2) ? kerbRed : kerbWhite, edge = cc.map(v => v * .76);
        varyQuad(concreteCol, pt(r0, d1, h0), pt(r0, c10, h0), pt(r1, c11, h1), pt(r1, d1, h1), [cc, cc, cc, cc], .18);
        varyQuad(concreteCol, pt(r0, c10, h0), pt(r0, c10, 0), pt(r1, c11, 0), pt(r1, c11, h1), [edge, edge, edge, edge], .10);
        if (raceMode === 'circuit') {
          const m1 = side * 11.4, m2 = side * 18.2, m3 = side * 28.5;
          varyQuad(turfCol, pt(r0, c10, .01), pt(r0, m1, -.22), pt(r1, m1, -.22), pt(r1, c11, .01), [concWall, turfTint, turfTint, concWall], .03);
          varyQuad(turfCol, pt(r0, m1, -.22), pt(r0, m2, -.78), pt(r1, m2, -.78), pt(r1, m1, -.22), [turfTint, turfTint, turfTint, turfTint], .03);
          varyQuad(turfCol, pt(r0, m2, -.78), pt(r0, m3, -1.55), pt(r1, m3, -1.55), pt(r1, m2, -.78), [turfTint, concWall, concWall, turfTint], .03);
        } else {
          varyQuad(turfCol, pt(r0, c10, .01), pt(r0, side * verge, -.08), pt(r1, side * verge, -.08), pt(r1, c11, .01), [concWall, turfTint, turfTint, concWall], .03);
        }
      }
    }

    if (raceMode === 'circuit' && k % 2 === 0) {
      const ss = Math.min(start + 20, CIRCUIT_LENGTH), r = road(ss);
      if (Math.abs(r.curv) > .014) {
        const sideOut = -Math.sign(r.curv), dir = r.curv > 0 ? 'right' : 'left';
        const signMesh = scenicMesh('turn-sign-' + dir, c => turnSign(c, dir !== 'right'));
        signMesh.role = 'guide';
        signNodes.push(new Node(signMesh, trs(L(atRoad(ss, sideOut * 10.4, .08)), [1, 1, 1], [0, -r.h - PI / 2, 0])));
      }
    }

    // Metallic Galvanized W-Beam Steel Highway Guardrails + I-Beam Posts + Retro-Reflectors
    for (const side of [-1, 1]) {
      const railL = side * 8.1;
      const railPoints = y => Array.from({length: 11}, (_, i) => L(atRoad(stations[i].s, railL, y)));
      path(railCol, railPoints(.90), .068, '#d4dce6');
      path(railCol, railPoints(.74), .054, '#bac4d0');
      path(railCol, railPoints(.58), .058, '#cfd8e3');
      for (let j = 0; j <= 10; j += 2) {
        const p = L(atRoad(stations[j].s, railL, 0));
        bar(railCol, p, add(p, [0, .96, 0]), .072, '#98a3b0', .72);
        box(concreteCol, add(p, [0, .86, 0]), [.13, .12, .18], (j / 2) % 2 ? '#f0a628' : '#f4efe2', .015, [0, 0, 0], .85);
      }
    }

    // Preserve exact deterministic random consumption & roadside prop stream
    const entities = [], roadsideProps = [];
    function entity(kind, s, l) {
      if (roadDriving && ['coin', 'pad', 'ramp'].includes(kind)) return;
      if (raceMode === 'circuit' && s > CIRCUIT_LENGTH - 20) return;
      const mesh = kind === 'coin' ? coinMesh : kind === 'pad' ? padMesh : kind === 'ramp' ? rampMesh : kind === 'cone' ? coneMesh : obstacleMesh;
      if (roadDriving && (kind === 'cone' || kind === 'barrier')) {
        const roadsideL = (Math.sign(l) || 1) * 12, r = road(s), prop = new Node(mesh);
        prop.decorProp = true;
        prop.local = trs(L(atRoad(s, roadsideL, .08)), [1, 1, 1], [0, -r.h, Math.atan(r.slope)]);
        roadsideProps.push({kind, s, l: roadsideL, node: prop});
        return;
      }
      entities.push({kind, s, l, node: new Node(mesh), hit: false, width: kind === 'barrier' ? 1.5 : kind === 'cone' ? .85 : kind === 'coin' ? 1.12 : 1.9});
    }
    if (k >= 2) {
      const freeLane = Math.floor(rr() * 3), lanes = [-4.2, 0, 4.2];
      const chance = raceMode === 'circuit' ? (Math.abs(road(start + 22).curv) < .013 ? .42 : .12) : (k < 7 ? .55 : .85);
      if (rr() < chance) {
        const bad = (freeLane + 1 + Math.floor(rr() * 2)) % 3;
        entity(rr() < .75 ? 'cone' : 'barrier', start + 22, raceMode === 'circuit' ? (bad === 1 ? -5.5 : Math.sign(lanes[bad]) * 5.5) : lanes[bad]);
        if (raceMode === 'endless' && k > 10 && rr() < .28) entity('cone', start + 22, lanes[3 - freeLane - bad]);
      }
      for (let j = 0; j < 4; j++) entity('coin', start + 7 + j * 7, lanes[freeLane]);
      if (k % 4 === 0) entity('pad', start + 14, lanes[freeLane]);
      else if (k > 8 && k % 7 === 0) entity('ramp', start + 14, lanes[freeLane]);
    }

    if (k === 0) {
      const gs = 7.8, rg = road(gs);
      for (let j = 0; j < 14; j++) {
        const a = atRoad(gs, -6.5 + j * 1.0, .062);
        markCol.add(rounded(.75, .014, .88, .003), trs(L(a), [1, 1, 1], [0, -rg.h, 0]), j % 2 ? '#f0ece2' : '#232832', .12);
      }
    }

    const asphaltMesh = asphaltCol.finish();
    asphaltMesh.role = 'road';
    asphaltMesh.pbrRole = 'asphalt';
    asphaltMesh.sourceUvs = new Float32Array(asphaltUvs);
    asphaltMesh.roughness = .58;
    asphaltMesh.isCoastTrackChunk = (raceMode === 'circuit' && activeTrackId === 'coast-reborn');

    const concreteMesh = concreteCol.finish();
    concreteMesh.role = 'road';
    concreteMesh.pbrRole = 'concrete';
    concreteMesh.uvScale = [.32, .32];
    concreteMesh.roughness = .78;

    const railMesh = railCol.finish();
    railMesh.role = 'road';
    railMesh.pbrRole = 'caralloy';
    railMesh.roughness = .26;

    const turfMesh = turfCol.finish();
    turfMesh.role = 'road';
    turfMesh.pbrRole = 'turf';
    turfMesh.uvScale = [.20, .20];
    turfMesh.roughness = .88;

    const markMesh = markCol.finish();
    markMesh.role = 'road';
    markMesh.roughness = .62;

    const node = new Node(asphaltMesh, identity());
    node.staticOrigin = origin;
    node.add(new Node(concreteMesh));
    if (railMesh.sourceIndices.length) node.add(new Node(railMesh));
    if (turfMesh.sourceIndices.length) node.add(new Node(turfMesh));
    if (markMesh.sourceIndices.length) node.add(new Node(markMesh));

    if (k === 0) {
      const gs = 7.8, rg = road(gs);
      node.add(new Node(getTimingGantryMesh(), trs(L(atRoad(gs, 0, .02)), [1, 1, 1], [0, -rg.h - PI / 2, 0])));
    }

    for (const sign of signNodes) node.add(sign);
    const deco = decorateChunk(k, origin, rr);
    const tagArch = n => {
      const m = n?.mesh;
      if (m && m.coastStreet && !m._aaaNormalized) {
        // Desaturate pastel anime street.glb colors into realistic architectural concrete/limestone/slate tones
        const sd = m.sourceData;
        for (let i = 0; i < sd.length; i += 10) {
          const r = sd[i + 6], g = sd[i + 7], b = sd[i + 8];
          const lum = .299 * r + .587 * g + .114 * b;
          if (sd[i + 4] > .45 && sd[i + 1] > 3.2) {
            // Roof planes -> weathered dark slate
            sd[i + 6] = .14 + lum * .12; sd[i + 7] = .17 + lum * .13; sd[i + 8] = .22 + lum * .15;
          } else {
            sd[i + 6] = Math.min(.72, r * .18 + lum * .52 + .08);
            sd[i + 7] = Math.min(.70, g * .18 + lum * .50 + .07);
            sd[i + 8] = Math.min(.66, b * .18 + lum * .47 + .06);
          }
        }
        m.pbrRole = 'concrete';
        m.uvScale = [.22, .22];
        m._aaaNormalized = true;
        m.dispose?.();
      }
      if (n?.children) for (const ch of n.children) tagArch(ch);
    };
    tagArch(deco);
    node.add(deco);

    // Roadside Poly Haven CC0 photogrammetry basalt cliff escarpments (strictly oriented with +Z rock face pointing inward toward highway!)
    const cliffKit = getRoadsideCliffMeshes();
    if (cliffKit && raceMode === 'circuit' && activeTrackId === 'coast-reborn') {
      const midS = start + 20;
      const inHarborFront = midS >= 385 && midS <= 665;
      if (sceneryClear(midS, -25)) {
        const rc = road(midS);
        const yawIn = Math.atan2(rc.R[0], rc.R[2]) + ((k % 3) - 1) * .14;
        const cn = new Node(cliffKit[k % cliffKit.length], trs(L(atRoad(midS, -25.5 - (k % 2) * 2.0, -2.15)), [21 + (k % 2) * 3, 11.2 + (k % 3) * 2.4, 17 + (k % 2) * 3], [0, yawIn, 0]));
        cn.decorProp = true;
        node.add(cn);
      }
      if (!inHarborFront && k % 2 === 1 && sceneryClear(midS, 27)) {
        const rc = road(midS);
        const yawIn = Math.atan2(-rc.R[0], -rc.R[2]) + ((k % 3) - 1) * .12;
        const cn = new Node(cliffKit[(k + 1) % cliffKit.length], trs(L(atRoad(midS, 27.5, -2.35)), [20, 10.4 + (k % 3) * 2.0, 16], [0, yawIn, 0]));
        cn.decorProp = true;
        node.add(cn);
      }
    }

    for (const prop of roadsideProps) node.add(prop.node);
    return {k, origin, node, entities, roadsideProps};
  };

  let roadsideCliffMeshes = null;
  function getRoadsideCliffMeshes() {
    if (roadsideCliffMeshes) return roadsideCliffMeshes;
    const cFace = aaaMeshes?.coastal_cliff_01 || aaaMeshes?.rock_face_01;
    const cFace2 = aaaMeshes?.rock_cliff_02 || aaaMeshes?.rock_face_01;
    const cSolid = aaaMeshes?.rock_09;
    if (!cFace || !cFace2) return null;
    // Composite each scanned cliff face with a closed `rock_09` boulder backing mass while preserving 1:1 baked photogrammetry TEXCOORD_0 UVs!
    const buildBackedCliff = (front, backYaw, isTopBand) => {
      const col = new Collector(), uvs = [];
      appendDecodedMesh(col, front, trs([0, 0, .06], [1, 1, 1]), [1, 1, 1], uvs, [1.0, 1.0]);
      if (cSolid) {
        const beforeUv = uvs.length;
        appendDecodedMesh(col, cSolid, trs([0, -.02, -.22], [.94, .92, .82], [0, backYaw, 0]), [.88, .86, .84], uvs, [1.0, 1.0]);
        const vOff = isTopBand ? .512 : .012;
        for (let i = beforeUv; i < uvs.length; i += 2) {
          uvs[i] = .012 + clamp(uvs[i], 0, 1) * .976;
          uvs[i + 1] = vOff + clamp(uvs[i + 1], 0, 1) * .476;
        }
      }
      const m = col.finish();
      m.sourceUvs = new Float32Array(uvs);
      m.role = 'prop';
      m.pbrRole = 'cliff';
      m.uvScale = [1.0, 1.0];
      m.roughness = .78;
      return m;
    };
    roadsideCliffMeshes = [buildBackedCliff(cFace, .8, true), buildBackedCliff(cFace2, 2.4, false)];
    return roadsideCliffMeshes;
  }

  // 5. Alias-Free Pacific Ocean Mesh (`164 × 164` continuous sapphire-cobalt sea plane + per-pixel mipmapped multi-scale wave normal map — ZERO polygonal white/black Nyquist patchwork!)
  if (typeof floorMeshes !== 'undefined' && floorMeshes[0]) {
    const N = 164, seaData = [], seaIdx = [];
    const mapCoord = t => {
      const s = t * 2 - 1, a = Math.abs(s);
      return Math.sign(s) * (420 * a + 2180 * a * a * a);
    };
    const islandCx = 117, islandCz = 3;
    for (let iz = 0; iz <= N; iz++) {
      const z = mapCoord(iz / N);
      for (let ix = 0; ix <= N; ix++) {
        const x = mapCoord(ix / N);
        const distIsland = Math.hypot(x - islandCx, z - islandCz);
        const shallow = clamp(1 - (distIsland - 135) / 145, 0, 1);
        const deep = clamp((distIsland - 260) / 850, 0, 1);
        const r = mix(mix(.014, .036, shallow), .008, deep);
        const g = mix(mix(.078, .165, shallow), .046, deep);
        const b = mix(mix(.175, .255, shallow), .125, deep);
        seaData.push(x, .58, z, 0, 1, 0, r, g, b, .86);
      }
    }
    const stride = N + 1;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const a = iz * stride + ix, b = a + 1, c = a + stride, d = c + 1;
        seaIdx.push(a, c, b, b, c, d);
      }
    }
    const seaMesh = new Mesh(new Float32Array(seaData), new Uint16Array(seaIdx));
    seaMesh.role = 'sea';
    seaMesh.pbrRole = 'sea';
    seaMesh.uvScale = [.052, .052];
    seaMesh.roughness = .25;
    floorMeshes[0] = seaMesh;
  }

  let backdropRockMeshes = null;
  function getBackdropRockMeshes() {
    if (backdropRockMeshes) return backdropRockMeshes;
    if (!aaaMeshes?.rock_09 || !aaaMeshes?.rock_face_01) return null;
    const list = [
      [aaaMeshes.rock_09, false],
      [aaaMeshes.rock_face_01, false],
      [aaaMeshes.coastal_cliff_01 || aaaMeshes.rock_face_01, Boolean(aaaMeshes.coastal_cliff_01)],
      [aaaMeshes.rock_cliff_02 || aaaMeshes.rock_09, Boolean(aaaMeshes.rock_cliff_02)],
    ].map(([src, isBakedCliff]) => {
      const m = new Mesh(src.sourceData, src.sourceIndices);
      if (src.sourceUvs) {
        if (isBakedCliff) {
          m.sourceUvs = new Float32Array(src.sourceUvs);
        } else {
          const scaled = new Float32Array(src.sourceUvs.length);
          for (let i = 0; i < scaled.length; i++) scaled[i] = src.sourceUvs[i] * 4.2;
          m.sourceUvs = scaled;
        }
      }
      m.role = 'terrain';
      m.pbrRole = isBakedCliff ? 'cliff' : 'rock';
      m.uvScale = isBakedCliff ? [1.0, 1.0] : [7.2, 7.2];
      m.roughness = .76;
      return m;
    });
    backdropRockMeshes = list;
    return backdropRockMeshes;
  }

  // Separate distant sea stacks from the grass terrain mesh so they render as InstancedMesh batches with dedicated `cliff`/`rock` PBR maps!
  let pendingBackdropSpecs = [];
  if (typeof coastalBackdropIsland === 'function' && aaaMeshes?.rock_09 && aaaMeshes?.rock_face_01) {
    coastalBackdropIsland = function coastalBackdropAAA(_c, center) {
      pendingBackdropSpecs = [];
      // Grounded coastal sea-stack reef clusters near headlands (eliminates giant 140m floating ocean slabs!)
      const stacks = [
        [1.56, 305, 255, 48, 19, 36, 2],
        [1.86, 325, 272, 54, 22, 42, 3],
        [2.24, 312, 260, 44, 17, 34, 2],
        [2.68, 332, 278, 52, 21, 38, 3],
        [3.52, 318, 268, 46, 18, 35, 2],
        [3.96, 338, 282, 56, 23, 42, 3],
        [4.38, 310, 262, 42, 16, 32, 2],
        [4.74, 328, 274, 50, 20, 38, 3],
      ];
      for (const [a, rx, rz, w, h, d, v] of stacks) {
        if (Math.cos(a) < .35) {
          const cx = center[0] + Math.cos(a) * rx, cz = center[2] + Math.sin(a) * rz;
          pendingBackdropSpecs.push([v, cx, -3.1, cz, w, h, d, a + .48]);
          pendingBackdropSpecs.push([0, cx + Math.cos(a + .9) * (w * .45), -3.3, cz + Math.sin(a + .9) * (d * .45), w * .58, h * .48, d * .56, a - .35]);
          pendingBackdropSpecs.push([1, cx + Math.cos(a - .8) * (w * .42), -3.35, cz + Math.sin(a - .8) * (d * .42), w * .52, h * .44, d * .50, a + 1.1]);
        }
      }
    };
  }

  const origBuildLandscape = buildLandscape;
  buildLandscape = function buildAAALandscape() {
    pendingBackdropSpecs = [];
    const res = origBuildLandscape();
    if (landscapeNode?.mesh) {
      const spaceModel = typeof coastalSpaceEnabled === 'function' && coastalSpaceEnabled() ? coastalSpaceModel() : null;
      const d = landscapeNode.mesh.sourceData;
      for (let i = 0; i < d.length; i += 10) {
        const px = d[i], pz = d[i + 2];
        const macro = .5 + .22 * Math.sin(px * .031 + pz * .023) + .18 * Math.cos(pz * .041 - px * .019);
        const shade = .78 + clamp(macro, 0, 1) * .14;
        // Uniform neutral base tint — per-pixel Height-Winner Splatmap handles meadow/basalt transitions without 25m Delaunay polygon wedges
        d[i + 6] = shade * 1.02;
        d[i + 7] = shade * 1.00;
        d[i + 8] = shade * .95;
      }
      if (Array.isArray(landscapeNode.children)) {
        landscapeNode.children = landscapeNode.children.filter(ch => ch?.mesh?.role !== 'foam' && !ch?.mesh?.foamTexture);
      }
      const srcIdx = landscapeNode.mesh.sourceIndices;
      const keptIdx = [];
      for (let t = 0; t + 2 < srcIdx.length; t += 3) {
        const i0 = srcIdx[t] * 10, i1 = srcIdx[t + 1] * 10, i2 = srcIdx[t + 2] * 10;
        const y0 = d[i0 + 1], y1 = d[i1 + 1], y2 = d[i2 + 1];
        const mx = (d[i0] + d[i1] + d[i2]) / 3, mz = (d[i0 + 2] + d[i1 + 2] + d[i2 + 2]) / 3;
        const roadDist = spaceModel ? spaceModel.nearest(mx, mz).d : 99;
        // Strip ALL underwater coastalShoreLayers ribbons (`y <= -0.22`) and outer shoreline shelf polygons so seaMesh (`world y = -0.32`) has ZERO patchwork!
        const submergedRibbon = Math.max(y0, y1, y2) <= -.22 || (Math.min(y0, y1, y2) <= -.34 && roadDist > 18);
        if (!submergedRibbon) keptIdx.push(srcIdx[t], srcIdx[t + 1], srcIdx[t + 2]);
      }
      landscapeNode.mesh.sourceIndices = srcIdx instanceof Uint16Array ? new Uint16Array(keptIdx) : new Uint32Array(keptIdx);
      landscapeNode.mesh.count = keptIdx.length;
      landscapeNode.mesh.pbrRole = 'terrain-detail';
      landscapeNode.mesh.uvScale = [.16, .16];
      landscapeNode.mesh.roughness = .86;
      landscapeNode.mesh.dispose?.();

      const rockMeshes = getBackdropRockMeshes();
      if (rockMeshes) {
        for (const [v, x, y, z, w, h, dep, turn] of pendingBackdropSpecs) {
          const rn = new Node(rockMeshes[v % rockMeshes.length], trs([x, y, z], [w, h, dep], [0, turn, 0]));
          rn.shadow = true;
          landscapeNode.add(rn);
        }
        // Wrap the island's actual coastal rim & headland escarpments with continuous Poly Haven CC0 photogrammetry cliffs (ZERO loose boulders floating out in open bay water!)
        if (spaceModel && activeTrackId === 'coast-reborn') {
          for (let sPos = 40, idx = 0; sPos < CIRCUIT_LENGTH - 20; sPos += 42, idx++) {
            const lat = 26 + (idx % 3) * 3.5;
            if (!sceneryClear(sPos, lat)) continue;
            const rr = circuitRoad(sPos);
            const wx = rr.p[0] + rr.R[0] * lat, wz = rr.p[2] + rr.R[2] * lat;
            const yawOut = Math.atan2(rr.R[0], rr.R[2]) + ((idx % 3) - 1) * .16;
            const mIdx = 2 + (idx % 2);
            const cn = new Node(rockMeshes[mIdx % rockMeshes.length], trs([wx, -1.35, wz], [34 + (idx % 2) * 8, 9.5 + (idx % 3) * 2.8, 22 + (idx % 2) * 4], [0, yawOut, 0]));
            cn.shadow = true;
            landscapeNode.add(cn);
          }
          for (const [mIdx, sPos, lat, w, h, dep] of [[2, 455, -54, 48, 16, 24], [3, 525, -58, 42, 18, 24], [2, 595, -52, 46, 15, 22]]) {
            if (!sceneryClear(sPos, lat)) continue;
            const rr = circuitRoad(sPos);
            const wx = rr.p[0] + rr.R[0] * lat, wz = rr.p[2] + rr.R[2] * lat;
            const yawIn = Math.atan2(rr.R[0], rr.R[2]);
            const cn = new Node(rockMeshes[mIdx % rockMeshes.length], trs([wx, -.65, wz], [w, h, dep], [0, yawIn, 0]));
            cn.shadow = true;
            landscapeNode.add(cn);
          }
        }
      }
    }
    return res;
  };

  // Keep all 47 chunks of the closed 1876m coast-reborn circuit visible (eliminating Shot 4 mid-air road truncation!)
  if (typeof sceneFrame === 'function') {
    const origSceneFrame = sceneFrame;
    sceneFrame = function sceneFrameFullCoastLoop(t, dt) {
      const view = origSceneFrame(t, dt);
      if (raceMode === 'circuit' && activeTrackId === 'coast-reborn' && view?.origin) {
        const origin = view.origin;
        for (const ch of chunks.values()) {
          const dist = Math.abs(courseDelta(ch.k * 40, player.s));
          if (dist > 265) {
            ch.node.local[12] = ch.origin[0] - origin[0];
            ch.node.local[13] = ch.origin[1] - origin[1];
            ch.node.local[14] = ch.origin[2] - origin[2];
            ch.node.shadow = dist < 380;
            world.add(ch.node);
          } else {
            ch.node.shadow = true;
          }
        }
      }
      return view;
    };
  }

  // Flush initial toy chunks built before `aaa-coast-world.js` ran and rebuild with AAA assets
  for (const ch of chunks.values()) ch.node.mesh?.dispose?.();
  chunks.clear();
  courseCache.clear();
  loadedCourse = null;
  landscapeTrack = null;
  reset(false);
}
