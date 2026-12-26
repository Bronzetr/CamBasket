import * as THREE from 'three';
import type { PolyHavenAssetBundle } from './PolyHavenAssets';

export interface BeachSidePropsHandle {
  group: THREE.Group;
  update: (elapsedS: number) => void;
}

interface GrassTuftRig {
  group: THREE.Group;
  phase: number;
  baseRotZ: number;
}

interface UmbrellaRig {
  canopy: THREE.Group;
  phase: number;
  baseRotX: number;
  baseRotZ: number;
}

function createVolleyballNetTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Subtle twisted dark nylon twine mesh
  ctx.strokeStyle = 'rgba(28, 28, 32, 0.92)';
  ctx.lineWidth = 3.0;
  const step = 16;
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Tiny knot highlights at grid intersections
  ctx.fillStyle = 'rgba(220, 215, 205, 0.45)';
  for (let x = 0; x <= w; x += step) {
    for (let y = 0; y <= h; y += step) {
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 1.0);
  tex.anisotropy = 4;
  return tex;
}

function createBeachVolleyballTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f6f3ec';
  ctx.fillRect(0, 0, w, h);

  // Iconic warm coastal yellow & ocean-blue curved panel stripes
  const colors = ['#f5c230', '#1d69a8', '#f6f3ec', '#f5c230', '#1d69a8', '#f6f3ec'];
  const bandW = w / colors.length;
  for (let i = 0; i < colors.length; i++) {
    ctx.fillStyle = colors[i];
    ctx.fillRect(i * bandW, 0, bandW + 1, h);
  }

  // Subtle horizontal panel seams
  ctx.strokeStyle = 'rgba(35, 35, 42, 0.35)';
  ctx.lineWidth = 4;
  for (let i = 0; i <= colors.length; i++) {
    ctx.beginPath();
    ctx.moveTo(i * bandW, 0);
    ctx.lineTo(i * bandW, h);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, h * 0.34);
  ctx.lineTo(w, h * 0.34);
  ctx.moveTo(0, h * 0.66);
  ctx.lineTo(w, h * 0.66);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createUmbrellaCanvasTexture(primaryHex: string, creamHex: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const wedges = 12;

  for (let i = 0; i < wedges; i++) {
    const a0 = (i / wedges) * Math.PI * 2;
    const a1 = ((i + 1) / wedges) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, size * 0.52, a0, a1);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? primaryHex : creamHex;
    ctx.fill();
  }

  // Subtle radial seam shadows + scalloped inner trim ring
  ctx.strokeStyle = 'rgba(20, 14, 10, 0.16)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < wedges; i++) {
    const a = (i / wedges) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * size * 0.5, cy + Math.sin(a) * size * 0.5);
    ctx.stroke();
  }

  // Soft woven linen shading toward edge
  const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.5);
  g.addColorStop(0, 'rgba(255, 250, 238, 0.16)');
  g.addColorStop(0.82, 'rgba(0, 0, 0, 0)');
  g.addColorStop(1, 'rgba(30, 18, 12, 0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSurfboardTexture(
  baseHex: string,
  stripeHex: string,
  accentHex: string,
): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Classic coastal horizontal racing stripes across middle
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, h * 0.36, w, h * 0.12);
  ctx.fillStyle = stripeHex;
  ctx.fillRect(0, h * 0.4, w, h * 0.045);
  ctx.fillRect(0, h * 0.495, w, h * 0.022);

  // Center wooden stringer line
  ctx.fillStyle = 'rgba(72, 46, 26, 0.55)';
  ctx.fillRect(w / 2 - 2, 0, 4, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTowelTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f3ece0';
  ctx.fillRect(0, 0, w, h);

  const stripes = [
    { y: 0.08, h: 0.12, c: '#23828f' },
    { y: 0.23, h: 0.04, c: '#db6c49' },
    { y: 0.32, h: 0.14, c: '#23828f' },
    { y: 0.5, h: 0.06, c: '#e8b34c' },
    { y: 0.6, h: 0.14, c: '#db6c49' },
    { y: 0.78, h: 0.04, c: '#23828f' },
    { y: 0.85, h: 0.09, c: '#23828f' },
  ];
  for (const s of stripes) {
    ctx.fillStyle = s.c;
    ctx.fillRect(0, s.y * h, w, s.h * h);
  }

  // Terrycloth subtle horizontal weave
  ctx.fillStyle = 'rgba(0, 0, 0, 0.045)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createAntennaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const stripes = 10;
  const sh = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d83824' : '#f6f3ee';
    ctx.fillRect(0, i * sh, 32, sh);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addVectorRod(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  radialSegs = 8,
): void {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radialSegs), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3().subVectors(b, a).normalize(),
  );
  mesh.castShadow = true;
  parent.add(mesh);
}

