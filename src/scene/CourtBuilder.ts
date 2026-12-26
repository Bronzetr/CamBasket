import * as THREE from 'three';
import { BALL_RADIUS } from '../core/constants';
import { buildCoastalBackdrop } from './BeachOceanBuilder';
import {
  createPhotorealBasketballTextures,
  type PolyHavenAssetBundle,
} from './PolyHavenAssets';
import {
  createChainLinkTexture,
  createCourtLinesTexture,
  createPalmFrondTextures,
} from './ProceduralTextures';

export interface CourtEnvironmentHandle {
  group: THREE.Group;
  update: (dt: number, elapsedS: number) => void;
}

interface PalmCrownRig {
  crown: THREE.Group;
  baseRotX: number;
  baseRotZ: number;
  phase: number;
  amp: number;
}

function createLedOpticTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark anodized inner reflector backing frame
  ctx.fillStyle = '#1d2026';
  ctx.fillRect(0, 0, w, h);

  // Subtle recessed metallic bezel
  ctx.strokeStyle = '#333842';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // Crisp 4×2 warm-white architectural LED sports optic array
  const cols = 4;
  const rows = 2;
  const padX = 18;
  const padY = 16;
  const gapX = 12;
  const gapY = 12;
  const cellW = (w - padX * 2 - gapX * (cols - 1)) / cols;
  const cellH = (h - padY * 2 - gapY * (rows - 1)) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = padX + c * (cellW + gapX) + cellW * 0.5;
      const cy = padY + r * (cellH + gapY) + cellH * 0.5;
      const rad = Math.min(cellW, cellH) * 0.48;

      // Lens socket bevel
      ctx.fillStyle = '#2c313b';
      ctx.beginPath();
      ctx.roundRect(
        padX + c * (cellW + gapX),
        padY + r * (cellH + gapY),
        cellW,
        cellH,
        6,
      );
      ctx.fill();

      // Warm-white optical dome gradient
      const g = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
      g.addColorStop(0, '#fff9eb');
      g.addColorStop(0.45, '#ffe8be');
      g.addColorStop(0.82, '#ffcb80');
      g.addColorStop(1, '#c98944');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createModernCourtLightPole(
  steelMat: THREE.Material,
  curbMat: THREE.Material,
  ledOpticTex: THREE.CanvasTexture,
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'ModernCourtLightPole';

  const boltMat = new THREE.MeshStandardMaterial({
    color: '#9aa2ac',
    metalness: 0.9,
    roughness: 0.28,
  });

  const lensMat = new THREE.MeshStandardMaterial({
    map: ledOpticTex,
    emissiveMap: ledOpticTex,
    emissive: new THREE.Color('#ffdaa6'),
    emissiveIntensity: 2.8,
    roughness: 0.22,
    metalness: 0.05,
    toneMapped: false,
  });

  // 1. Concrete pier base pedestal + chamfered cap + steel flange + 4 anchor bolts
  const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.42, 18), curbMat);
  pier.position.y = 0.21;
  pier.castShadow = true;
  pier.receiveShadow = true;
  root.add(pier);

  const pierCap = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.23, 0.045, 18), curbMat);
  pierCap.position.y = 0.43;
  pierCap.receiveShadow = true;
  root.add(pierCap);

  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.035, 18), steelMat);
  flange.position.y = 0.47;
  flange.castShadow = true;
  root.add(flange);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.045, 6), boltMat);
    bolt.position.set(Math.cos(a) * 0.145, 0.5, Math.sin(a) * 0.145);
    root.add(bolt);
  }

  // 2. Smooth tapered tubular steel mast + flush access handhole + rounded pole top cap
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.112, 6.25, 18), steelMat);
  mast.position.y = 0.48 + 6.25 * 0.5;
  mast.castShadow = true;
  mast.receiveShadow = true;
  root.add(mast);

  // Flush service handhole cover near y = 1.15 facing forward (+Z)
  const handhole = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.22, 0.025), boltMat);
  handhole.position.set(0, 1.15, 0.098);
  root.add(handhole);

  // Rounded pole cap at y = 6.68
  const topCap = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 10), steelMat);
  topCap.scale.set(1, 0.55, 1);
  topCap.position.y = 6.68;
  root.add(topCap);

  // Mast clamp collar anchoring curved twin davit arms
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.092, 0.18, 18), steelMat);
  collar.position.y = 6.32;
  collar.castShadow = true;
  root.add(collar);

  // 3. Curved twin-arm architectural davit brackets + slim die-cast LED athletic luminaire heads
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.055, 6.32, 0.02),
      new THREE.Vector3(side * 0.26, 6.56, 0.34),
      new THREE.Vector3(side * 0.44, 6.76, 0.72),
      new THREE.Vector3(side * 0.52, 6.82, 1.05),
    ]);
    const armGeo = new THREE.TubeGeometry(curve, 18, 0.028, 10, false);
    const arm = new THREE.Mesh(armGeo, steelMat);
    arm.castShadow = true;
    root.add(arm);

    // Knuckle/U-yoke clamp at curved arm tip
    const headMount = new THREE.Group();
    headMount.position.set(side * 0.52, 6.82, 1.05);

    const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.085, 12), steelMat);
    knuckle.rotation.z = Math.PI / 2;
    headMount.add(knuckle);

    // Luminaire tilted downward ~32° toward the court
    const fixture = new THREE.Group();
    fixture.rotation.x = 0.56;
    fixture.position.set(0, -0.04, 0.05);

    // U-yoke side arms connecting knuckle to luminaire housing
    for (const yx of [-0.14, 0.14]) {
      const yokeArm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.075, 0.036), steelMat);
      yokeArm.position.set(yx, 0.04, -0.02);
      fixture.add(yokeArm);
    }

    // Sleek low-profile anodized die-cast aluminum housing (0.46 × 0.055 × 0.28)
    const housingW = 0.46;
    const housingH = 0.055;
    const housingD = 0.28;
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(housingW, housingH, housingD),
      steelMat,
    );
    housing.castShadow = true;
    fixture.add(housing);

    // 5 thin longitudinal dorsal heatsink cooling fins on top of the housing
    for (let f = -2; f <= 2; f++) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(housingW - 0.04, 0.022, 0.012),
        steelMat,
      );
      fin.position.set(0, housingH * 0.5 + 0.01, f * 0.048);
      fixture.add(fin);
    }

    // Slim anti-glare cutoff hood lip framing the recessed underside optic
    const lipH = 0.028;
    const lipT = 0.02;
    const frontLip = new THREE.Mesh(new THREE.BoxGeometry(housingW, lipH, lipT), steelMat);
    frontLip.position.set(0, -housingH * 0.5 - lipH * 0.5, housingD * 0.5 - lipT * 0.5);
    fixture.add(frontLip);
    const backLip = new THREE.Mesh(new THREE.BoxGeometry(housingW, lipH, lipT), steelMat);
    backLip.position.set(0, -housingH * 0.5 - lipH * 0.5, -housingD * 0.5 + lipT * 0.5);
    fixture.add(backLip);
    for (const sx of [-1, 1]) {
      const sideLip = new THREE.Mesh(new THREE.BoxGeometry(lipT, lipH, housingD), steelMat);
      sideLip.position.set(sx * (housingW * 0.5 - lipT * 0.5), -housingH * 0.5 - lipH * 0.5, 0);
      fixture.add(sideLip);
    }

    // Recessed underside emissive LED lens array (NO THREE.Sprite — avoids GTAO quad artifact!)
    const optic = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.22), lensMat);
    optic.rotation.x = Math.PI / 2;
    optic.position.y = -housingH * 0.5 - 0.004;
    fixture.add(optic);

    headMount.add(fixture);
    root.add(headMount);
  }

  return root;
}

