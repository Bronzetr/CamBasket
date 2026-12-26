import * as THREE from 'three';
import {
  BACKBOARD_CENTER,
  BACKBOARD_HEIGHT,
  BACKBOARD_THICKNESS,
  BACKBOARD_WIDTH,
  POLE_HALF_HEIGHT,
  POLE_POS,
  POLE_RADIUS,
  RIM_CENTER,
  RIM_RADIUS,
  RIM_TUBE_RADIUS,
} from '../core/constants';
import type { PolyHavenAssetBundle } from './PolyHavenAssets';
import { createBackboardDecalTexture } from './ProceduralTextures';

interface NetSegmentPair {
  a: number;
  b: number;
}

export class HoopAssembly {
  public readonly group = new THREE.Group();

  private readonly nodeCount: number;
  private readonly nodeBase: Float32Array;
  private readonly nodePos: Float32Array;
  private readonly nodeVel: Float32Array;
  private readonly nodeWeights: Float32Array;
  private readonly segPairs: NetSegmentPair[] = [];

  private readonly cordInstancedMesh: THREE.InstancedMesh;
  private readonly knotInstancedMesh: THREE.InstancedMesh;
  private readonly netActiveWeights: number[] = [];

  private swishEnergy = 0;
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(assets: PolyHavenAssetBundle) {
    this.group.name = 'HoopAssembly';

    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: '#2c303a',
      normalMap: assets.metal.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: assets.metal.roughnessMap,
      metalness: 0.86,
      roughness: 0.36,
      envMapIntensity: 1.4,
    });

    const aluMat = new THREE.MeshStandardMaterial({
      color: '#d4dae4',
      normalMap: assets.metal.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      metalness: 0.9,
      roughness: 0.22,
      envMapIntensity: 1.6,
    });

    const padMat = new THREE.MeshStandardMaterial({
      color: '#1b1d24',
      roughness: 0.84,
      metalness: 0.06,
    });

    const accentOrangeMat = new THREE.MeshStandardMaterial({
      color: '#e65a24',
      roughness: 0.55,
      metalness: 0.12,
    });

    // Concrete anchor footer with real Poly Haven Concrete PBR
    const footer = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.12, 0.76),
      new THREE.MeshStandardMaterial({
        map: assets.concrete.map,
        normalMap: assets.concrete.normalMap,
        roughnessMap: assets.concrete.roughnessMap,
        roughness: 0.92,
      }),
    );
    footer.position.set(POLE_POS.x, 0.06, POLE_POS.z);
    footer.receiveShadow = true;
    footer.castShadow = true;
    this.group.add(footer);

    // Main heavy-duty steel stanchion post
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(POLE_RADIUS, POLE_RADIUS * 1.15, POLE_HALF_HEIGHT * 2, 20),
      gunmetalMat,
    );
    pole.position.set(POLE_POS.x, POLE_POS.y, POLE_POS.z);
    pole.castShadow = true;
    pole.receiveShadow = true;
    this.group.add(pole);

    // Thick protective black wrap pad with sunset orange top band
    const polePad = new THREE.Mesh(
      new THREE.CylinderGeometry(POLE_RADIUS * 1.56, POLE_RADIUS * 1.56, 1.55, 18),
      padMat,
    );
    polePad.position.set(POLE_POS.x, 0.92, POLE_POS.z);
    polePad.castShadow = true;
    this.group.add(polePad);

    const padBand = new THREE.Mesh(
      new THREE.CylinderGeometry(POLE_RADIUS * 1.58, POLE_RADIUS * 1.58, 0.08, 18),
      accentOrangeMat,
    );
    padBand.position.set(POLE_POS.x, 1.66, POLE_POS.z);
    this.group.add(padBand);

    // Pole top cap & welded steel mounting collars
    const poleTopCap = new THREE.Mesh(
      new THREE.CylinderGeometry(POLE_RADIUS * 1.08, POLE_RADIUS * 1.08, 0.04, 18),
      gunmetalMat,
    );
    poleTopCap.position.set(POLE_POS.x, POLE_POS.y + POLE_HALF_HEIGHT, POLE_POS.z);
    this.group.add(poleTopCap);

    for (const collarY of [3.12, 2.46]) {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(POLE_RADIUS * 1.24, POLE_RADIUS * 1.24, 0.14, 18),
        gunmetalMat,
      );
      collar.position.set(POLE_POS.x, collarY, POLE_POS.z);
      collar.castShadow = true;
      this.group.add(collar);
    }

    // Rear H-frame mounted to the OUTER backboard steel frame (keeps shooter's square crystal-clear!)
    const rearZ = BACKBOARD_CENTER.z - BACKBOARD_THICKNESS / 2 - 0.032;
    const hTopY = BACKBOARD_CENTER.y + 0.42;
    const hBotY = BACKBOARD_CENTER.y - 0.36;
    for (const sx of [-0.62, 0.62]) {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.88, 0.05), gunmetalMat);
      vBar.position.set(sx, BACKBOARD_CENTER.y, rearZ);
      vBar.castShadow = true;
      this.group.add(vBar);
    }
    const lowerCross = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.05), gunmetalMat);
    lowerCross.position.set(0, hBotY, rearZ);
    lowerCross.castShadow = true;
    this.group.add(lowerCross);
    const upperCross = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.045, 0.045), gunmetalMat);
    upperCross.position.set(0, hTopY, rearZ);
    upperCross.castShadow = true;
    this.group.add(upperCross);

    // Exact endpoint-to-endpoint structural steel beam helper (zero floating joints!)
    const addSquareBeam = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      w: number,
      d: number,
      mat: THREE.Material,
    ) => {
      const len = a.distanceTo(b);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w, len, d), mat);
      beam.position.copy(a).add(b).multiplyScalar(0.5);
      const dir = new THREE.Vector3().subVectors(b, a).normalize();
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      beam.castShadow = true;
      beam.receiveShadow = true;
      this.group.add(beam);
    };

    const poleUpper = new THREE.Vector3(0, 3.12, POLE_POS.z);
    const poleLower = new THREE.Vector3(0, 2.46, POLE_POS.z);
    // Heavy horizontal main boom + center angled support strut (both anchored inside pole & lower crossbar!)
    addSquareBeam(
      new THREE.Vector3(0, 3.04, POLE_POS.z),
      new THREE.Vector3(0, hBotY, rearZ + 0.01),
      0.13,
      0.11,
      gunmetalMat,
    );
    addSquareBeam(
      new THREE.Vector3(0, 2.44, POLE_POS.z),
      new THREE.Vector3(0, hBotY, rearZ),
      0.085,
      0.085,
      gunmetalMat,
    );
    // Symmetric Upper & Lower V-braces welded cleanly into pole collars and rear H-frame corners
    for (const sx of [-0.62, 0.62]) {
      addSquareBeam(poleUpper, new THREE.Vector3(sx, hTopY, rearZ), 0.046, 0.046, gunmetalMat);
      addSquareBeam(poleLower, new THREE.Vector3(sx, hBotY, rearZ), 0.048, 0.048, gunmetalMat);
    }

    // Crystal-clear tempered glass backboard reflecting the real Poly Haven sunset HDRI
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#eef6ff',
      roughness: 0.04,
      metalness: 0.04,
      transmission: 0.84,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      ior: 1.52,
      thickness: 0.04,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 2.2,
    });
    const backboard = new THREE.Mesh(
      new THREE.BoxGeometry(BACKBOARD_WIDTH, BACKBOARD_HEIGHT, BACKBOARD_THICKNESS),
      glassMat,
    );
    backboard.position.set(BACKBOARD_CENTER.x, BACKBOARD_CENTER.y, BACKBOARD_CENTER.z);
    backboard.castShadow = true;
    backboard.receiveShadow = true;
    this.group.add(backboard);

    // Regulation painted border + shooter's square decal
    const decalTex = createBackboardDecalTexture();
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(BACKBOARD_WIDTH, BACKBOARD_HEIGHT),
      new THREE.MeshBasicMaterial({
        map: decalTex,
        transparent: true,
        depthWrite: false,
      }),
    );
    decal.position.set(
      BACKBOARD_CENTER.x,
      BACKBOARD_CENTER.y,
      BACKBOARD_CENTER.z + BACKBOARD_THICKNESS / 2 + 0.002,
    );
    this.group.add(decal);

    // Brushed aluminum perimeter frame rails
    const fT = 0.032;
    const fD = BACKBOARD_THICKNESS + 0.024;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(BACKBOARD_WIDTH + fT * 2, fT, fD), aluMat);
    topRail.position.set(0, BACKBOARD_CENTER.y + BACKBOARD_HEIGHT / 2 + fT * 0.4, BACKBOARD_CENTER.z);
    this.group.add(topRail);

    for (const side of [-1, 1]) {
      const sideRail = new THREE.Mesh(
        new THREE.BoxGeometry(fT, BACKBOARD_HEIGHT + fT, fD),
        aluMat,
      );
      sideRail.position.set(
        side * (BACKBOARD_WIDTH / 2 + fT * 0.4),
        BACKBOARD_CENTER.y,
        BACKBOARD_CENTER.z,
      );
      this.group.add(sideRail);
    }

    // Thick pro charcoal safety edge padding along bottom & lower corners
    const padDepth = BACKBOARD_THICKNESS + 0.045;
    const bottomPad = new THREE.Mesh(
      new THREE.BoxGeometry(BACKBOARD_WIDTH + 0.08, 0.07, padDepth),
      padMat,
    );
    bottomPad.position.set(0, BACKBOARD_CENTER.y - BACKBOARD_HEIGHT / 2 - 0.02, BACKBOARD_CENTER.z);
    this.group.add(bottomPad);

    for (const side of [-1, 1]) {
      const cornerPad = new THREE.Mesh(
        new THREE.BoxGeometry(0.068, 0.34, padDepth),
        padMat,
      );
      cornerPad.position.set(
        side * (BACKBOARD_WIDTH / 2 + 0.015),
        BACKBOARD_CENTER.y - BACKBOARD_HEIGHT / 2 + 0.14,
        BACKBOARD_CENTER.z,
      );
      this.group.add(cornerPad);
    }

    // Glossy powder-coated breakaway crimson-orange pro rim with real metal micro-normal
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#e83d17',
      normalMap: assets.metal.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      metalness: 0.68,
      roughness: 0.2,
      emissive: '#3b0b00',
      emissiveIntensity: 0.16,
      envMapIntensity: 1.6,
    });

    const rimRingR = RIM_RADIUS + RIM_TUBE_RADIUS;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(rimRingR, RIM_TUBE_RADIUS, 18, 48),
      rimMat,
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(RIM_CENTER.x, RIM_CENTER.y, RIM_CENTER.z);
    rim.castShadow = true;
    this.group.add(rim);

    // Compact spring-box housing plate directly under backboard mounting edge
    const springPlate = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.04), rimMat);
    springPlate.position.set(0, RIM_CENTER.y - 0.025, BACKBOARD_CENTER.z + BACKBOARD_THICKNESS / 2 + 0.02);
    springPlate.castShadow = true;
    this.group.add(springPlate);

    const neckBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.15), rimMat);
    neckBar.position.set(0, RIM_CENTER.y - 0.015, -4.87);
    neckBar.castShadow = true;
    this.group.add(neckBar);

    // 12 underside net-hook loops welded around the rim
    const hookCount = 12;
    for (let i = 0; i < hookCount; i++) {
      const a = (i / hookCount) * Math.PI * 2;
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0032, 6, 12), rimMat);
      hook.position.set(
        RIM_CENTER.x + Math.cos(a) * rimRingR,
        RIM_CENTER.y - RIM_TUBE_RADIUS - 0.005,
        RIM_CENTER.z + Math.sin(a) * rimRingR,
      );
      hook.rotation.y = -a;
      this.group.add(hook);
    }

    // Real 3D Volumetric Diamond-Lattice Cord Net (InstancedMesh cylinders + knot spheres)
    const netSegs = 12;
    const netRings = 5;
    const netHeight = 0.44;
    const topR = RIM_RADIUS + 0.005;
    const bottomR = 0.142;

    const nodesPerRing = netSegs;
    const totalRings = netRings + 1;
    this.nodeCount = totalRings * nodesPerRing;
    this.nodeBase = new Float32Array(this.nodeCount * 3);
    this.nodePos = new Float32Array(this.nodeCount * 3);
    this.nodeVel = new Float32Array(this.nodeCount * 3);
    this.nodeWeights = new Float32Array(this.nodeCount);

    const nodeIdx = (r: number, s: number) => r * nodesPerRing + ((s + nodesPerRing) % nodesPerRing);

    for (let r = 0; r < totalRings; r++) {
      const t = r / netRings;
      const rad =
        THREE.MathUtils.lerp(topR, bottomR, Math.pow(t, 0.84)) - Math.sin(t * Math.PI) * 0.02;
      const offset = (r % 2) * (Math.PI / netSegs);

      for (let s = 0; s < nodesPerRing; s++) {
        const angle = (s / nodesPerRing) * Math.PI * 2 + offset;
        const idx = nodeIdx(r, s);
        const x = RIM_CENTER.x + Math.cos(angle) * rad;
        const y = RIM_CENTER.y - 0.015 - t * netHeight;
        const z = RIM_CENTER.z + Math.sin(angle) * rad;
        this.nodeBase[idx * 3] = x;
        this.nodeBase[idx * 3 + 1] = y;
        this.nodeBase[idx * 3 + 2] = z;
        this.nodePos[idx * 3] = x;
        this.nodePos[idx * 3 + 1] = y;
        this.nodePos[idx * 3 + 2] = z;
        this.nodeWeights[idx] = t;
        this.netActiveWeights.push(t);
      }
    }

    for (let r = 0; r < netRings; r++) {
      for (let s = 0; s < nodesPerRing; s++) {
        const a = nodeIdx(r, s);
        const b1 = nodeIdx(r + 1, s);
        const b2 = nodeIdx(r + 1, s + (r % 2 === 0 ? -1 : 1));
        this.segPairs.push({ a, b: b1 });
        this.segPairs.push({ a, b: b2 });
      }
    }

    const cordMat = new THREE.MeshStandardMaterial({
      color: '#f5efe6',
      roughness: 0.84,
      metalness: 0.02,
      emissive: '#382a20',
      emissiveIntensity: 0.14,
    });

    const cordGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 1, 6, 1, false);
    this.cordInstancedMesh = new THREE.InstancedMesh(cordGeo, cordMat, this.segPairs.length);
    this.cordInstancedMesh.castShadow = true;
    this.cordInstancedMesh.frustumCulled = false;
    this.group.add(this.cordInstancedMesh);

    const knotGeo = new THREE.SphereGeometry(0.0068, 6, 6);
    this.knotInstancedMesh = new THREE.InstancedMesh(knotGeo, cordMat, this.nodeCount);
    this.knotInstancedMesh.frustumCulled = false;
    this.group.add(this.knotInstancedMesh);

    this.syncNetInstances();
  }

  public triggerSwish(impulse: { x: number; y: number; z: number }): void {
    this.swishEnergy = 1.0;
    const impLen = Math.hypot(impulse.x, impulse.y, impulse.z) || 1;
    const dx = impulse.x / impLen;
    const dz = impulse.z / impLen;

    for (let i = 0; i < this.nodeCount; i++) {
      const w = this.nodeWeights[i];
      if (w < 0.05) continue;
      const idx = i * 3;
      const bx = this.nodeBase[idx] - RIM_CENTER.x;
      const bz = this.nodeBase[idx + 2] - RIM_CENTER.z;
      const radLen = Math.hypot(bx, bz) || 1;
      const nx = bx / radLen;
      const nz = bz / radLen;

      const kick = w * (1.25 + (1 - w) * 0.7);
      this.nodeVel[idx] += nx * kick * 2.1 + dx * w * 1.15;
      this.nodeVel[idx + 1] += w * 1.65;
      this.nodeVel[idx + 2] += nz * kick * 2.1 + dz * w * 1.15;
    }
  }

  public update(dt: number): void {
    const stiffness = 34;
    const damping = 5.1;
    let anyMotion = false;

    for (let i = 0; i < this.nodeCount; i++) {
      const w = this.nodeWeights[i];
      if (w <= 0.001) continue;
      const idx = i * 3;
      for (let c = 0; c < 3; c++) {
        const disp = this.nodePos[idx + c] - this.nodeBase[idx + c];
        const vel = this.nodeVel[idx + c];
        const acc = -stiffness * disp - damping * vel;
        const nextVel = vel + acc * dt;
        const nextPos = this.nodePos[idx + c] + nextVel * dt;
        this.nodeVel[idx + c] = nextVel;
        this.nodePos[idx + c] = nextPos;
        if (Math.abs(disp) > 0.0005 || Math.abs(nextVel) > 0.002) {
          anyMotion = true;
        }
      }
    }

    if (this.swishEnergy > 0.001 || anyMotion) {
      this.swishEnergy = Math.max(0, this.swishEnergy - dt * 1.4);
      this.syncNetInstances();
    }
  }

  private syncNetInstances(): void {
    for (let i = 0; i < this.segPairs.length; i++) {
      const { a, b } = this.segPairs[i];
      const ia = a * 3;
      const ib = b * 3;

      this.tmpA.set(this.nodePos[ia], this.nodePos[ia + 1], this.nodePos[ia + 2]);
      this.tmpB.set(this.nodePos[ib], this.nodePos[ib + 1], this.nodePos[ib + 2]);

      this.tmpMid.addVectors(this.tmpA, this.tmpB).multiplyScalar(0.5);
      this.tmpDir.subVectors(this.tmpB, this.tmpA);
      const len = this.tmpDir.length();
      if (len < 0.0001) continue;
      this.tmpDir.divideScalar(len);

      this.tmpQuat.setFromUnitVectors(this.upVec, this.tmpDir);
      this.tmpScale.set(1, len, 1);
      this.tmpMat.compose(this.tmpMid, this.tmpQuat, this.tmpScale);
      this.cordInstancedMesh.setMatrixAt(i, this.tmpMat);
    }
    this.cordInstancedMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.nodeCount; i++) {
      const idx = i * 3;
      this.tmpMid.set(this.nodePos[idx], this.nodePos[idx + 1], this.nodePos[idx + 2]);
      this.tmpQuat.identity();
      const s = this.nodeWeights[i] > 0.05 ? 1 : 0.72;
      this.tmpScale.set(s, s, s);
      this.tmpMat.compose(this.tmpMid, this.tmpQuat, this.tmpScale);
      this.knotInstancedMesh.setMatrixAt(i, this.tmpMat);
    }
    this.knotInstancedMesh.instanceMatrix.needsUpdate = true;
  }
}