function createBeachUmbrella(
  primaryHex: string,
  creamHex: string,
  woodMat: THREE.Material,
  tiltX: number,
  tiltZ: number,
): { root: THREE.Group; canopy: THREE.Group } {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.rotation.x = tiltX;
  root.rotation.z = tiltZ;

  // Pole set into sand
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 2.38, 10), woodMat);
  pole.position.y = 1.15;
  pole.castShadow = true;
  root.add(pole);

  // Canopy pivot at top of pole
  const canopy = new THREE.Group();
  canopy.position.y = 2.28;

  const tex = createUmbrellaCanvasTexture(primaryHex, creamHex);
  const canopyMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  // Slightly scalloped wide coastal umbrella cone with planar top-down UVs
  const radius = 1.48;
  const coneH = 0.56;
  const coneGeo = new THREE.ConeGeometry(radius, coneH, 12, 1, true);
  const pos = coneGeo.getAttribute('position') as THREE.BufferAttribute;
  const uv = coneGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    uv.setXY(i, 0.5 + px / (radius * 2.05), 0.5 + pz / (radius * 2.05));
  }
  uv.needsUpdate = true;

  const dome = new THREE.Mesh(coneGeo, canopyMat);
  dome.position.y = -0.14;
  dome.castShadow = true;
  dome.receiveShadow = true;
  canopy.add(dome);

  // Wooden finial cap
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), woodMat);
  cap.position.y = 0.16;
  canopy.add(cap);

  // Subtle valence skirt ring
  const valanceGeo = new THREE.CylinderGeometry(radius, radius * 1.01, 0.14, 12, 1, true);
  const vPos = valanceGeo.getAttribute('position') as THREE.BufferAttribute;
  const vUv = valanceGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < vPos.count; i++) {
    vUv.setXY(i, 0.5 + vPos.getX(i) / (radius * 2.05), 0.5 + vPos.getZ(i) / (radius * 2.05));
  }
  vUv.needsUpdate = true;
  const valance = new THREE.Mesh(valanceGeo, canopyMat);
  valance.position.y = -0.49;
  canopy.add(valance);

  // Inner spokes peeking softly underneath
  const spokeMat = new THREE.MeshStandardMaterial({ color: '#d8ccb8', roughness: 0.7 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    addVectorRod(
      canopy,
      new THREE.Vector3(0, -0.22, 0),
      new THREE.Vector3(Math.cos(a) * radius * 0.88, -0.39, Math.sin(a) * radius * 0.88),
      0.012,
      spokeMat,
      6,
    );
  }

  root.add(canopy);
  return { root, canopy };
}

function createWoodenLounger(
  woodMat: THREE.Material,
  cushionHex: string,
): THREE.Group {
  const g = new THREE.Group();

  // Side rails
  for (const sx of [-0.34, 0.34]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.08, 1.92), woodMat);
    rail.position.set(sx, 0.28, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    g.add(rail);
  }
  // 4 sturdy legs seated firmly on sand
  for (const [lx, lz] of [
    [-0.34, -0.76],
    [0.34, -0.76],
    [-0.34, 0.74],
    [0.34, 0.74],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.06), woodMat);
    leg.position.set(lx, 0.14, lz);
    leg.castShadow = true;
    g.add(leg);
  }

  // Individual slatted seat deck (horizontal)
  for (let i = 0; i < 8; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.032, 0.12), woodMat);
    slat.position.set(0, 0.32, -0.18 + i * 0.155);
    slat.castShadow = true;
    slat.receiveShadow = true;
    g.add(slat);
  }

  // Reclined backrest frame with slatted wood
  const backPivot = new THREE.Group();
  backPivot.position.set(0, 0.33, -0.26);
  backPivot.rotation.x = 0.62;
  for (const sx of [-0.31, 0.31]) {
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.055, 0.72), woodMat);
    br.position.set(sx, 0, -0.34);
    br.castShadow = true;
    backPivot.add(br);
  }
  for (let i = 0; i < 4; i++) {
    const bSlat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.028, 0.12), woodMat);
    bSlat.position.set(0, 0.015, -0.12 - i * 0.165);
    bSlat.castShadow = true;
    backPivot.add(bSlat);
  }
  g.add(backPivot);

  // Soft striped coastal headrest cushion/pad
  const padMat = new THREE.MeshStandardMaterial({
    color: cushionHex,
    roughness: 0.92,
  });
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.045, 1.05), padMat);
  pad.position.set(0, 0.355, 0.32);
  pad.receiveShadow = true;
  g.add(pad);

  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.2), padMat);
  pillow.position.set(0, 0.055, -0.56);
  backPivot.add(pillow);

  return g;
}

