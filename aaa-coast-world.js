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

  // 1. Rebuild Closed-Cockpit Mid-Engine GT Supercar
  (() => {
    const tintCyan = '#5ec2e6'; // Triggers `gg - r > .14 && b - r > .2` for player/AI/ghost clearcoat tinting
    const paintCol = new Collector();
    // Sculpted 17-station smooth-curve GT3 / mid-engine supercar bodywork with pronounced wheel-arch haunches
    addLoftedHull(paintCol, [
      {x: -1.62, ring: bodyRing(.31, .59, .73, .64, .75, .60, .00)},
      {x: -1.48, ring: bodyRing(.27, .63, .77, .71, .82, .66, .01)},
      {x: -1.24, ring: bodyRing(.24, .67, .80, .75, .88, .69, .04)},
      {x: -1.02, ring: bodyRing(.23, .70, .82, .77, .91, .70, .06)}, // Muscular rear wheel-arch haunch
      {x: -0.78, ring: bodyRing(.22, .67, .80, .75, .86, .66, .03)},
      {x: -0.46, ring: bodyRing(.21, .65, .79, .73, .81, .62, .00)},
      {x: -0.12, ring: bodyRing(.21, .64, .78, .72, .78, .60, .00)}, // Pinched mid-engine wasp waist
      {x:  0.24, ring: bodyRing(.21, .64, .77, .73, .80, .61, .00)},
      {x:  0.58, ring: bodyRing(.21, .65, .75, .74, .83, .63, .02)},
      {x:  0.86, ring: bodyRing(.22, .67, .74, .76, .88, .65, .05)},
      {x:  1.06, ring: bodyRing(.22, .66, .72, .76, .89, .64, .06)}, // Sculpted front fender arch crest
      {x:  1.26, ring: bodyRing(.22, .60, .66, .74, .84, .60, .03)},
      {x:  1.44, ring: bodyRing(.22, .52, .58, .69, .77, .54, .00)},
      {x:  1.58, ring: bodyRing(.23, .44, .49, .61, .68, .46, .00)},
      {x:  1.67, ring: bodyRing(.235, .37, .42, .50, .56, .37, .00)},
      {x:  1.72, ring: bodyRing(.24, .32, .36, .38, .43, .27, .00)}, // Low shark-nose aero tip
    ], tintCyan, .88);

    // Sculpted A-pillars, C-pillar flying buttresses, wing mirrors & dark wheel-well housings
    for (const side of [-1, 1]) {
      bar(paintCol, [.72, .73, side * .52], [.16, 1.035, side * .44], .036, tintCyan, .88);
      bar(paintCol, [.16, 1.035, side * .44], [-.44, 1.005, side * .42], .040, tintCyan, .88);
      bar(paintCol, [-.44, 1.005, side * .42], [-1.28, .78, side * .57], .048, tintCyan, .88);
      bar(paintCol, [.44, .71, side * .74], [.38, .81, side * .89], .019, '#1b2028', .38);
      box(paintCol, [.36, .82, side * .92], [.17, .062, .12], tintCyan, .026, [0, side * .16, 0], .88);
      for (const wx of [-1.02, 1.06]) {
        paintCol.add(CY, trs([wx, .41, side * .73], [.345, .24, .345], [PI / 2, 0, 0]), '#0d1016', .08);
      }
    }
    // Roof center aero spine & NACA snorkel scoop
    box(paintCol, [-.16, 1.03, 0], [.64, .036, .82], tintCyan, .016, [0, 0, -.03], .88);
    box(paintCol, [-.22, 1.06, 0], [.36, .048, .22], '#181e27', .014, [0, 0, -.04], .45);

    // Authentic GT automotive metallic liveries for AI rivals
    if (typeof rivalPaint !== 'undefined' && Array.isArray(rivalPaint)) {
      rivalPaint[0] = '#b81424'; // Rosso Corsa Metallic Crimson
      rivalPaint[1] = '#556170'; // Suzuka Gunmetal Titanium
      rivalPaint[2] = '#cc5b14'; // Papaya Metallic GT Amber
    }

    // Smoked Teardrop Panoramic Canopy Glass (dedicated dielectric `carglass` Physical BRDF for crisp sky Fresnel)
    const glassCol = new Collector();
    addLoftedHull(glassCol, [
      {x: -1.20, ring: bodyRing(.72, .77, .81, .32, .43, .30)},
      {x: -0.92, ring: bodyRing(.73, .83, .90, .40, .49, .36)},
      {x: -0.62, ring: bodyRing(.73, .89, .98, .46, .53, .40)},
      {x: -0.28, ring: bodyRing(.73, .92, 1.02, .49, .55, .42)},
      {x:  0.12, ring: bodyRing(.73, .93, 1.025, .50, .55, .42)},
      {x:  0.44, ring: bodyRing(.71, .85, .92, .50, .55, .43)},
      {x:  0.66, ring: bodyRing(.70, .77, .81, .48, .53, .40)},
      {x:  0.82, ring: bodyRing(.68, .72, .74, .44, .49, .36)},
    ], '#101d2c', .99);
    const glassMesh = glassCol.finish();
    glassMesh.paintable = false;
    glassMesh.pbrRole = 'carglass';
    glassMesh.roughness = .022;

    // Carbon-Fiber Aero Package (dedicated `carcarbon` Physical BRDF: Splitter, Skirts, Swan-Neck Wing, Diffuser, Titanium Exhausts)
    const carbonCol = new Collector();
    const cDark = '#181d24', cWeave = '#262e3a', cTi = '#9bb0c9', cTiBlue = '#4b6e9e';
    box(carbonCol, [1.58, .20, 0], [.36, .034, 1.64], cDark, .012, [0, 0, 0], .45);
    box(carbonCol, [1.66, .31, 0], [.10, .14, 1.12], '#0f1319', .02, [0, 0, 0], .25);
    for (const side of [-1, 1]) {
      box(carbonCol, [1.56, .28, side * .79], [.24, .13, .03], cWeave, .008, [.14, side * .18, 0], .45);
      box(carbonCol, [-.12, .20, side * .84], [1.86, .036, .14], cDark, .012, [0, 0, 0], .45);
      box(carbonCol, [-.68, .29, side * .87], [.24, .17, .026], cWeave, .008, [0, 0, 0], .45);
      box(carbonCol, [-.36, .54, side * .82], [.62, .24, .06], '#10141b', .02, [0, side * -.08, 0], .25);
      bar(carbonCol, [-1.24, .77, side * .42], [-1.42, 1.11, side * .42], .028, cDark, .45);
      bar(carbonCol, [-1.42, 1.11, side * .42], [-1.48, 1.07, side * .42], .024, cDark, .45);
      box(carbonCol, [-1.46, 1.04, side * .84], [.38, .22, .026], cWeave, .008, [0, 0, -.05], .50);
    }
    box(carbonCol, [-1.46, 1.07, 0], [.30, .036, 1.70], cWeave, .012, [0, 0, .09], .55);
    box(carbonCol, [-1.58, 1.095, 0], [.035, .032, 1.66], cDark, .006, [0, 0, 0], .45);
    box(carbonCol, [-1.59, .54, 0], [.06, .22, 1.38], '#0e1218', .02, [0, 0, 0], .25);
    box(carbonCol, [-1.56, .26, 0], [.26, .15, 1.46], cDark, .02, [0, 0, .08], .40);
    for (let f = -2; f <= 2; f++) {
      box(carbonCol, [-1.59, .25, f * .26], [.24, .16, .024], cWeave, .005, [0, 0, 0], .45);
    }
    for (let k = 0; k < 4; k++) {
      box(carbonCol, [-.62 - k * .15, .89 - k * .032, 0], [.08, .022, .62], cDark, .006, [0, 0, -.12], .40);
    }
    for (const side of [-1, 1]) {
      carbonCol.add(CY, trs([-1.63, .38, side * .36], [.076, .14, .076], [0, 0, PI / 2]), cTi, .82);
      carbonCol.add(torus(.072, .014, 20, 6), trs([-1.69, .38, side * .36], [1, 1, 1], [0, PI / 2, 0]), cTiBlue, .88);
      carbonCol.add(CY, trs([-1.695, .38, side * .36], [.056, .02, .056], [0, 0, PI / 2]), '#0b0d12', .1);
    }
    const carbonMesh = carbonCol.finish();
    carbonMesh.paintable = false;
    carbonMesh.pbrRole = 'carcarbon';
    carbonMesh.roughness = .28;

    // Integrated ruby tail-light housing & warm projector headlamp optics
    box(paintCol, [-1.608, .635, 0], [.026, .042, 1.36], '#d41934', .01, [0, 0, 0], .92);
    box(paintCol, [-1.615, .635, 0], [.018, .022, 1.30], '#ff4a60', .006, [0, 0, 0], .98);
    for (const side of [-1, 1]) {
      box(paintCol, [-1.605, .635, side * .56], [.030, .066, .28], '#eb213e', .012, [0, 0, 0], .95);
      box(paintCol, [1.59, .49, side * .56], [.12, .046, .28], '#fff3d6', .01, [0, side * -.28, -.12], .95);
    }

    const supercarMesh = paintCol.finish();
    supercarMesh.paintable = true;
    supercarMesh.pbrRole = 'carpaint';
    supercarMesh.roughness = .15;
    bodyNode.mesh = supercarMesh;
    bodyNode.children = bodyNode.children.filter(c => c.role === 'tail-lamp');
    // Attach smoked glass & carbon aero directly to `car` (keeping `bodyNode.children` untouched for capture-mode invariants)
    const syncedCarNodes = [];
    const glassNode = car.add(new Node(glassMesh));
    glassNode.role = 'gt-glass';
    syncedCarNodes.push(glassNode);
    const carbonNode = car.add(new Node(carbonMesh));
    carbonNode.role = 'gt-carbon';
    syncedCarNodes.push(carbonNode);

    // In live interactive play (`!captureRuntime.active`), add self-luminous unlit LED light-bar glow synced to bodyNode
    let ledMeshRef = null;
    if (!(typeof captureRuntime !== 'undefined' && captureRuntime?.active)) {
      const ledCol = new Collector();
      box(ledCol, [-1.619, .635, 0], [.018, .024, 1.30], '#ff3850', .005, [0, 0, 0], .98);
      for (const side of [-1, 1]) {
        box(ledCol, [1.624, .47, side * .58], [.088, .022, .25], '#fffaf0', .004, [0, side * -.28, -.12], .99);
      }
      ledMeshRef = ledCol.finish();
      ledMeshRef.unlit = true;
      ledMeshRef.paintable = false;
      const playerLed = car.add(new Node(ledMeshRef));
      playerLed.shadow = false;
      playerLed.role = 'gt-led';
      syncedCarNodes.push(playerLed);
    }
    const syncPlayerExtras = () => { for (const n of syncedCarNodes) n.local = bodyNode.local; };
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
    };
    const syncCloneExtras = rootNode => {
      const chassis = rootNode?.children?.[0];
      if (chassis && rootNode?.children) {
        for (const ch of rootNode.children) {
          if (ch.mesh === glassMesh || ch.mesh === carbonMesh || (ledMeshRef && ch.mesh === ledMeshRef)) {
            if (ch.mesh === ledMeshRef) ch.shadow = false;
            ch.local = chassis.local;
          }
        }
      }
    };
    const origArticulate = articulateRivalPose;
    articulateRivalPose = function articulateAAARival(bot, rr, safeDt) {
      origArticulate(bot, rr, safeDt);
      syncCloneExtras(bot.node);
    };
    if (typeof renderRaceFeatures === 'function') {
      const origRenderRaceFeatures = renderRaceFeatures;
      renderRaceFeatures = function renderAAARaceFeatures(origin, dt) {
        origRenderRaceFeatures(origin, dt);
        for (const bot of raceBots) syncCloneExtras(bot.node);
        if (ghostNode) syncCloneExtras(ghostNode);
      };
    }

    // Zero-triangle headNode anchor: completely eliminates chibi sphere head while preserving matrix math
    const emptyHead = new Collector().finish();
    headNode.mesh = emptyHead;
    headNode.shadow = false;

    // 10-Spoke Forged Alloy GT Wheels + Ventilated Steel Rotors + Gold Brake Calipers (outer face unobstructed!)
    for (const w of tires) {
      const side = Math.sign(w.z) || 1;
      const wc = new Collector();
      // Wide low-profile performance tire carcass & recessed inner drum (half-width 0.075 so spokes sit proudly outside!)
      wc.add(torus(.305, .106, 36, 14), I, '#181c22', .14);
      wc.add(CY, trs([0, 0, -side * .018], [.295, .15, .295], [PI / 2, 0, 0]), '#14181e', .12);
      // Outer forged champagne-silver alloy rim barrel & machined lip (proud at z = side * 0.106)
      wc.add(torus(.242, .022, 32, 8), translation(0, 0, side * .104), '#dce4ee', .88);
      wc.add(CY, trs([0, 0, side * .062], [.228, .022, .228], [PI / 2, 0, 0]), '#272e3a', .45);
      // Inner ventilated steel brake rotor & gold 6-piston caliper
      wc.add(CY, trs([0, 0, side * .076], [.192, .020, .192], [PI / 2, 0, 0]), '#95a1b0', .72);
      box(wc, [-.12, .06, side * .088], [.078, .135, .042], '#e6a82e', .012, [0, 0, .42], .72);
      // 10-spoke forged Y-split alloy spokes + anodized center-lock nut
      for (let j = 0; j < 10; j++) {
        const a = j * TAU / 10 + (j % 2 ? .07 : -.07);
        bar(wc, [Math.cos(a) * .048, Math.sin(a) * .048, side * .102], [Math.cos(a) * .238, Math.sin(a) * .238, side * .110], .015, '#d6dfe9', .88);
      }
      wc.add(CY, trs([0, 0, side * .108], [.050, .024, .050], [PI / 2, 0, 0]), '#1d232d', .55);
      wc.add(torus(.036, .010, 16, 6), translation(0, 0, side * .120), '#e04236', .78);
      const wheelMesh = wc.finish();
      wheelMesh.pbrRole = 'caralloy';
      wheelMesh.roughness = .20;
      w.n.mesh = wheelMesh;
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
      addOrganicFoliageVolume(c, [cx, cy, cz], rx * .92, ry * .84, rz * .90, yawAngle, '#162819', colMain, colTop);
      for (let i = 0; i < 3; i++) {
        const a = yawAngle + i * (TAU / 3) + .45;
        addOrganicFoliageVolume(
          c,
          [cx + Math.cos(a) * rx * .46, cy - ry * .08 + (i % 2) * ry * .16, cz + Math.sin(a) * rz * .46],
          rx * .56, ry * .62, rz * .54, a + .6, '#152518', colMain, colTop
        );
      }
    }

    function buildCoastalBlackPine(c, variant = 0) {
      const barkDark = '#3b2f27', barkMid = '#4c3d33';
      const needleDeep = '#1f3623', needleMid = '#2b472d', needleSun = '#3b5c36';
      const lean = variant === 0 ? -.38 : variant === 1 ? .48 : -.22;
      // Gnarled wind-swept multi-segment coastal black pine trunk
      bar(c, [0, 0, 0], [lean * .35, 1.45, .08], .24, barkDark, .04);
      bar(c, [lean * .35, 1.40, .08], [lean * .85, 2.85, -.06], .18, barkMid, .04);
      bar(c, [lean * .85, 2.80, -.06], [lean * 1.15, 4.25, .04], .125, barkMid, .04);
      const limbs = variant % 2 === 0
        ? [
            [[lean * .55, 2.15, 0], [-1.45, 3.05, .42], 1.55, .64, 1.38],
            [[lean * .72, 2.55, -.04], [1.35, 3.35, -.38], 1.48, .62, 1.32],
            [[lean * .95, 3.25, .02], [-.75, 4.05, -.85], 1.42, .58, 1.28],
            [[lean * 1.05, 3.55, .02], [.88, 4.22, .78], 1.35, .56, 1.24],
            [[lean * 1.15, 4.20, .04], [lean * 1.10, 4.82, .02], 1.72, .68, 1.54],
          ]
        : [
            [[lean * .48, 2.05, .05], [1.52, 2.95, .36], 1.58, .62, 1.40],
            [[lean * .68, 2.48, -.05], [-1.32, 3.28, -.44], 1.45, .60, 1.30],
            [[lean * .92, 3.18, 0], [.72, 3.98, -.88], 1.38, .58, 1.25],
            [[lean * 1.02, 3.52, .04], [-.84, 4.18, .82], 1.34, .55, 1.22],
            [[lean * 1.15, 4.18, .04], [lean * 1.18, 4.78, -.02], 1.68, .66, 1.50],
          ];
      for (let i = 0; i < limbs.length; i++) {
        const [p0, p1, rx, ry, rz] = limbs[i];
        bar(c, p0, p1, .085 - i * .008, barkMid, .03);
        addPinePad(c, [p1[0], p1[1] + .12, p1[2]], rx, ry, rz, i * 1.15 + variant, i % 2 ? needleDeep : needleMid, needleSun);
      }
    }

    function buildRidgeCypressPine(c) {
      bar(c, [0, 0, 0], [.05, 2.4, 0], .19, '#3e3129', .03);
      bar(c, [.05, 2.35, 0], [.08, 4.9, 0], .11, '#4b3c32', .03);
      for (let tier = 0; tier < 5; tier++) {
        const y = 1.65 + tier * .78;
        const rad = 1.85 - tier * .26;
        addPinePad(c, [.05 + (tier % 2 ? .08 : -.06), y, 0], rad, .68 - tier * .05, rad * .92, tier * .95, tier < 2 ? '#1d3322' : '#28452b', '#385934');
      }
    }

    function buildCoastalShrub(c) {
      addOrganicFoliageVolume(c, [0, .34, 0], .72, .38, .66, .2, '#1b2d1b', '#2f4928', '#486638');
      addOrganicFoliageVolume(c, [-.36, .26, .22], .48, .28, .44, 1.4, '#182819', '#2b4425', '#425e33');
      addOrganicFoliageVolume(c, [.38, .25, -.18], .52, .30, .46, 2.7, '#182819', '#324d2b', '#4d6b3c');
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
      const plaster = ['#dcd7ce', '#cfc9be', '#e2ddd4', '#c8c3b8'][index % 4];
      const cedar = ['#6b4c35', '#5a4230', '#78563c', '#4e3b2d'][index % 4];
      const slate = '#2f3844', glass = '#1a2836';
      box(c, [0, .16, 0], [6.5, .32, 5.2], '#8c8982', .02);
      box(c, [0, 2.75, 0], [6.0, 5.2, 4.8], plaster, .05);
      // Overhanging dark architectural eaves & pitched slate roof
      roof(c, 6.8, 5.9, 5.32, slate);
      // Horizontal cedar balcony & louver band
      box(c, [0, 2.72, 2.48], [6.16, .34, .28], cedar, .03);
      for (const side of [-1, 1]) {
        for (const x of [-1.9, 0, 1.9]) {
          for (const y of [1.45, 3.92]) {
            box(c, [x, y, side * 2.42], [1.24, 1.36, .06], '#3a434e', .02);
            box(c, [x, y, side * 2.455], [1.08, 1.20, .03], glass, .01, [0, 0, 0], .78);
          }
        }
      }
      box(c, [0, 1.08, 2.48], [1.06, 2.10, .10], cedar, .02);
      for (const side of [-1, 1]) {
        box(c, [side * 2.62, .38, 2.86], [.68, .72, .68], '#7d7a73', .03);
        for (let b = 0; b < 5; b++) {
          const a = b * TAU / 5;
          cone(c, [side * 2.62 + Math.cos(a) * .12, .94, 2.86 + Math.sin(a) * .12], [.22, .48, .20], b % 2 ? '#334d2b' : '#466336', [Math.sin(a) * .2, a, -Math.cos(a) * .2], false);
        }
      }
    }

    function buildSeasideCafe(c, index = 0) {
      const awning = ['#9e3b2e', '#2d5368', '#526145'][index % 3];
      box(c, [0, .14, 0], [7.3, .28, 5.1], '#88857e', .02);
      box(c, [0, 2.08, 0], [7.0, 3.95, 4.8], '#d8d2c7', .05);
      roof(c, 7.75, 5.85, 4.05, '#323c48');
      for (const x of [-2.05, 0, 2.05]) {
        box(c, [x, 1.42, 2.44], [1.82, 2.18, .06], '#3c454f', .02);
        box(c, [x, 1.45, 2.48], [1.58, 1.94, .03], '#1b2a38', .01, [0, 0, 0], .80);
      }
      box(c, [0, 2.98, 2.66], [7.35, .44, .56], '#4a382b', .03);
      for (let j = 0; j < 12; j++) {
        box(c, [-3.35 + j * .61, 2.64, 2.98], [.59, .18, 1.12], j % 2 ? '#eae3d5' : awning, .02, [.14, 0, 0]);
      }
      for (const side of [-1, 1]) bar(c, [side * 3.3, 0, 3.35], [side * 3.3, 2.58, 3.35], .05, '#3b434d');
    }

    function buildCoastalPalm(c) {
      const trunkCols = ['#5c4738', '#6b5341', '#785e4a', '#634c3c'];
      const pts = [[0, 0, 0], [.10, 1.35, .02], [.24, 2.72, .03], [.39, 4.02, .01], [.52, 5.18, 0]];
      for (let s = 0; s < 4; s++) {
        bar(c, pts[s], pts[s + 1], .23 - s * .026, trunkCols[s], .04);
      }
      cone(c, [.52, 5.14, 0], [.44, .46, .44], '#4b3b2c', [0, .3, 0], false);
      const frondCols = ['#2f5a33', '#3d6e3d', '#4c7c44'];
      for (let i = 0; i < 10; i++) {
        const a = i * TAU / 10 + (i % 2) * .12, ca = Math.cos(a), sa = Math.sin(a);
        const col = frondCols[i % 3];
        box(c, [.52 + ca * .86, 5.26, sa * .86], [1.72, .065, .44], col, .02, [0, a, -.12]);
        box(c, [.52 + ca * 2.02, 4.94, sa * 2.02], [1.38, .052, .34], col, .015, [0, a, -.46]);
        cone(c, [.52 + ca * 2.72, 4.58, sa * 2.72], [.72, .12, .22], '#355f36', [sa * .55, a + PI / 2, -ca * .55], false);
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
      cone(c, [0, 5.25, 0], [.14, .18, .14], '#aeb8c4', [0, 0, 0], false);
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
      const col = new Collector();
      fn(col);
      const m = col.finish();
      m.role = role;
      Object.assign(m, extra);
      scenicCache.set(key, m);
      return m;
    }

    registerMesh('cherry0', c => buildCoastalBlackPine(c, 0), 'prop', {roughness: .84});
    registerMesh('cherry1', c => buildCoastalBlackPine(c, 1), 'prop', {roughness: .84});
    registerMesh('cherry2', c => buildCoastalBlackPine(c, 2), 'prop', {roughness: .84});
    registerMesh('pine', c => buildRidgeCypressPine(c), 'prop', {roughness: .84});
    registerMesh('palm', c => buildCoastalPalm(c), 'prop', {roughness: .82});
    registerMesh('coast-shrub', c => buildCoastalShrub(c), 'prop', {smallDecor: true, roughness: .86});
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
      const facade = ['#d8d3c9', '#cbc5ba', '#dfd9cf'][styleIdx % 3];
      const timber = ['#5c4330', '#4b3829', '#684c37'][styleIdx % 3];
      const mullion = '#2a333e', glass = '#142230', roofSlate = '#262f3a';
      box(c, [0, .24, 0], [w + .32, .48, d + .22], '#85827b', .04);
      box(c, [0, h / 2, 0], [w, h, d], facade, .06);
      for (const x of [-w / 2 + .32, 0, w / 2 - .32]) {
        box(c, [x, h / 2, d / 2 + .03], [.38, h - .24, .16], '#9c978e', .03);
      }
      box(c, [0, 3.12, d / 2 + .06], [w + .12, .28, .24], timber, .03);
      box(c, [0, h - .22, d / 2 + .05], [w + .16, .28, .22], mullion, .03);
      const z = d / 2 + .08;
      const addGlazing = (x, y, ww, hh) => {
        box(c, [x, y, z], [ww + .22, hh + .22, .12], mullion, .02);
        box(c, [x, y, z + .05], [ww, hh, .04], glass, .01, [0, 0, 0], .86);
        box(c, [x, y, z + .075], [.04, hh, .02], mullion, .005);
      };
      addGlazing(0, 1.48, 1.85, 2.55);
      addGlazing(-3.85, 1.68, 2.45, 2.20);
      addGlazing(3.85, 1.68, 2.45, 2.20);
      if (floors > 1) {
        for (const x of [-3.85, 0, 3.85]) addGlazing(x, 5.35, 2.45, 1.85);
        box(c, [0, 4.18, z + .14], [w - .8, .12, .42], '#37414d', .02);
      }
      roof(c, w + 1.0, d + 1.05, h, roofSlate);
      box(c, [-2.8, h + 1.32, -.8], [1.1, .78, 1.1], '#6d747c', .03);
      box(c, [2.6, h + 1.38, -1.0], [1.4, .68, 1.5], '#7c828a', .03);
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

    // Tag coastal basalt boulders: neutralize mossy green secondary sub-meshes & weld smooth rock normals
    for (const rk of ['coast-rock-a', 'coast-rock-b']) {
      const m = scenicProp(rk);
      const d = m.sourceData;
      const nAcc = new Map();
      const vKey = i => `${Math.round(d[i] * 200)},${Math.round(d[i + 1] * 200)},${Math.round(d[i + 2] * 200)}`;
      for (let i = 0; i < d.length; i += 10) {
        const k = vKey(i);
        const cur = nAcc.get(k) || [0, 0, 0];
        cur[0] += d[i + 3]; cur[1] += d[i + 4]; cur[2] += d[i + 5];
        nAcc.set(k, cur);
        const lum = .299 * d[i + 6] + .587 * d[i + 7] + .114 * d[i + 8];
        const base = Math.min(.96, Math.max(.52, lum * 1.32 + .14));
        d[i + 6] = base * 1.02;
        d[i + 7] = base * .99;
        d[i + 8] = base * .95;
      }
      for (let i = 0; i < d.length; i += 10) {
        const av = nAcc.get(vKey(i));
        const l = Math.hypot(av[0], av[1], av[2]) || 1;
        d[i + 3] = av[0] / l; d[i + 4] = av[1] / l; d[i + 5] = av[2] / l;
      }
      m.pbrRole = 'rock';
      m.uvScale = [.26, .26];
      m.roughness = .74;
      m.dispose?.();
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

  // 3. 4-Chord Aluminum Box-Truss Motorsport Timing Gantry (replaces purple pipe + floating balls at s = 0)
  let gantryMeshCache = null;
  function getTimingGantryMesh() {
    if (gantryMeshCache) return gantryMeshCache;
    const c = new Collector();
    const alum = '#cdd6e0', darkSteel = '#222a34', bannerBg = '#121720', accent = '#c93526', ledGold = '#ffe094';
    for (const side of [-1, 1]) {
      const x = side * 8.05;
      // Heavy chamfered concrete crash plinth
      box(c, [x, .36, 0], [1.06, .72, 1.48], '#8a877f', .04);
      box(c, [x, .76, 0], [.88, .12, 1.28], '#2a323d', .02);
      // 4-chord square space-frame tower (dx = ±0.26, dz = ±0.38) + 3D Warren diagonal bracing
      for (const dx of [-.26, .26]) for (const dz of [-.38, .38]) {
        bar(c, [x + dx, .80, dz], [x + dx, 5.75, dz], .058, alum, .78);
      }
      for (let h = .85; h < 5.25; h += .74) {
        for (const dx of [-.26, .26]) {
          bar(c, [x + dx, h, -.38], [x + dx, h, .38], .034, alum, .72);
          bar(c, [x + dx, h, -.38], [x + dx, h + .74, .38], .028, darkSteel, .52);
        }
        for (const dz of [-.38, .38]) {
          bar(c, [x - .26, h, dz], [x + .26, h, dz], .034, alum, .72);
          bar(c, [x - .26, h, dz], [x + .26, h + .74, dz], .028, darkSteel, .52);
        }
      }
    }
    // 4-chord overhead box-truss span across 16.6m track width
    for (const y of [4.86, 5.68]) for (const z of [-.42, .42]) {
      bar(c, [-8.35, y, z], [8.35, y, z], .056, alum, .80);
    }
    for (let x = -7.8; x <= 7.8; x += 1.2) {
      for (const z of [-.42, .42]) {
        bar(c, [x, 4.86, z], [x, 5.68, z], .034, alum, .72);
        if (x + 1.2 <= 7.85) bar(c, [x, 4.86, z], [x + 1.2, 5.68, z], .028, darkSteel, .55);
      }
      for (const y of [4.86, 5.68]) {
        bar(c, [x, y, -.42], [x, y, .42], .032, alum, .72);
      }
    }
    // Cantilevered carbon motorsport timing board + crimson top blade + 5 dual-lens start-light pods
    box(c, [0, 5.26, .46], [12.4, .88, .18], bannerBg, .03, [0, 0, 0], .42);
    box(c, [0, 5.26, -.46], [12.4, .88, .14], bannerBg, .03, [0, 0, 0], .42);
    box(c, [0, 5.73, 0], [12.8, .09, 1.12], accent, .02, [0, 0, 0], .55);
    for (const side of [-1, 1]) box(c, [side * 6.28, 5.26, 0], [.18, .92, 1.10], accent, .02, [0, 0, 0], .52);
    for (let j = -2; j <= 2; j++) {
      box(c, [j * 2.15, 5.22, .57], [.82, .38, .06], '#1b2330', .015);
      box(c, [j * 2.15 - .18, 5.22, .61], [.22, .16, .025], j === 0 ? '#4be39c' : '#ff3b30', .006, [0, 0, 0], .95);
      box(c, [j * 2.15 + .18, 5.22, .61], [.22, .16, .025], ledGold, .006, [0, 0, 0], .95);
    }
    gantryMeshCache = c.finish();
    gantryMeshCache.role = 'prop';
    gantryMeshCache.pbrRole = 'caralloy';
    gantryMeshCache.roughness = .24;
    return gantryMeshCache;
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

    const asphaltWhite = color('#eef1f6');
    const drainConcrete = color('#8b9098');
    const kerbRed = color('#c43927'), kerbWhite = color('#eee9df');
    const concWall = color('#aba79f');
    const turfTint = color('#c6cbb4');
    const noise = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
    const wearAt = (s, l) => {
      const lanePolish = Math.exp(-(((Math.abs(l) - 2.35) / 1.35) ** 2)) * .11;
      return clamp(.96 - lanePolish + noise(s * .091, l * 1.37) * .022, .80, 1.03);
    };
    const pt = (r, l, y) => L(add(add(r.p, mul(r.R, l)), [0, y, 0]));
    const signNodes = [];

    for (let j = 0; j < 10; j++) {
      const a0 = stations[j], a1 = stations[j + 1], r0 = a0.r, r1 = a1.r;
      const lats = [-7, -5.25, -3.5, -1.75, 0, 1.75, 3.5, 5.25, 7];
      const v0 = a0.s * .26, v1 = a1.s * .26;
      for (let i = 0; i < lats.length - 1; i++) {
        const l0 = lats[i], l1 = lats[i + 1];
        const f0 = wearAt(a0.s, l0), f1 = wearAt(a0.s, l1), f2 = wearAt(a1.s, l1), f3 = wearAt(a1.s, l0);
        const u0 = (l0 + 7) / 3.5, u1 = (l1 + 7) / 3.5;
        varyQuadUv(
          asphaltCol, asphaltUvs,
          pt(r0, l0, .05), pt(r0, l1, .05), pt(r1, l1, .05), pt(r1, l0, .05),
          [asphaltWhite.map(v => v * f0), asphaltWhite.map(v => v * f1), asphaltWhite.map(v => v * f2), asphaltWhite.map(v => v * f3)],
          [u0, v0], [u1, v0], [u1, v1], [u0, v1], .18
        );
      }
      for (const side of [-1, 1]) {
        const e0 = side * 6.66, e1 = side * 6.84;
        quad(markCol, pt(r0, e0, .056), pt(r0, e1, .056), pt(r1, e1, .056), pt(r1, e0, .056), '#eae4d7');
      }
      if (j % 3 === 0) {
        for (const l of [-2.33, 2.33]) {
          const p = atRoad(Math.min(a0.s + 1.5, CIRCUIT_LENGTH), l, .058);
          markCol.add(rounded(3.8, .016, .16, .008), trs(L(p), [1, 1, 1], [0, -r0.h, Math.atan(r0.slope)]), '#ece5d6', .10);
        }
      }

      const verge = raceMode === 'circuit' ? 11 : 64;
      for (const side of [-1, 1]) {
        const inner0 = Math.sign(r0.curv) === side, inner1 = Math.sign(r1.curv) === side;
        const d0 = side * 7.02, d1 = side * 7.7, c10 = side * (7.7 + (inner0 ? .34 : .26)), c11 = side * (7.7 + (inner1 ? .34 : .26));
        const h0 = inner0 ? .13 : .095, h1 = inner1 ? .13 : .095;
        varyQuad(concreteCol, pt(r0, d0, .045), pt(r0, d1, .035), pt(r1, d1, .035), pt(r1, d0, .045), [drainConcrete, drainConcrete, drainConcrete, drainConcrete], .05);
        varyQuad(concreteCol, pt(r0, d1, .035), pt(r0, d1, h0), pt(r1, d1, h1), pt(r1, d1, .035), [drainConcrete, drainConcrete, drainConcrete, drainConcrete], .08);
        const cc = (j % 2) ? kerbRed : kerbWhite, edge = cc.map(v => v * .76);
        varyQuad(concreteCol, pt(r0, d1, h0), pt(r0, c10, h0), pt(r1, c11, h1), pt(r1, d1, h1), [cc, cc, cc, cc], .18);
        varyQuad(concreteCol, pt(r0, c10, h0), pt(r0, c10, 0), pt(r1, c11, 0), pt(r1, c11, h1), [edge, edge, edge, edge], .10);
        varyQuad(turfCol, pt(r0, c10, .01), pt(r0, side * verge, -.08), pt(r1, side * verge, -.08), pt(r1, c11, .01), [concWall, turfTint, turfTint, concWall], .04);
      }
      if (raceMode === 'circuit') {
        for (const side of [-1, 1]) {
          quad(concreteCol, pt(r0, side * 11, .02), pt(r0, side * 11, -1.25 - r0.p[1]), pt(r1, side * 11, -1.25 - r1.p[1]), pt(r1, side * 11, .02), '#aba69e');
          if (sceneryClear(a0.s + 2, side * 20)) {
            varyQuad(turfCol, pt(r0, side * 11, -.12), pt(r0, side * 28, -.12), pt(r1, side * 28, -.12), pt(r1, side * 11, -.12), [turfTint, turfTint, turfTint, turfTint], .03);
            quad(concreteCol, pt(r0, side * 28, -.12), pt(r0, side * 28, -1.25 - r0.p[1]), pt(r1, side * 28, -1.25 - r1.p[1]), pt(r1, side * 28, -.12), '#9e9a92');
          }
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
      const r = road(0);
      for (let j = 0; j < 14; j++) {
        const a = atRoad(0, -6.5 + j * 1.0, .062);
        markCol.add(rounded(.75, .014, .88, .003), trs(L(a), [1, 1, 1], [0, -r.h, 0]), j % 2 ? '#f0ece2' : '#232832', .12);
      }
    }

    const asphaltMesh = asphaltCol.finish();
    asphaltMesh.role = 'road';
    asphaltMesh.pbrRole = 'asphalt';
    asphaltMesh.sourceUvs = new Float32Array(asphaltUvs);
    asphaltMesh.roughness = .58;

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
      const r0 = road(0);
      node.add(new Node(getTimingGantryMesh(), trs(L(atRoad(0, 0, .02)), [1, 1, 1], [0, -r0.h - PI / 2, 0])));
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
            sd[i + 6] = .22 + lum * .16; sd[i + 7] = .25 + lum * .17; sd[i + 8] = .30 + lum * .18;
          } else {
            sd[i + 6] = Math.min(1, r * .22 + lum * .74 + .06);
            sd[i + 7] = Math.min(1, g * .22 + lum * .72 + .05);
            sd[i + 8] = Math.min(1, b * .22 + lum * .68 + .04);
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
    for (const prop of roadsideProps) node.add(prop.node);
    return {k, origin, node, entities, roadsideProps};
  };

  // 5. Horizon-Spanning Pacific Ocean (`3800m × 3800m`) & PBR Coastal Headland Terrain
  if (typeof floorMeshes !== 'undefined' && floorMeshes[0]) {
    const seaMesh = new Collector().add(rounded(3800, .16, 3800, .04), I, '#123d56', .94).finish();
    seaMesh.role = 'sea';
    seaMesh.pbrRole = 'sea';
    seaMesh.uvScale = [.015, .015];
    seaMesh.roughness = .075;
    floorMeshes[0] = seaMesh;
  }

  const origBuildLandscape = buildLandscape;
  buildLandscape = function buildAAALandscape() {
    const res = origBuildLandscape();
    if (landscapeNode?.mesh) {
      const d = landscapeNode.mesh.sourceData;
      const b = circuitBounds, cx = (b.minX + b.maxX) * .5, cz = (b.minZ + b.maxZ) * .5;
      for (let i = 0; i < d.length; i += 10) {
        const px = d[i], py = d[i + 1], pz = d[i + 2];
        const ny = d[i + 4];
        const r = d[i + 6], g = d[i + 7], bl = d[i + 8];
        const lum = .299 * r + .587 * g + .114 * bl;
        const distCenter = Math.hypot(px - cx, pz - cz);
        if (distCenter > 225) {
          // Distant sea stacks & headlands -> dark volcanic basalt cliff slate (eliminates flat blue-green blocks)
          d[i + 6] = .34 + lum * .28;
          d[i + 7] = .35 + lum * .28;
          d[i + 8] = .37 + lum * .29;
        } else if (py < -.42) {
          // Shoreline wet sand & shallow turquoise water bands -> preserve natural coastal sand/water transitions
          d[i + 6] = Math.min(1, r * .68 + lum * .32);
          d[i + 7] = Math.min(1, g * .68 + lum * .32);
          d[i + 8] = Math.min(1, bl * .68 + lum * .32);
        } else if (ny < .86) {
          // Steep island cliff slopes -> weathered sandstone & basalt rock strata
          d[i + 6] = .54 + lum * .26;
          d[i + 7] = .52 + lum * .25;
          d[i + 8] = .48 + lum * .24;
        } else {
          // Inland coastal meadows -> sun-bleached olive-fescue modulation over Nano Banana turf PBR map
          d[i + 6] = Math.min(1, r * .30 + lum * .66 + .08);
          d[i + 7] = Math.min(1, g * .32 + lum * .64 + .07);
          d[i + 8] = Math.min(1, bl * .28 + lum * .54 + .04);
        }
      }
      landscapeNode.mesh.pbrRole = 'terrain-detail';
      landscapeNode.mesh.uvScale = [.095, .095];
      landscapeNode.mesh.roughness = .88;
      landscapeNode.mesh.dispose?.();
    }
    return res;
  };

  // Flush initial toy chunks built before `aaa-coast-world.js` ran and rebuild with AAA assets
  for (const ch of chunks.values()) ch.node.mesh?.dispose?.();
  chunks.clear();
  courseCache.clear();
  loadedCourse = null;
  landscapeTrack = null;
  reset(false);
}
