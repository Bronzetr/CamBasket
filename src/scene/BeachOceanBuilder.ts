import * as THREE from 'three';
import { buildBeachSideProps } from './BeachSideProps';
import type { PolyHavenAssetBundle } from './PolyHavenAssets';

export interface CoastalBackdropHandle {
  group: THREE.Group;
  update: (dt: number, elapsedS: number) => void;
}

interface SeagullRig {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  speed: number;
  phase: number;
  flapSpeed: number;
}

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vWaveH;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    // Damp swells cleanly near the shoreline (z > -22) so surf never clips through boardwalk
    float shoreMask = smoothstep(-17.0, -28.0, worldPos.z);

    float w1 = sin(worldPos.x * 0.16 + worldPos.z * 0.30 + uTime * 1.25) * 0.18;
    float w2 = sin(worldPos.x * -0.24 + worldPos.z * 0.48 + uTime * 1.7) * 0.09;
    float w3 = cos(worldPos.x * 0.11 - worldPos.z * 0.20 + uTime * 0.8) * 0.12;
    float h = (w1 + w2 + w3) * shoreMask;

    worldPos.y += h;
    vWaveH = h;
    vWorldPos = worldPos.xyz;

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying float vWaveH;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float waveHeight(vec2 xz) {
    float n1 = noise(xz * 0.28 + vec2(uTime * 0.18, uTime * 0.42));
    float n2 = noise(xz * 0.65 - vec2(uTime * 0.26, -uTime * 0.31));
    float s1 = sin(xz.x * 0.42 + xz.y * 0.85 + uTime * 1.65) * 0.5 + 0.5;
    return n1 * 0.5 + n2 * 0.3 + s1 * 0.2;
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    float eps = 0.22;
    float hC = waveHeight(xz);
    float hX = waveHeight(xz + vec2(eps, 0.0));
    float hZ = waveHeight(xz + vec2(0.0, eps));

    vec3 N = normalize(vec3((hC - hX) * 1.15, 1.0, (hC - hZ) * 1.35));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Physically inspired Fresnel blend between rich Pacific cobalt-teal water and sunset sky reflection
    float ndv = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - ndv, 3.2);

    vec3 deepWater = vec3(0.015, 0.135, 0.275);
    vec3 shallowTeal = vec3(0.035, 0.34, 0.42);
    float shallowFactor = smoothstep(-48.0, -17.5, vWorldPos.z);
    vec3 waterBase = mix(deepWater, shallowTeal, shallowFactor);

    vec3 sunsetSkyLow = vec3(0.42, 0.44, 0.56);
    vec3 sunsetSkyMid = vec3(0.18, 0.28, 0.42);
    vec3 skyReflect = mix(sunsetSkyMid, sunsetSkyLow, smoothstep(0.18, 0.9, fresnel));

    vec3 color = mix(waterBase, skyReflect, clamp(fresnel * 0.42 + 0.04, 0.0, 0.48));

    // Broad warm sunset sheen + crisp sparkling sun-glitter trail across moving wavelets
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float broadSheen = pow(ndh, 24.0) * 0.62;
    float crispGlitter = pow(ndh, 220.0) * 2.4;
    float microSparkle = pow(ndh, 48.0) * smoothstep(0.54, 0.85, hC) * 1.1;

    color += vec3(1.0, 0.66, 0.34) * broadSheen;
    color += vec3(1.0, 0.90, 0.64) * (crispGlitter + microSparkle);

    // Subtle sunlit turquoise crest glow on rolling swells
    color += vec3(0.08, 0.28, 0.32) * smoothstep(0.03, 0.22, vWaveH) * shallowFactor;

    // Animated scalloped white shoreline surf & retreating foam lines (z = -17.0 .. -26.5)
    float distShore = -17.2 - vWorldPos.z;
    float scallop = noise(vec2(xz.x * 0.24, uTime * 0.16)) * 1.8 - 0.9;
    float surfWave1 = sin((distShore + scallop) * 1.55 - uTime * 2.15);
    float surfBand1 = smoothstep(0.68, 0.94, surfWave1) * smoothstep(10.5, 0.0, distShore) * smoothstep(-1.0, 0.6, distShore);
    float shoreLip = smoothstep(1.35, 0.0, abs(distShore + scallop * 0.45 - 0.65)) * (0.72 + 0.28 * sin(uTime * 1.9 + xz.x * 0.3));
    float foamNoise = smoothstep(0.28, 0.75, noise(xz * 1.5 + vec2(0.0, uTime * 0.3)));
    float foam = clamp((surfBand1 * 0.82 + shoreLip * 0.95) * (0.58 + 0.42 * foamNoise), 0.0, 1.0);
    color = mix(color, vec3(0.97, 0.92, 0.86), foam * 0.9);

    // Soft shoreline water-to-wet-sand feathering
    float alpha = smoothstep(-16.8, -18.4, vWorldPos.z);

    // Lighter exponential fog on ocean so rich Pacific blue stays crisp to the horizon
    float distCam = length(cameraPosition - vWorldPos);
    float oceanFogD = uFogDensity * 0.55;
    float fogFactor = 1.0 - exp(-oceanFogD * oceanFogD * distCam * distCam);
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 0.72));

    gl_FragColor = vec4(color, alpha);
  }