function createSculptedSurfboard(
  baseHex: string,
  stripeHex: string,
  accentHex: string,
): THREE.Group {
  const boardGroup = new THREE.Group();

  // Authentic surfboard planform outline using bezier curves (narrow pointed nose, wide mid, rounded squash tail)
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.08); // nose tip
  shape.bezierCurveTo(0.21, 0.85, 0.29, 0.42, 0.285, -0.05);
  shape.bezierCurveTo(0.28, -0.52, 0.24, -0.84, 0.16, -0.98);
  shape.quadraticCurveTo(0, -1.03, -0.16, -0.98);
  shape.bezierCurveTo(-0.24, -0.84, -0.28, -0.52, -0.285, -0.05);
  shape.bezierCurveTo(-0.29, 0.42, -0.21, 0.85, 0, 1.08);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.046,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.016,
    bevelThickness: 0.018,
  });
  geo.center();

  // Remap UVs smoothly to 0..1 across surfboard silhouette for crisp stripes
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = THREE.MathUtils.clamp((pos.getX(i) + 0.31) / 0.62, 0, 1);
    const v = THREE.MathUtils.clamp((pos.getY(i) + 1.08) / 2.16, 0, 1);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  const tex = createSurfboardTexture(baseHex, stripeHex, accentHex);
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex,
    roughness: 0.18,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });

  const deck = new THREE.Mesh(geo, mat);
  deck.castShadow = true;
  deck.receiveShadow = true;
  boardGroup.add(deck);

  // Classic fiberglass skeg fin near tail
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.14, 0.02);
  finShape.quadraticCurveTo(0.08, 0.18, -0.02, 0.22);
  finShape.quadraticCurveTo(0.02, 0.1, 0, 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.014,
    bevelEnabled: false,
  });
  const finMat = new THREE.MeshPhysicalMaterial({
    color: accentHex,
    roughness: 0.2,
    clearcoat: 1.0,
  });
  const fin = new THREE.Mesh(finGeo, finMat);
  fin.rotation.y = Math.PI / 2;
  fin.rotation.x = Math.PI / 2;
  fin.position.set(-0.007, -0.78, -0.04);
  boardGroup.add(fin);

  return boardGroup;
}