function createPalmFrondGeometry(): THREE.BufferGeometry {
  const lengthSegs = 12;
  const frondLen = 3.9;
  const maxWidth = 1.05;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const z = t * frondLen;
    // Natural arching California palm curve (rises gently from crown then arches gracefully downward)
    const y = Math.sin(t * Math.PI * 0.72) * 0.72 - Math.pow(t, 2.05) * 1.68;
    const widthProfile = maxWidth;
    const vDroop = -0.18 * (0.25 + t * 0.75);

    positions.push(-widthProfile, y + vDroop, z);
    positions.push(0, y, z);
    positions.push(widthProfile, y + vDroop, z);

    uvs.push(0, t, 0.5, t, 1, t);

    if (i < lengthSegs) {
      const row = i * 3;
      const next = (i + 1) * 3;
      indices.push(row, next, row + 1);
      indices.push(row + 1, next, next + 1);
      indices.push(row + 1, next + 1, row + 2);
      indices.push(row + 2, next + 1, next + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createPalmTree(
  height: number,
  leanX: number,
  leanZ: number,
  frondGeo: THREE.BufferGeometry,
  trunkMat: THREE.Material,
  frondMat: THREE.Material,
  coconutMat: THREE.Material,
): { tree: THREE.Group; crown: THREE.Group } {
  const palm = new THREE.Group();
  const segs = 12;

  let curX = 0;
  let curY = 0;
  let curZ = 0;
  const segH = height / segs;

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const flare0 = i === 0 ? 0.14 : 0;
    const rBottom = THREE.MathUtils.lerp(0.28, 0.135, t0) + flare0;
    const rTop = THREE.MathUtils.lerp(0.28, 0.135, t1);

    const nextX = leanX * Math.pow(t1, 1.55);
    const nextY = t1 * height;
    const nextZ = leanZ * Math.pow(t1, 1.55);

    const dx = nextX - curX;
    const dy = nextY - curY;
    const dz = nextZ - curZ;
    const len = Math.hypot(dx, dy, dz);

    const segMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBottom, len * 1.08, 12),
      trunkMat,
    );
    segMesh.position.set((curX + nextX) * 0.5, (curY + nextY) * 0.5, (curZ + nextZ) * 0.5);

    const dir = new THREE.Vector3(dx, dy, dz).normalize();
    segMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    segMesh.castShadow = true;
    segMesh.receiveShadow = true;
    palm.add(segMesh);

    curX = nextX;
    curY = nextY;
    curZ = nextZ;
  }

  const crown = new THREE.Group();
  crown.position.set(curX, curY - segH * 0.08, curZ);

  // Upper, mid, and drooping lower tiers (16 feathered botanical fronds!)
  const frondCount = 16;
  for (let i = 0; i < frondCount; i++) {
    const tier = i < 5 ? 0 : i < 11 ? 1 : 2;
    const baseAngle =
      tier === 0
        ? (i / 5) * Math.PI * 2 + 0.15
        : tier === 1
          ? ((i - 5) / 6) * Math.PI * 2 + 0.52
          : ((i - 11) / 5) * Math.PI * 2 + 0.92;
    const pitch = tier === 0 ? -0.52 : tier === 1 ? -0.1 : 0.34;
    const scale = tier === 0 ? 0.86 : tier === 1 ? 1.04 : 0.94;

    const frond = new THREE.Mesh(frondGeo, frondMat);
    frond.rotation.order = 'YXZ';
    frond.rotation.y = baseAngle;
    frond.rotation.x = pitch;
    frond.rotation.z = ((i % 3) - 1) * 0.08;
    frond.scale.set(scale, scale, scale);
    frond.castShadow = true;
    crown.add(frond);
  }

  // Fibrous crown collar & cluster of small coconuts tucked beneath fronds
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), coconutMat);
  bulb.scale.set(1, 1.25, 1);
  bulb.position.y = -0.16;
  crown.add(bulb);

  for (let c = 0; c < 4; c++) {
    const ca = (c / 4) * Math.PI * 2 + 0.4;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), coconutMat);
    nut.position.set(Math.cos(ca) * 0.22, -0.34, Math.sin(ca) * 0.22);
    crown.add(nut);
  }

  palm.add(crown);
  return { tree: palm, crown };
}