`;

function createStationPlaqueTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0e4e78';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#f5efe2';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.fillStyle = '#fff8ec';
  ctx.font = '900 72px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('14', 128, 58);
  ctx.font = '700 18px "Segoe UI", sans-serif';
  ctx.fillStyle = '#ffd27a';
  ctx.fillText('VENICE BEACH', 128, 102);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addVectorBeam(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  w: number,
  d: number,
  mat: THREE.Material,
): void {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, len, d), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3().subVectors(b, a).normalize(),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function createLifeguardTower(
  assets: PolyHavenAssetBundle,
  woodMat: THREE.Material,
): THREE.Group {
  const tower = new THREE.Group();

  // Real photoscanned Poly Haven blue_painted_planks PBR for Venice Beach cabin siding
  const sidingMat = new THREE.MeshStandardMaterial({
    map: assets.paintedWood.map,
    normalMap: assets.paintedWood.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: assets.paintedWood.roughnessMap,
    roughness: 0.84,
    metalness: 0.04,
    color: '#c4dfe8',
  });

  // Real photoscanned Poly Haven corrugated_iron PBR for overhanging metal roof
  const roofMat = new THREE.MeshStandardMaterial({
    map: assets.corrugated.map,
    normalMap: assets.corrugated.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: assets.corrugated.roughnessMap,
    color: '#df825f',
    metalness: 0.55,
    roughness: 0.48,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: '#f2ece0',
    roughness: 0.72,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#122230',
    roughness: 0.12,
    metalness: 0.25,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
  });

  // 4 solid vertical timber pilings anchored deep into the sand + X-shaped diagonal cross-braces
  const pilingXs = [-1.05, 1.05];
  const pilingZs = [-1.05, 1.05];
  for (const sx of pilingXs) {
    for (const sz of pilingZs) {
      addVectorBeam(
        tower,
        new THREE.Vector3(sx, -0.35, sz),
        new THREE.Vector3(sx, 2.24, sz),
        0.14,
        0.14,
        woodMat,
      );
    }
  }
  // X cross-braces on left, right, and rear sides
  addVectorBeam(tower, new THREE.Vector3(-1.05, 0.15, -1.05), new THREE.Vector3(1.05, 2.1, -1.05), 0.07, 0.07, woodMat);
  addVectorBeam(tower, new THREE.Vector3(1.05, 0.15, -1.05), new THREE.Vector3(-1.05, 2.1, -1.05), 0.07, 0.07, woodMat);
  addVectorBeam(tower, new THREE.Vector3(-1.05, 0.15, -1.05), new THREE.Vector3(-1.05, 2.1, 1.05), 0.07, 0.07, woodMat);
  addVectorBeam(tower, new THREE.Vector3(-1.05, 0.15, 1.05), new THREE.Vector3(-1.05, 2.1, -1.05), 0.07, 0.07, woodMat);
  addVectorBeam(tower, new THREE.Vector3(1.05, 0.15, -1.05), new THREE.Vector3(1.05, 2.1, 1.05), 0.07, 0.07, woodMat);
  addVectorBeam(tower, new THREE.Vector3(1.05, 0.15, 1.05), new THREE.Vector3(1.05, 2.1, -1.05), 0.07, 0.07, woodMat);

  // Horizontal deck framing beams + boardwalk plank balcony deck
  const deckY = 2.26;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.14, 3.05), woodMat);
  deck.position.y = deckY;
  deck.castShadow = true;
  deck.receiveShadow = true;
  tower.add(deck);

  // Balcony railing posts, top rail, mid rail, and vertical balusters (leaving front opening for stairs)
  const rY = deckY + 0.88;
  const railEdge = 1.44;
  for (const [px, pz] of [
    [-railEdge, -railEdge],
    [railEdge, -railEdge],
    [-railEdge, railEdge],
    [railEdge, railEdge],
    [-0.56, railEdge],
    [0.56, railEdge],
  ]) {
    addVectorBeam(
      tower,
      new THREE.Vector3(px, deckY + 0.05, pz),
      new THREE.Vector3(px, rY, pz),
      0.075,
      0.075,
      trimMat,
    );
  }
  // Rear, left, right, and split front rails
  addVectorBeam(tower, new THREE.Vector3(-railEdge, rY, -railEdge), new THREE.Vector3(railEdge, rY, -railEdge), 0.06, 0.08, trimMat);
  addVectorBeam(tower, new THREE.Vector3(-railEdge, rY, -railEdge), new THREE.Vector3(-railEdge, rY, railEdge), 0.06, 0.08, trimMat);
  addVectorBeam(tower, new THREE.Vector3(railEdge, rY, -railEdge), new THREE.Vector3(railEdge, rY, railEdge), 0.06, 0.08, trimMat);
  addVectorBeam(tower, new THREE.Vector3(-railEdge, rY, railEdge), new THREE.Vector3(-0.56, rY, railEdge), 0.06, 0.08, trimMat);
  addVectorBeam(tower, new THREE.Vector3(0.56, rY, railEdge), new THREE.Vector3(railEdge, rY, railEdge), 0.06, 0.08, trimMat);
  // Balusters along front sides
  for (const bx of [-1.22, -1.0, -0.78, 0.78, 1.0, 1.22]) {
    addVectorBeam(
      tower,
      new THREE.Vector3(bx, deckY + 0.06, railEdge),
      new THREE.Vector3(bx, rY - 0.02, railEdge),
      0.032,
      0.032,
      trimMat,
    );
  }

  // Real wooden staircase (7 individual treads + dual stringers + handrails) descending to sand
  const stairTopZ = railEdge;
  const stairBotZ = railEdge + 2.15;
  const stairBotY = -0.1;
  for (const sx of [-0.48, 0.48]) {
    addVectorBeam(
      tower,
      new THREE.Vector3(sx, stairBotY, stairBotZ),
      new THREE.Vector3(sx, deckY, stairTopZ),
      0.08,
      0.16,
      woodMat,
    );
    addVectorBeam(
      tower,
      new THREE.Vector3(sx, stairBotY + 0.78, stairBotZ),
      new THREE.Vector3(sx, rY, stairTopZ),
      0.055,
      0.055,
      trimMat,
    );
    addVectorBeam(
      tower,
      new THREE.Vector3(sx, stairBotY, stairBotZ),
      new THREE.Vector3(sx, stairBotY + 0.8, stairBotZ),
      0.06,
      0.06,
      trimMat,
    );
  }
  const steps = 7;
  for (let i = 1; i <= steps; i++) {
    const t = i / (steps + 1);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.055, 0.28), woodMat);
    tread.position.set(
      0,
      THREE.MathUtils.lerp(stairBotY, deckY, t),
      THREE.MathUtils.lerp(stairBotZ, stairTopZ, t),
    );
    tread.castShadow = true;
    tread.receiveShadow = true;
    tower.add(tread);
  }

  // Cabin with real Poly Haven weathered blue painted planks
  const cabinW = 1.98;
  const cabinH = 1.92;
  const cabinD = 1.9;
  const cabinZ = -0.18;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinW, cabinH, cabinD), sidingMat);
  cabin.position.set(0, deckY + cabinH / 2 + 0.05, cabinZ);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  tower.add(cabin);

  // Corner trim boards
  for (const cx of [-cabinW / 2, cabinW / 2]) {
    for (const cz of [cabinZ - cabinD / 2, cabinZ + cabinD / 2]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.09, cabinH + 0.02, 0.09), trimMat);
      trim.position.set(cx, deckY + cabinH / 2 + 0.05, cz);
      tower.add(trim);
    }
  }

  // Wrap-around dark reflective observation windows with crisp white frame & mullions
  const winY = deckY + 1.24;
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 0.06, 0.68, cabinD + 0.06), trimMat);
  winFrame.position.set(0, winY, cabinZ);
  tower.add(winFrame);

  const glassPane = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 0.08, 0.52, cabinD + 0.08), glassMat);
  glassPane.position.set(0, winY, cabinZ);
  tower.add(glassPane);

  // Window mullions splitting glass into authentic multi-pane lifeguard windows
  for (const mx of [-0.52, 0, 0.52]) {
    const mullionF = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.58, cabinD + 0.11), trimMat);
    mullionF.position.set(mx, winY, cabinZ);
    tower.add(mullionF);
  }
  for (const mz of [-0.45, 0.45]) {
    const mullionS = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 0.11, 0.58, 0.05), trimMat);
    mullionS.position.set(0, winY, cabinZ + mz);
    tower.add(mullionS);
  }

  // Overhanging corrugated iron roof with exposed wooden rafters underneath
  const roofPivot = new THREE.Group();
  roofPivot.position.set(0, deckY + cabinH + 0.16, cabinZ + 0.06);
  roofPivot.rotation.x = 0.09;

  for (const rx of [-1.05, -0.52, 0, 0.52, 1.05]) {
    const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 2.75), woodMat);
    rafter.position.set(rx, -0.08, 0);
    roofPivot.add(rafter);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.09, 2.86), roofMat);
  roof.castShadow = true;
  roofPivot.add(roof);
  tower.add(roofPivot);

  // Classic Venice Beach Station "14" plaque mounted on front cabin facade
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.76, 0.38),
    new THREE.MeshBasicMaterial({ map: createStationPlaqueTexture() }),
  );
  plaque.position.set(0, deckY + 0.56, cabinZ + cabinD / 2 + 0.015);
  tower.add(plaque);

  // Iconic red-and-white life preserver ring mounted on the right front railing
  const lifeGroup = new THREE.Group();
  const lifeWhite = new THREE.MeshStandardMaterial({ color: '#f5f2eb', roughness: 0.6 });
  const lifeRed = new THREE.MeshStandardMaterial({ color: '#d83824', roughness: 0.55 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 12, 24), lifeWhite);
  lifeGroup.add(ring);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 10, 10, 0.42), lifeRed);
    band.rotation.z = a - 0.21;
    lifeGroup.add(band);
  }
  lifeGroup.position.set(1.0, deckY + 0.46, railEdge + 0.08);
  tower.add(lifeGroup);

  // Small red coastal safety pennant flag on roof corner
  const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.95, 8), trimMat);
  flagPole.position.set(1.18, deckY + cabinH + 0.66, cabinZ - 0.85);
  tower.add(flagPole);

  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0.16);
  flagShape.lineTo(0.56, 0);
  flagShape.lineTo(0, -0.16);
  flagShape.closePath();
  const flagMesh = new THREE.Mesh(
    new THREE.ShapeGeometry(flagShape),
    new THREE.MeshStandardMaterial({ color: '#e03e2d', side: THREE.DoubleSide, roughness: 0.7 }),
  );
  flagMesh.position.set(1.18, deckY + cabinH + 0.96, cabinZ - 0.85);
  flagMesh.rotation.y = 0.2;
  tower.add(flagMesh);

  return tower;
}

function createSeagull(): SeagullRig {
  const root = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: '#2a2229',
    side: THREE.DoubleSide,
  });

  const makeWing = (side: -1 | 1) => {
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      0, 0, -0.08,
      0, 0, 0.12,
      side * 0.48, 0.06, -0.02,
      0, 0, 0.12,
      side * 0.85, -0.03, -0.16,
      side * 0.48, 0.06, -0.02,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    return mesh;
  };

  const leftWing = makeWing(-1);
  const rightWing = makeWing(1);
  root.add(leftWing);
  root.add(rightWing);

  return {
    root,
    leftWing,
    rightWing,
    centerX: 0,
    centerZ: -32,
    radiusX: 12,
    radiusZ: 7,
    baseY: 9.5,
    speed: 0.2,
    phase: 0,
    flapSpeed: 4.5,
  };
}

export function buildCoastalBackdrop(
  assets: PolyHavenAssetBundle,
  sunDirection: THREE.Vector3,
): CoastalBackdropHandle {
  const group = new THREE.Group();
  group.name = 'VeniceBeachCoastalBackdrop';

  // === 1. Wooden Beach Boardwalk right behind the court fence (z = -9.75 .. -12.85) ===
  const boardwalkWood = assets.wood.map.clone();
  boardwalkWood.needsUpdate = true;
  boardwalkWood.repeat.set(44, 1.5);
  const boardwalkNor = assets.wood.normalMap.clone();
  boardwalkNor.needsUpdate = true;
  boardwalkNor.repeat.set(44, 1.5);
  const boardwalkRough = assets.wood.roughnessMap.clone();
  boardwalkRough.needsUpdate = true;
  boardwalkRough.repeat.set(44, 1.5);

  const boardwalkMat = new THREE.MeshStandardMaterial({
    map: boardwalkWood,
    normalMap: boardwalkNor,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: boardwalkRough,
    roughness: 0.86,
    metalness: 0.02,
    color: '#c9a68a',
  });

  const boardwalk = new THREE.Mesh(new THREE.BoxGeometry(240, 0.14, 3.1), boardwalkMat);
  boardwalk.position.set(0, -0.05, -11.3);
  boardwalk.receiveShadow = true;
  group.add(boardwalk);

  // Subtle low wooden bollards along the beach-facing edge of the boardwalk
  const postMat = new THREE.MeshStandardMaterial({
    map: assets.wood.map,
    normalMap: assets.wood.normalMap,
    roughness: 0.9,
    color: '#8f6c53',
  });
  for (let x = -28; x <= 28; x += 4.6) {
    if (Math.abs(x) < 1.8) continue;
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.72, 8), postMat);
    bollard.position.set(x, 0.34, -12.75);
    bollard.castShadow = true;
    group.add(bollard);
  }

  // === 2. Sculpted Golden Sand Beach using real Poly Haven coast_sand_01 PBR (z = -12.5 .. -21.5) ===
  const sandGeo = new THREE.PlaneGeometry(440, 9.5, 112, 16);
  sandGeo.rotateX(-Math.PI / 2);

  const posAttr = sandGeo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const dryColor = new THREE.Color('#edd0a6');
  const wetColor = new THREE.Color('#7a5f4c');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const localZ = posAttr.getZ(i); // -4.75 (ocean) .. +4.75 (boardwalk)
    const worldZ = localZ - 17.25;

    // Gentle slope from boardwalk (y = -0.02) down under the surf (y = -0.28)
    const slopeT = THREE.MathUtils.clamp((worldZ + 12.5) / -9.5, 0, 1);
    let y = THREE.MathUtils.lerp(-0.02, -0.28, Math.pow(slopeT, 1.1));

    // Subtle undulating sand dunes along left & right flanks (keeping center vista open)
    const flankMask = THREE.MathUtils.smoothstep(Math.abs(x), 8.0, 22.0);
    const dune =
      (Math.sin(x * 0.12 + worldZ * 0.22) * 0.22 + Math.cos(x * 0.08 - 1.1) * 0.14) *
      flankMask *
      (1.0 - slopeT * 0.8);
    y += dune;

    posAttr.setY(i, y);

    // Darken sand naturally where ocean surf wets the shore (z < -16.2)
    const wetT = THREE.MathUtils.smoothstep(-worldZ, 16.0, 18.6);
    tmpColor.copy(dryColor).lerp(wetColor, wetT);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  sandGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  sandGeo.computeVertexNormals();

  const sandMat = new THREE.MeshStandardMaterial({
    map: assets.sand.map,
    normalMap: assets.sand.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: assets.sand.roughnessMap,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.72,
  });

  const beach = new THREE.Mesh(sandGeo, sandMat);
  beach.position.set(0, 0, -17.25);
  beach.receiveShadow = true;
  group.add(beach);

  // Extended flat coastal sand apron spanning far left/right flanks and behind player (y = -0.05)
  // Cloned maps so the sculpted shoreline beach's 18×4 repeat is untouched.
  const sideSandMap = assets.sand.map.clone();
  sideSandMap.needsUpdate = true;
  sideSandMap.repeat.set(38, 22);
  const sideSandNor = assets.sand.normalMap.clone();
  sideSandNor.needsUpdate = true;
  sideSandNor.repeat.set(38, 22);
  const sideSandRough = assets.sand.roughnessMap.clone();
  sideSandRough.needsUpdate = true;
  sideSandRough.repeat.set(38, 22);

  const sideSandMat = new THREE.MeshStandardMaterial({
    map: sideSandMap,
    normalMap: sideSandNor,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: sideSandRough,
    color: '#d8be98',
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.72,
  });
  const sideSandGeo = new THREE.PlaneGeometry(460, 260);
  sideSandGeo.rotateX(-Math.PI / 2);
  const sideSand = new THREE.Mesh(sideSandGeo, sideSandMat);
  sideSand.position.set(0, -0.05, 117.0);
  sideSand.receiveShadow = true;
  group.add(sideSand);

  // Right-flank beach volleyball court & left-flank surf/chill area
  const sideProps = buildBeachSideProps(assets);
  group.add(sideProps.group);

  // Subtle coastal dune grass tufts near boardwalk edges
  const grassMat = new THREE.MeshStandardMaterial({
    color: '#6e7647',
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const bladeGeo = new THREE.ConeGeometry(0.035, 0.62, 4);
  bladeGeo.translate(0, 0.31, 0);
  const tuftCoords = [
    [-14.5, -13.4], [-13.2, -13.8], [-11.8, -13.2], [-18.5, -14.2],
    [11.6, -13.3], [13.5, -13.9], [15.4, -13.4], [19.2, -14.1],
  ];
  for (const [tx, tz] of tuftCoords) {
    const tuft = new THREE.Group();
    tuft.position.set(tx, -0.04, tz);
    for (let b = 0; b < 7; b++) {
      const blade = new THREE.Mesh(bladeGeo, grassMat);
      blade.rotation.y = (b / 7) * Math.PI * 2;
      blade.rotation.x = 0.25 + (b % 3) * 0.14;
      blade.scale.y = 0.72 + (b % 3) * 0.26;
      tuft.add(blade);
    }
    group.add(tuft);
  }

  // Iconic Venice Beach lifeguard tower visible inside left vista behind the fence
  const tower = createLifeguardTower(assets, postMat);
  tower.position.set(-8.6, -0.08, -17.6);
  tower.rotation.y = 0.52;
  group.add(tower);

  // === 3. Real-Time Animated Sunset Ocean Shader (z = -17.0 .. -235) ===
  const oceanGeo = new THREE.PlaneGeometry(480, 220, 144, 72);
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uFogColor: { value: new THREE.Color('#73525b') },
      uFogDensity: { value: 0.0046 },
    },
  });

  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(0, -0.06, -127.0);
  group.add(ocean);

  // === 4. Distant Gliding Seagulls ===
  const gulls: SeagullRig[] = [];
  const gullDefs = [
    { cx: -6, cz: -34, rx: 14, rz: 6.5, y: 10.2, spd: 0.22, ph: 0.2, fSpd: 4.8 },
    { cx: 5, cz: -42, rx: 16, rz: 8.0, y: 11.8, spd: -0.18, ph: 1.9, fSpd: 4.3 },
    { cx: -14, cz: -28, rx: 11, rz: 5.5, y: 8.8, spd: 0.26, ph: 3.1, fSpd: 5.2 },
    { cx: 12, cz: -36, rx: 12, rz: 6.2, y: 12.6, spd: 0.16, ph: 4.4, fSpd: 4.0 },
    { cx: 0, cz: -52, rx: 19, rz: 7.5, y: 14.0, spd: -0.14, ph: 5.3, fSpd: 3.8 },
  ];
  for (const d of gullDefs) {
    const g = createSeagull();
    g.centerX = d.cx;
    g.centerZ = d.cz;
    g.radiusX = d.rx;
    g.radiusZ = d.rz;
    g.baseY = d.y;
    g.speed = d.spd;
    g.phase = d.ph;
    g.flapSpeed = d.fSpd;
    group.add(g.root);
    gulls.push(g);
  }

  return {
    group,
    update(_dt: number, elapsedS: number) {
      oceanMat.uniforms.uTime.value = elapsedS;
      sideProps.update(elapsedS);

      for (const g of gulls) {
        const a = g.phase + elapsedS * g.speed;
        const x = g.centerX + Math.cos(a) * g.radiusX;
        const z = g.centerZ + Math.sin(a) * g.radiusZ;
        const y = g.baseY + Math.sin(elapsedS * 0.8 + g.phase) * 0.55;
        const dx = -Math.sin(a) * g.radiusX * g.speed;
        const dz = Math.cos(a) * g.radiusZ * g.speed;
        g.root.position.set(x, y, z);
        g.root.rotation.y = Math.atan2(dx, dz);

        const flap = Math.sin(elapsedS * g.flapSpeed + g.phase * 2.0) * 0.34;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      }
    },
  };
}