export function buildBeachSideProps(assets: PolyHavenAssetBundle): BeachSidePropsHandle {
  const group = new THREE.Group();
  group.name = 'BeachSideProps';

  const woodMat = new THREE.MeshStandardMaterial({
    map: assets.wood.map,
    normalMap: assets.wood.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: assets.wood.roughnessMap,
    roughness: 0.84,
    metalness: 0.02,
    color: '#c9a684',
  });

  const weatheredBlueMat = new THREE.MeshStandardMaterial({
    map: assets.paintedWood.map,
    normalMap: assets.paintedWood.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: assets.paintedWood.roughnessMap,
    roughness: 0.86,
    color: '#9ec4d1',
  });

  const aluMat = new THREE.MeshStandardMaterial({
    color: '#b8c0c8',
    normalMap: assets.metal.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: assets.metal.roughnessMap,
    metalness: 0.82,
    roughness: 0.32,
  });

  const groundY = -0.05; // matches sideSand plane

  // =========================================================================
  // RIGHT FLANK — Beach Volleyball Court (x_center = +20.5, z_center = -3.8)
  // Visible diagonally from Spot 2 (L-Corner) & Spot 3 (L-Wing)
  // =========================================================================
  const vbCenterX = 20.5;
  const vbCenterZ = -3.8;
  const vbLenX = 14.0;
  const vbWidZ = 7.6;

  // Coastal-blue boundary webbing tape laid slightly above sideSand
  const tapeMat = new THREE.MeshStandardMaterial({
    color: '#1e6996',
    roughness: 0.78,
    metalness: 0.02,
  });
  const tapeW = 0.065;
  const tapeY = groundY + 0.012;

  for (const sz of [-vbWidZ / 2, vbWidZ / 2]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(vbLenX + tapeW, 0.012, tapeW), tapeMat);
    line.position.set(vbCenterX, tapeY, vbCenterZ + sz);
    line.receiveShadow = true;
    group.add(line);
  }
  for (const sx of [-vbLenX / 2, vbLenX / 2]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(tapeW, 0.012, vbWidZ), tapeMat);
    line.position.set(vbCenterX + sx, tapeY, vbCenterZ);
    line.receiveShadow = true;
    group.add(line);
  }

  // Twin brushed-aluminum volleyball net poles running along Z at x = +20.5
  const poleNorthZ = vbCenterZ - 4.25; // -8.05
  const poleSouthZ = vbCenterZ + 4.25; // +0.45
  const poleTopY = groundY + 2.62;
  const netTopY = groundY + 2.43; // regulation men's beach height
  const netBotY = netTopY - 1.0;

  const ropeMat = new THREE.MeshStandardMaterial({ color: '#d8ccb2', roughness: 0.9 });
  const stakeMat = woodMat;

  for (const pz of [poleNorthZ, poleSouthZ]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 2.75, 14), aluMat);
    pole.position.set(vbCenterX, groundY + 1.32, pz);
    pole.castShadow = true;
    group.add(pole);

    // Top collar cap
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.06, 14), tapeMat);
    cap.position.set(vbCenterX, poleTopY - 0.03, pz);
    group.add(cap);

    // Dual angled guy-lines anchored to wooden sand stakes
    const outwardDir = pz < vbCenterZ ? -1 : 1;
    for (const sx of [-0.95, 0.95]) {
      const stakePos = new THREE.Vector3(vbCenterX + sx, groundY + 0.08, pz + outwardDir * 1.15);
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.34, 6), stakeMat);
      stake.position.copy(stakePos);
      stake.rotation.x = outwardDir * 0.35;
      group.add(stake);

      addVectorRod(
        group,
        new THREE.Vector3(vbCenterX, netTopY - 0.04, pz),
        new THREE.Vector3(stakePos.x, groundY + 0.14, stakePos.z),
        0.008,
        ropeMat,
        6,
      );
    }
  }

  // Tensioned woven net + white top/bottom canvas headbands + side sleeves
  const netSpanZ = 8.0;
  const netTex = createVolleyballNetTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  const netMesh = new THREE.Mesh(new THREE.PlaneGeometry(netSpanZ, 0.96), netMat);
  netMesh.rotation.y = Math.PI / 2;
  netMesh.position.set(vbCenterX, (netTopY + netBotY) * 0.5, vbCenterZ);
  netMesh.castShadow = true;
  group.add(netMesh);

  const bandMat = new THREE.MeshStandardMaterial({
    color: '#f2eee4',
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const topBand = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.082, netSpanZ), bandMat);
  topBand.position.set(vbCenterX, netTopY - 0.04, vbCenterZ);
  group.add(topBand);

  const botBand = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.055, netSpanZ), bandMat);
  botBand.position.set(vbCenterX, netBotY + 0.025, vbCenterZ);
  group.add(botBand);

  // Side anchor cords between net edges and poles
  for (const edgeZ of [vbCenterZ - netSpanZ / 2, vbCenterZ + netSpanZ / 2]) {
    const sideSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.028, 1.0, 0.065), tapeMat);
    sideSleeve.position.set(vbCenterX, (netTopY + netBotY) * 0.5, edgeZ);
    group.add(sideSleeve);
  }

  // Red & white striped sideline fiberglass antennas at z = vbCenterZ ± vbWidZ/2
  const antennaMat = new THREE.MeshStandardMaterial({
    map: createAntennaTexture(),
    roughness: 0.35,
  });
  for (const sz of [-vbWidZ / 2, vbWidZ / 2]) {
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.78, 8), antennaMat);
    ant.position.set(vbCenterX, netBotY + 0.89, vbCenterZ + sz);
    group.add(ant);
  }

  // Classic yellow/blue/white beach volleyball resting on sand
  const vbBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.105, 20, 16),
    new THREE.MeshStandardMaterial({
      map: createBeachVolleyballTexture(),
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  vbBall.position.set(17.2, groundY + 0.105, -2.1);
  vbBall.rotation.set(0.35, 0.8, 0.25);
  vbBall.castShadow = true;
  vbBall.receiveShadow = true;
  group.add(vbBall);

  // Right-flank umbrellas + slatted Poly Haven wooden loungers
  const umbrellaRigs: UmbrellaRig[] = [];

  const rUmb1 = createBeachUmbrella('#c85a3a', '#f4ece0', woodMat, 0.08, -0.18);
  rUmb1.root.position.set(16.2, groundY, 3.2);
  group.add(rUmb1.root);
  umbrellaRigs.push({
    canopy: rUmb1.canopy,
    phase: 0.4,
    baseRotX: rUmb1.canopy.rotation.x,
    baseRotZ: rUmb1.canopy.rotation.z,
  });

  const rLng1 = createWoodenLounger(woodMat, '#f2e8d8');
  rLng1.position.set(17.3, groundY, 2.8);
  rLng1.rotation.y = Math.PI + 0.35;
  group.add(rLng1);

  const rUmb2 = createBeachUmbrella('#247c8a', '#f4ece0', woodMat, -0.06, -0.14);
  rUmb2.root.position.set(23.8, groundY, 2.8);
  group.add(rUmb2.root);
  umbrellaRigs.push({
    canopy: rUmb2.canopy,
    phase: 2.1,
    baseRotX: rUmb2.canopy.rotation.x,
    baseRotZ: rUmb2.canopy.rotation.z,
  });

  const rLng2 = createWoodenLounger(woodMat, '#e9dfc9');
  rLng2.position.set(24.9, groundY, 2.5);
  rLng2.rotation.y = Math.PI + 0.2;
  group.add(rLng2);

  // =========================================================================
  // LEFT FLANK — Surf & Chill Area (x ∈ [-24, -14], z ∈ [-7.5, +4.0])
  // Visible diagonally from Spot 5 (R-Wing) & Spot 6 (R-Corner)
  // =========================================================================
  const rack = new THREE.Group();
  rack.position.set(-16.5, groundY, -4.2);
  rack.rotation.y = 0.72; // angled gracefully toward Spot 5 / court center

  // Rack base frame + uprights + rear support rail using real Poly Haven wood & blue painted planks
  const rackW = 2.6;
  for (const sx of [-rackW / 2, rackW / 2]) {
    const baseSkid = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.92), woodMat);
    baseSkid.position.set(sx, 0.04, 0);
    baseSkid.castShadow = true;
    rack.add(baseSkid);

    const upright = new THREE.Mesh(new THREE.BoxGeometry(0.085, 1.48, 0.085), weatheredBlueMat);
    upright.position.set(sx, 0.74, -0.22);
    upright.castShadow = true;
    rack.add(upright);
  }
  const bottomBar = new THREE.Mesh(new THREE.BoxGeometry(rackW + 0.14, 0.075, 0.09), woodMat);
  bottomBar.position.set(0, 0.1, 0.24);
  bottomBar.receiveShadow = true;
  rack.add(bottomBar);

  const midBar = new THREE.Mesh(new THREE.BoxGeometry(rackW + 0.14, 0.085, 0.085), weatheredBlueMat);
  midBar.position.set(0, 1.08, -0.18);
  midBar.castShadow = true;
  rack.add(midBar);

  // Divider pegs separating boards
  for (const px of [-1.08, -0.36, 0.36, 1.08]) {
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.42, 8), woodMat);
    peg.rotation.x = Math.PI / 2;
    peg.position.set(px, 1.08, 0.04);
    rack.add(peg);
  }

  // 3 glossy sculpted fiberglass surfboards resting diagonally on the rack
  const boardDefs = [
    { x: -0.72, base: '#e06a32', stripe: '#f7efe0', accent: '#1e3a4c', tiltZ: 0.05 },
    { x: 0.0, base: '#2a8f88', stripe: '#f7efe0', accent: '#183446', tiltZ: -0.04 },
    { x: 0.72, base: '#efe5d2', stripe: '#c85a3a', accent: '#8f3522', tiltZ: 0.03 },
  ];
  for (const b of boardDefs) {
    const board = createSculptedSurfboard(b.base, b.stripe, b.accent);
    board.position.set(b.x, 1.08, 0.08);
    board.rotation.x = -0.22;
    board.rotation.z = b.tiltZ;
    rack.add(board);
  }
  group.add(rack);

  // Left-flank striped umbrellas, wooden loungers & colorful beach towel
  const lUmb1 = createBeachUmbrella('#2a8f88', '#f4ece0', woodMat, 0.06, 0.16);
  lUmb1.root.position.set(-19.5, groundY, 0.8);
  group.add(lUmb1.root);
  umbrellaRigs.push({
    canopy: lUmb1.canopy,
    phase: 1.5,
    baseRotX: lUmb1.canopy.rotation.x,
    baseRotZ: lUmb1.canopy.rotation.z,
  });

  const lLng1 = createWoodenLounger(woodMat, '#f2eadb');
  lLng1.position.set(-18.3, groundY, 0.4);
  lLng1.rotation.y = Math.PI - 0.35;
  group.add(lLng1);

  const lUmb2 = createBeachUmbrella('#db6c49', '#f4ece0', woodMat, -0.04, 0.14);
  lUmb2.root.position.set(-14.8, groundY, 3.6);
  group.add(lUmb2.root);
  umbrellaRigs.push({
    canopy: lUmb2.canopy,
    phase: 3.3,
    baseRotX: lUmb2.canopy.rotation.x,
    baseRotZ: lUmb2.canopy.rotation.z,
  });

  const lLng2 = createWoodenLounger(woodMat, '#e9dfc9');
  lLng2.position.set(-13.8, groundY, 3.1);
  lLng2.rotation.y = Math.PI - 0.5;
  group.add(lLng2);

  // Flat striped beach towel laid cleanly on the warm sand
  const towelMat = new THREE.MeshStandardMaterial({
    map: createTowelTexture(),
    roughness: 0.96,
    metalness: 0.0,
  });
  const towel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.014, 1.9), towelMat);
  towel.position.set(-17.1, groundY + 0.008, 1.9);
  towel.rotation.y = 0.28;
  towel.receiveShadow = true;
  group.add(towel);

  // =========================================================================
  // Coastal Dune Grass Tufts flanking both side fences (|x| ∈ [11.4, 13.2])
  // =========================================================================
  const grassMat = new THREE.MeshStandardMaterial({
    color: '#6d7746',
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  const bladeGeo = new THREE.ConeGeometry(0.032, 0.56, 4);
  bladeGeo.translate(0, 0.28, 0);

  const grassRigs: GrassTuftRig[] = [];
  const sideTufts: Array<[number, number, number]> = [
    // Right fence outer border
    [11.4, -9.1, 0.3], [12.2, -7.8, 1.1], [11.6, -5.9, 2.0],
    [12.7, -3.4, 0.7], [11.5, -1.2, 2.9], [12.4, 1.4, 1.6],
    [11.8, 4.2, 3.4], [13.0, 5.1, 0.9],
    // Left fence outer border
    [-11.4, -8.8, 0.5], [-12.5, -6.9, 1.8], [-11.7, -4.6, 2.4],
    [-12.8, -2.1, 1.2], [-11.5, 0.3, 3.1], [-12.4, 2.6, 0.8],
    [-11.8, 4.9, 2.7], [-13.1, -9.6, 1.4],
  ];
  for (const [tx, tz, ph] of sideTufts) {
    const tuft = new THREE.Group();
    tuft.position.set(tx, groundY, tz);
    for (let b = 0; b < 7; b++) {
      const blade = new THREE.Mesh(bladeGeo, grassMat);
      blade.rotation.y = (b / 7) * Math.PI * 2 + ph * 0.4;
      blade.rotation.x = 0.22 + (b % 3) * 0.14;
      blade.scale.y = 0.7 + (b % 3) * 0.26;
      tuft.add(blade);
    }
    group.add(tuft);
    grassRigs.push({ group: tuft, phase: ph, baseRotZ: tuft.rotation.z });
  }

  return {
    group,
    update(elapsedS: number) {
      for (const g of grassRigs) {
        g.group.rotation.z = g.baseRotZ + Math.sin(elapsedS * 1.4 + g.phase) * 0.065;
      }
      for (const u of umbrellaRigs) {
        const breeze = Math.sin(elapsedS * 1.05 + u.phase) * 0.018;
        u.canopy.rotation.z = u.baseRotZ + breeze;
        u.canopy.rotation.x = u.baseRotX + Math.cos(elapsedS * 0.8 + u.phase) * 0.01;
      }
    },
  };
}