export function buildCourtEnvironment(
  assets: PolyHavenAssetBundle,
  sunDirection: THREE.Vector3,
): CourtEnvironmentHandle {
  const group = new THREE.Group();
  group.name = 'CourtEnv';

  // Real photoscanned Poly Haven 2K Asphalt PBR
  const courtMat = new THREE.MeshStandardMaterial({
    map: assets.asphalt.map,
    normalMap: assets.asphalt.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: assets.asphalt.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 1.0,
  });

  const courtPlane = new THREE.Mesh(new THREE.PlaneGeometry(20.6, 15.8), courtMat);
  courtPlane.rotation.x = -Math.PI / 2;
  courtPlane.position.set(0, 0, -1.85);
  courtPlane.receiveShadow = true;
  group.add(courtPlane);

  // Court-side concrete/asphalt apron strictly inside the fenced court footprint (y = -0.03)
  const apronMat = new THREE.MeshStandardMaterial({
    color: '#2d282c',
    roughness: 0.96,
    metalness: 0.02,
  });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(21.0, 22.0), apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, -0.03, 1.2);
  group.add(apron);

  // Weathered two-tone Venice/Rucker court lines (translucent so real asphalt cracks show through!)
  const linesTex = createCourtLinesTexture();
  const linesMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshStandardMaterial({
      map: linesTex,
      transparent: true,
      opacity: 0.78,
      roughness: 0.74,
      metalness: 0.03,
      envMapIntensity: 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  linesMesh.rotation.x = -Math.PI / 2;
  linesMesh.position.set(0, 0.004, -3.8);
  linesMesh.receiveShadow = true;
  group.add(linesMesh);

  // Real photoscanned Poly Haven Concrete PBR for curbs & lamp bases
  const curbMat = new THREE.MeshStandardMaterial({
    map: assets.concrete.map,
    normalMap: assets.concrete.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: assets.concrete.roughnessMap,
    roughness: 0.92,
    metalness: 0.02,
  });

  const backCurb = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.14, 0.34), curbMat);
  backCurb.position.set(0, 0.07, -9.6);
  backCurb.receiveShadow = true;
  backCurb.castShadow = true;
  group.add(backCurb);

  for (const side of [-1, 1]) {
    const sideCurb = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 15.6), curbMat);
    sideCurb.position.set(side * 10.2, 0.07, -1.9);
    sideCurb.receiveShadow = true;
    sideCurb.castShadow = true;
    group.add(sideCurb);
  }

  // Real photoscanned Poly Haven Metal PBR for fence posts, rails, and light towers
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#34363f',
    normalMap: assets.metal.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: assets.metal.roughnessMap,
    metalness: 0.82,
    roughness: 0.42,
    envMapIntensity: 1.25,
  });

  // Refined subtle galvanized chain-link fence pushed back to z = -9.6
  const wireTex = createChainLinkTexture();
  const wireMat = new THREE.MeshStandardMaterial({
    map: wireTex,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
    roughness: 0.5,
    metalness: 0.72,
    depthWrite: false,
  });

  const fenceHeight = 2.65;
  const fenceZ = -9.6;
  const fenceHalfW = 10.2;

  const backWire = new THREE.Mesh(
    new THREE.PlaneGeometry(fenceHalfW * 2, fenceHeight - 0.14),
    wireMat,
  );
  backWire.position.set(0, fenceHeight / 2 + 0.07, fenceZ);
  group.add(backWire);

  for (const ry of [fenceHeight, fenceHeight * 0.52]) {
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, fenceHalfW * 2, 8),
      steelMat,
    );
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, ry, fenceZ);
    group.add(rail);
  }

  for (let x = -fenceHalfW; x <= fenceHalfW + 0.05; x += 3.4) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.036, fenceHeight + 0.08, 10),
      steelMat,
    );
    post.position.set(x, fenceHeight / 2, fenceZ);
    post.castShadow = true;
    group.add(post);
  }

  const sideWireTex = wireTex.clone();
  sideWireTex.needsUpdate = true;
  sideWireTex.repeat.set(6, 2.2);
  const sideWireMat = wireMat.clone();
  sideWireMat.map = sideWireTex;

  for (const side of [-1, 1]) {
    const sx = side * fenceHalfW;
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(15.2, fenceHeight - 0.14),
      sideWireMat,
    );
    panel.rotation.y = side * Math.PI * 0.5;
    panel.position.set(sx, fenceHeight / 2 + 0.07, fenceZ + 7.6);
    group.add(panel);

    const topRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 15.2, 8),
      steelMat,
    );
    topRail.rotation.x = Math.PI / 2;
    topRail.position.set(sx, fenceHeight, fenceZ + 7.6);
    group.add(topRail);

    for (let z = fenceZ + 3.8; z <= fenceZ + 15.3; z += 3.8) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.036, fenceHeight + 0.08, 10),
        steelMat,
      );
      post.position.set(sx, fenceHeight / 2, z);
      group.add(post);
    }
  }

  // Modern Venice Beach outdoor athletic LED court floodlight masts (zero THREE.Sprite — zero GTAO shadow quad!)
  const ledOpticTex = createLedOpticTexture();
  for (const side of [-1, 1]) {
    const lx = side * 8.6;
    const lz = -8.4;
    const aimAngle = Math.atan2(-lx, -2.5 - lz);

    const pole = createModernCourtLightPole(steelMat, curbMat, ledOpticTex);
    pole.position.set(lx, 0, lz);
    pole.rotation.y = aimAngle;
    group.add(pole);

    const lampLight = new THREE.PointLight('#ffbf78', 18, 22, 1.5);
    lampLight.position.set(
      lx + Math.sin(aimAngle) * 0.85,
      6.55,
      lz + Math.cos(aimAngle) * 0.85,
    );
    group.add(lampLight);
  }

  // Realistic Feathered California Palm Trees using real Poly Haven palm_tree_bark PBR
  const frondGeo = createPalmFrondGeometry();
  const palmFrondTex = createPalmFrondTextures();
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    map: assets.palmBark.map,
    normalMap: assets.palmBark.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: assets.palmBark.roughnessMap,
    color: '#8a654d',
    roughness: 0.94,
    metalness: 0.02,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    map: palmFrondTex.map,
    normalMap: palmFrondTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: '#d8e2c4',
    alphaTest: 0.42,
    roughness: 0.68,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const coconutMat = new THREE.MeshStandardMaterial({
    color: '#462c1f',
    roughness: 0.9,
  });

  const palmRigs: PalmCrownRig[] = [];
  const palms = [
    { x: -10.5, z: -13.2, h: 8.8, lx: 1.4, lz: 0.6, ph: 0.2, amp: 0.045 },
    { x: -13.8, z: -15.4, h: 9.8, lx: 1.9, lz: -0.4, ph: 1.4, amp: 0.055 },
    { x: -17.5, z: -17.2, h: 11.4, lx: -0.8, lz: 0.5, ph: 2.6, amp: 0.04 },
    { x: 10.2, z: -12.8, h: 8.6, lx: -1.3, lz: 0.7, ph: 0.9, amp: 0.05 },
    { x: 13.8, z: -15.2, h: 10.0, lx: -1.6, lz: -0.3, ph: 2.1, amp: 0.042 },
    { x: 18.0, z: -16.8, h: 9.4, lx: -2.0, lz: 0.4, ph: 3.4, amp: 0.052 },
    // Side-flank swaying palms visible from Spots 2 & 5
    { x: 24.5, z: -11.5, h: 10.6, lx: -1.4, lz: 0.5, ph: 0.6, amp: 0.044 },
    { x: 29.5, z: -1.2, h: 9.8, lx: -1.6, lz: -0.6, ph: 1.8, amp: 0.048 },
    { x: -23.0, z: -10.8, h: 10.8, lx: 1.5, lz: 0.5, ph: 2.9, amp: 0.042 },
    { x: -26.5, z: -1.6, h: 9.6, lx: 1.7, lz: -0.4, ph: 4.1, amp: 0.05 },
  ];
  for (const p of palms) {
    const { tree, crown } = createPalmTree(
      p.h,
      p.lx,
      p.lz,
      frondGeo,
      palmTrunkMat,
      palmFrondMat,
      coconutMat,
    );
    tree.position.set(p.x, -0.05, p.z);
    group.add(tree);
    palmRigs.push({
      crown,
      baseRotX: crown.rotation.x,
      baseRotZ: crown.rotation.z,
      phase: p.ph,
      amp: p.amp,
    });
  }

  // Venice Beach Boardwalk, Golden Sand, Animated Ocean Shader & Seagulls
  const coastal = buildCoastalBackdrop(assets, sunDirection);
  group.add(coastal.group);

  // Sideline park bench with real Poly Haven Wood PBR planks
  const bench = new THREE.Group();
  const benchWoodMat = new THREE.MeshStandardMaterial({
    map: assets.wood.map,
    normalMap: assets.wood.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: assets.wood.roughnessMap,
    roughness: 0.86,
    metalness: 0.02,
  });

  const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.07, 0.48), benchWoodMat);
  benchSeat.position.y = 0.45;
  benchSeat.castShadow = true;
  benchSeat.receiveShadow = true;
  bench.add(benchSeat);

  const benchBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.06), benchWoodMat);
  benchBack.position.set(0, 0.78, -0.22);
  benchBack.rotation.x = -0.14;
  benchBack.castShadow = true;
  bench.add(benchBack);

  for (const bx of [-0.82, 0.82]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.44), steelMat);
    leg.position.set(bx, 0.225, 0);
    leg.castShadow = true;
    bench.add(leg);
  }
  bench.position.set(-6.6, 0, -5.8);
  bench.rotation.y = Math.PI * 0.36;
  group.add(bench);

  // Spare basketball tucked neatly beside the far-left bench (never in center foreground)
  const ballTex = createPhotorealBasketballTextures(assets.leather);
  const spareBall = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS, 28, 22),
    new THREE.MeshStandardMaterial({
      map: ballTex.map,
      normalMap: ballTex.normalMap,
      roughnessMap: ballTex.roughnessMap,
      roughness: 0.86,
    }),
  );
  spareBall.position.set(-5.6, BALL_RADIUS, -5.2);
  spareBall.rotation.set(0.4, 1.2, 0.2);
  spareBall.castShadow = true;
  spareBall.receiveShadow = true;
  group.add(spareBall);

  return {
    group,
    update(dt: number, elapsedS: number) {
      coastal.update(dt, elapsedS);
      for (const rig of palmRigs) {
        const gust = Math.sin(elapsedS * 1.15 + rig.phase) + Math.sin(elapsedS * 0.47 + rig.phase * 1.7) * 0.4;
        rig.crown.rotation.z = rig.baseRotZ + gust * rig.amp;
        rig.crown.rotation.x = rig.baseRotX + Math.cos(elapsedS * 0.92 + rig.phase) * rig.amp * 0.65;
      }
    },
  };
}
