import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BALL_RADIUS } from '../core/constants';
import type { GameState, Quat, ShotInputState, Vec3 } from '../core/types';

const HAND_SCALE = 1.12; // Athletic adult hand proportions for a 24.2cm basketball
const PALM_CLEARANCE = 0.012; // Calibrated via scripts/verify-glb-fk.mjs (flush skin-on-leather contact!)

type FingerKey = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';

const FINGER_CHAINS: Record<FingerKey, readonly string[]> = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  index: [
    'index-finger-metacarpal',
    'index-finger-phalanx-proximal',
    'index-finger-phalanx-intermediate',
    'index-finger-phalanx-distal',
    'index-finger-tip',
  ],
  middle: [
    'middle-finger-metacarpal',
    'middle-finger-phalanx-proximal',
    'middle-finger-phalanx-intermediate',
    'middle-finger-phalanx-distal',
    'middle-finger-tip',
  ],
  ring: [
    'ring-finger-metacarpal',
    'ring-finger-phalanx-proximal',
    'ring-finger-phalanx-intermediate',
    'ring-finger-phalanx-distal',
    'ring-finger-tip',
  ],
  pinky: [
    'pinky-finger-metacarpal',
    'pinky-finger-phalanx-proximal',
    'pinky-finger-phalanx-intermediate',
    'pinky-finger-phalanx-distal',
    'pinky-finger-tip',
  ],
};

// Calibrated per-finger FK curl angles (radians) matching the 0.121m basketball sphere!
// Verified by scripts/verify-glb-fk.mjs: all 10 fingertips sit at 5.9–11.9mm bone clearance.
const GRIP_CURLS: Record<FingerKey, readonly number[]> = {
  thumb: [-0.22, 0.18, 0.22], // [metacarpal, proximal, distal]
  index: [0.42, 0.36, 0.26], // [proximal, intermediate, distal]
  middle: [0.46, 0.4, 0.28],
  ring: [0.4, 0.34, 0.24],
  pinky: [0.3, 0.26, 0.18],
};

// Draped relaxed "hand in the cookie jar" follow-through curls
const GOOSENECK_CURLS: Record<FingerKey, readonly number[]> = {
  thumb: [-0.04, 0.22, 0.24],
  index: [0.5, 0.56, 0.4],
  middle: [0.5, 0.56, 0.4],
  ring: [0.5, 0.56, 0.4],
  pinky: [0.46, 0.5, 0.36],
};

// Natural open relaxed hand (release peel-off / flight)
const OPEN_CURLS: Record<FingerKey, readonly number[]> = {
  thumb: [-0.26, 0.04, 0.06],
  index: [0.06, 0.08, 0.06],
  middle: [0.07, 0.09, 0.07],
  ring: [0.08, 0.1, 0.08],
  pinky: [0.09, 0.11, 0.08],
};

interface FingerChainData {
  key: FingerKey;
  bones: THREE.Object3D[];
  bindP: THREE.Vector3[];
  bindQ: THREE.Quaternion[];
  relP: THREE.Vector3[];
  relQ: THREE.Quaternion[];
}

interface RealHandRig {
  isRight: boolean;
  handAnchor: THREE.Group;
  modelRoot: THREE.Object3D;
  wristBone: THREE.Object3D;
  wristPosInRig: THREE.Vector3;
  chains: FingerChainData[];
  forearmGroup: THREE.Group;
  sleeveMesh: THREE.Mesh;
  cuffMesh: THREE.Mesh;
  elbowAnchor: THREE.Vector3;
}

function createSkinMicroNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < size * size; i++) {
    const nx = (rand() - 0.5) * 0.28;
    const ny = (rand() - 0.5) * 0.28;
    d[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    d[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    d[i * 4 + 2] = 248;
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function createWovenFabricBumpTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      ctx.fillStyle = ((x + y) / 4) % 2 === 0 ? '#a8a8a8' : '#525252';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/**
 * First-person basketball shooting rig driven by TRUE Forward Kinematics (FK)
 * across the flat 25-bone WebXR SkinnedMesh skeletons (`left.glb` & `right.glb`).
 * Every single finger phalanx and fingertip physically curls around the pebbled
 * leather sphere in IDLE/AIMING, rolls off naturally during RELEASE, and drapes
 * gracefully in the gooseneck follow-through!
 */
export class FirstPersonHands {
  public readonly group = new THREE.Group();

  private readonly rig = new THREE.Group();
  private readonly ballSocket = new THREE.Object3D();
  private readonly rightArm: RealHandRig;
  private readonly leftArm: RealHandRig;

  private smoothElev = 0;
  private smoothAim = 0;
  private smoothCharge = 0;
  private followThroughTimer = 0;
  private time = 0;
  private releaseActive = false;
  private releaseProgress = 0;
  private releaseStartRigPos = new THREE.Vector3();
  private releaseTargetRigPos = new THREE.Vector3();
  private catchPopTimer = 0;

  // Reusable scratch math objects (zero per-frame heap churn)
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly axisY = new THREE.Vector3(0, 1, 0);
  private readonly tmpN = new THREE.Vector3();
  private readonly tmpY = new THREE.Vector3();
  private readonly tmpX = new THREE.Vector3();
  private readonly tmpBasis = new THREE.Matrix4();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpRot = new THREE.Quaternion();
  private readonly tmpRel = new THREE.Vector3();
  private readonly targetVec = new THREE.Vector3();

  // Smoothed hand tangent normals
  private readonly rNormal = new THREE.Vector3(0.28, -0.58, 0.76).normalize();
  private readonly rUp = new THREE.Vector3(-0.08, 1.0, 0.14).normalize();
  private readonly lNormal = new THREE.Vector3(-0.92, -0.1, 0.37).normalize();
  private readonly lUp = new THREE.Vector3(0.14, 1.0, -0.08).normalize();

  private constructor(leftScene: THREE.Object3D, rightScene: THREE.Object3D) {
    this.group.name = 'FirstPersonHands';
    this.group.add(this.rig);

    const skinNormal = createSkinMicroNormalTexture();
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: '#c68762',
      normalMap: skinNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.6,
      metalness: 0.01,
      sheen: 0.42,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#ff7d52'),
      clearcoat: 0.06,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.92,
    });
    const fabricBump = createWovenFabricBumpTexture();
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: '#191a24',
      bumpMap: fabricBump,
      bumpScale: 0.002,
      roughness: 0.88,
      metalness: 0.04,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: '#f06429',
      bumpMap: fabricBump,
      bumpScale: 0.0018,
      roughness: 0.64,
      metalness: 0.08,
    });

    this.rig.add(this.ballSocket);

    // Right shooting arm: black NBA shooter sleeve + orange cuff
    this.rightArm = this.setupHand(
      rightScene,
      true,
      skinMat,
      sleeveMat,
      accentMat,
      0.03,
      new THREE.Vector3(0.24, -0.44, 0.36),
    );
    // Left guide arm: bare athletic forearm + slim orange wrist tape
    this.leftArm = this.setupHand(
      leftScene,
      false,
      skinMat,
      skinMat,
      accentMat,
      0.014,
      new THREE.Vector3(-0.26, -0.42, 0.34),
    );

    for (const arm of [this.rightArm, this.leftArm]) {
      this.rig.add(arm.handAnchor);
      this.rig.add(arm.forearmGroup);
    }

    this.applyPoseImmediate();
  }

  public static async create(): Promise<FirstPersonHands> {
    const loader = new GLTFLoader();
    const [leftGltf, rightGltf] = await Promise.all([
      loader.loadAsync('./models/hands/left.glb'),
      loader.loadAsync('./models/hands/right.glb'),
    ]);
    return new FirstPersonHands(leftGltf.scene, rightGltf.scene);
  }

  private setupHand(
    gltfScene: THREE.Object3D,
    isRight: boolean,
    skinMat: THREE.Material,
    forearmMat: THREE.Material,
    accentMat: THREE.Material,
    cuffHeight: number,
    elbowAnchor: THREE.Vector3,
  ): RealHandRig {
    const handAnchor = new THREE.Group();
    const modelRoot = gltfScene;
    modelRoot.scale.setScalar(HAND_SCALE);

    const byName = new Map<string, THREE.Object3D>();
    let wristBone: THREE.Object3D | null = null;

    modelRoot.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        sm.material = skinMat;
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.frustumCulled = false;
      }
      if (obj.name) {
        byName.set(obj.name, obj);
        if (obj.name === 'wrist') wristBone = obj;
      }
    });

    if (!wristBone) {
      throw new Error(`Missing 'wrist' bone in ${isRight ? 'right' : 'left'}.glb`);
    }

    // Build flat-skeleton FK chains from bind-pose transforms
    const chains: FingerChainData[] = [];
    for (const key of ['thumb', 'index', 'middle', 'ring', 'pinky'] as FingerKey[]) {
      const names = FINGER_CHAINS[key];
      const bones = names.map((n) => {
        const b = byName.get(n);
        if (!b) throw new Error(`Missing bone '${n}' in ${isRight ? 'right' : 'left'}.glb`);
        return b;
      });
      const bindP = bones.map((b) => b.position.clone());
      const bindQ = bones.map((b) => b.quaternion.clone());
      const relP = [new THREE.Vector3()];
      const relQ = [new THREE.Quaternion()];

      for (let i = 1; i < bones.length; i++) {
        const invPrev = bindQ[i - 1].clone().invert();
        relP.push(bindP[i].clone().sub(bindP[i - 1]).applyQuaternion(invPrev));
        relQ.push(invPrev.clone().multiply(bindQ[i]));
      }
      chains.push({ key, bones, bindP, bindQ, relP, relQ });
    }

    // Exact alignment verified from inspect-hand-glb.mjs & verify-glb-fk.mjs
    const backOut = isRight ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-1, 0, 0);
    const fingerFwd = new THREE.Vector3(0, -1, 0);
    const xAxis = new THREE.Vector3().crossVectors(fingerFwd, backOut).normalize();

    const glbBasis = new THREE.Matrix4().makeBasis(xAxis, fingerFwd, backOut);
    const alignQuat = new THREE.Quaternion().setFromRotationMatrix(glbBasis).invert();
    modelRoot.quaternion.copy(alignQuat);

    const palmInnerGlb = isRight
      ? new THREE.Vector3(0.026, -0.008, 0.006)
      : new THREE.Vector3(-0.025, -0.008, 0.006);
    modelRoot.position.copy(palmInnerGlb).multiplyScalar(-HAND_SCALE).applyQuaternion(alignQuat);

    handAnchor.add(modelRoot);

    const forearmGroup = new THREE.Group();
    const sleeveMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0255, 0.044, 1.0, 20),
      forearmMat,
    );
    forearmGroup.add(sleeveMesh);

    const cuffMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0268, 0.0278, cuffHeight, 20),
      accentMat,
    );
    forearmGroup.add(cuffMesh);

    return {
      isRight,
      handAnchor,
      modelRoot,
      wristBone,
      wristPosInRig: new THREE.Vector3(),
      chains,
      forearmGroup,
      sleeveMesh,
      cuffMesh,
      elbowAnchor,
    };
  }

  /**
   * Solves true Forward Kinematics down each flat WebXR finger chain so rotating
   * proximal/intermediate/distal bones physically moves every child phalanx & tip!
   *
   * Verified axes (both left.glb and right.glb):
   *  - rotateX(-curl) bends fingertips cleanly INWARD toward the palm!
   *  - rotateY(splay) fans fingers outward across the leather.
   */
  private poseHandFK(
    arm: RealHandRig,
    gripT: number,
    gooseneckT: number,
    splayBoost = 1.0,
  ): void {
    const splaySign = arm.isRight ? 1 : -1;
    const baseSplays: Record<FingerKey, number> = {
      thumb: 0,
      index: -splaySign * 0.14 * splayBoost,
      middle: -splaySign * 0.03 * splayBoost,
      ring: splaySign * 0.06 * splayBoost,
      pinky: splaySign * 0.16 * splayBoost,
    };

    for (const c of arm.chains) {
      const openArr = OPEN_CURLS[c.key];
      const gripArr = GRIP_CURLS[c.key];
      const gooseArr = GOOSENECK_CURLS[c.key];

      const curP = this.tmpP.copy(c.bindP[0]);
      const curQ = this.tmpQ.copy(c.bindQ[0]);

      if (c.key === 'thumb') {
        const mcCurl = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(openArr[0], gripArr[0], gripT),
          gooseArr[0],
          gooseneckT,
        );
        if (Math.abs(mcCurl) > 0.0001) {
          this.tmpRot.setFromAxisAngle(this.axisX, -mcCurl);
          curQ.multiply(this.tmpRot);
        }
      }

      c.bones[0].position.copy(curP);
      c.bones[0].quaternion.copy(curQ);

      const splay = baseSplays[c.key] * THREE.MathUtils.lerp(0.65, 1.0, Math.max(gripT, gooseneckT));

      for (let i = 1; i < c.bones.length; i++) {
        this.tmpRel.copy(c.relP[i]).applyQuaternion(curQ);
        curP.add(this.tmpRel);
        curQ.multiply(c.relQ[i]);

        if (i < c.bones.length - 1) {
          const idx = c.key === 'thumb' ? i : i - 1;
          const curl = THREE.MathUtils.lerp(
            THREE.MathUtils.lerp(openArr[idx], gripArr[idx], gripT),
            gooseArr[idx],
            gooseneckT,
          );
          if (Math.abs(curl) > 0.0001) {
            this.tmpRot.setFromAxisAngle(this.axisX, -curl);
            curQ.multiply(this.tmpRot);
          }
          if (i === 1 && c.key !== 'thumb' && Math.abs(splay) > 0.0001) {
            this.tmpRot.setFromAxisAngle(this.axisY, splay);
            curQ.multiply(this.tmpRot);
          }
        }

        c.bones[i].position.copy(curP);
        c.bones[i].quaternion.copy(curQ);
      }
    }
  }

  private placeHandOnSphere(
    arm: RealHandRig,
    normalDir: THREE.Vector3,
    fingerUpHint: THREE.Vector3,
    openOffset: number,
    wristFlexRad = 0,
  ): void {
    this.tmpN.copy(normalDir).normalize();
    const d = fingerUpHint.dot(this.tmpN);
    this.tmpY.copy(fingerUpHint).addScaledVector(this.tmpN, -d);
    if (this.tmpY.lengthSq() < 1e-6) {
      this.tmpY.set(0, 1, 0);
    }
    this.tmpY.normalize();
    this.tmpX.crossVectors(this.tmpY, this.tmpN).normalize();

    const palmDist = BALL_RADIUS + PALM_CLEARANCE + openOffset;
    arm.handAnchor.position.copy(this.tmpN).multiplyScalar(palmDist);
    this.tmpBasis.makeBasis(this.tmpX, this.tmpY, this.tmpN);
    arm.handAnchor.quaternion.setFromRotationMatrix(this.tmpBasis);

    arm.handAnchor.updateMatrixWorld(true);
    if (Math.abs(wristFlexRad) > 0.001) {
      arm.wristBone.getWorldPosition(this.tmpA);
      this.rig.worldToLocal(this.tmpA);
      const shift = this.tmpMid.copy(arm.handAnchor.position).sub(this.tmpA);
      const qFlex = this.tmpQ.setFromAxisAngle(this.tmpX, wristFlexRad);
      shift.applyQuaternion(qFlex);
      arm.handAnchor.position.copy(this.tmpA).add(shift);
      arm.handAnchor.quaternion.premultiply(qFlex);
      arm.handAnchor.updateMatrixWorld(true);
    }

    arm.wristBone.getWorldPosition(arm.wristPosInRig);
    this.rig.worldToLocal(arm.wristPosInRig);

    this.tmpDir.subVectors(arm.wristPosInRig, arm.elbowAnchor);
    const rawLen = Math.max(this.tmpDir.length(), 0.05);
    this.tmpDir.divideScalar(rawLen);
    const len = rawLen + 0.024;

    this.tmpMid.copy(arm.elbowAnchor).addScaledVector(this.tmpDir, len * 0.5);
    arm.forearmGroup.position.copy(this.tmpMid);
    arm.forearmGroup.quaternion.setFromUnitVectors(this.upVec, this.tmpDir);

    arm.sleeveMesh.scale.set(1, len, 1);
    arm.cuffMesh.position.set(0, len * 0.5 - 0.032, 0);
  }

  public beginReleaseExtension(targetWorldPos: Vec3): void {
    this.releaseActive = true;
    this.releaseProgress = 0;
    this.followThroughTimer = 0;
    this.releaseStartRigPos.copy(this.rig.position);

    this.tmpA.set(targetWorldPos.x, targetWorldPos.y, targetWorldPos.z);
    if (this.group.parent) {
      this.group.parent.updateMatrixWorld(true);
      this.group.parent.worldToLocal(this.tmpA);
    }
    this.releaseTargetRigPos.copy(this.tmpA);
  }

  public triggerGooseneckSnap(): void {
    this.releaseActive = false;
    this.followThroughTimer = 0.72;
  }

  public reset(): void {
    this.releaseActive = false;
    this.releaseProgress = 0;
    this.followThroughTimer = 0;
    this.catchPopTimer = 0.34;
    this.applyPoseImmediate();
  }

  private applyPoseImmediate(): void {
    this.rig.position.set(0.055, -0.22, -0.6);
    this.rig.rotation.set(0, 0, 0);
    this.ballSocket.position.set(0, 0, 0);
    this.ballSocket.rotation.set(0, 0, 0);
    this.rig.updateMatrixWorld(true);

    this.rNormal.set(0.28, -0.58, 0.76).normalize();
    this.rUp.set(-0.08, 1.0, 0.14).normalize();
    this.lNormal.set(-0.92, -0.1, 0.37).normalize();
    this.lUp.set(0.14, 1.0, -0.08).normalize();

    this.poseHandFK(this.rightArm, 1.0, 0, 1.0);
    this.poseHandFK(this.leftArm, 1.0, 0, 0.92);
    this.placeHandOnSphere(this.rightArm, this.rNormal, this.rUp, 0, 0);
    this.placeHandOnSphere(this.leftArm, this.lNormal, this.lUp, 0, 0);
  }

  public update(
    dt: number,
    state: GameState,
    input: ShotInputState,
    releaseSurgeProgress = 0,
  ): void {
    this.time += dt;

    if (this.catchPopTimer > 0) {
      this.catchPopTimer = Math.max(0, this.catchPopTimer - dt);
    }

    const elevTarget = state === 'AIMING' ? input.armElevation01 : 0;
    const aimTarget =
      state === 'AIMING' || state === 'IDLE' || state === 'RELEASE'
        ? input.aimHorizontalOffset
        : 0;
    const chargeTarget = state === 'AIMING' ? input.chargePower01 : 0;

    this.smoothElev += (elevTarget - this.smoothElev) * (1 - Math.exp(-15 * dt));
    this.smoothAim += (aimTarget - this.smoothAim) * (1 - Math.exp(-12 * dt));
    this.smoothCharge += (chargeTarget - this.smoothCharge) * (1 - Math.exp(-12 * dt));

    const nLerp = 1 - Math.exp(-14 * dt);

    if (this.releaseActive && state === 'RELEASE') {
      // 85ms explosive jump-shot push & smooth fingertip roll-off
      this.releaseProgress = Math.min(1, releaseSurgeProgress);
      const e = 1 - Math.pow(1 - this.releaseProgress, 2.5);

      this.rig.position.lerpVectors(this.releaseStartRigPos, this.releaseTargetRigPos, e);
      this.rig.rotation.z = -this.smoothAim * 0.04;
      this.ballSocket.position.set(0, 0, 0);
      this.ballSocket.rotation.x = THREE.MathUtils.lerp(0.24, 0, e);
      this.rig.updateMatrixWorld(true);

      this.rightArm.elbowAnchor.set(0.22, THREE.MathUtils.lerp(-0.44, -0.3, e), 0.34);
      this.leftArm.elbowAnchor.set(-0.24, THREE.MathUtils.lerp(-0.42, -0.34, e), 0.34);

      this.targetVec.set(0.06, -0.32, 0.94).normalize();
      this.rNormal.lerp(this.targetVec, nLerp).normalize();
      this.targetVec.set(-0.04, 1.0, 0.12).normalize();
      this.rUp.lerp(this.targetVec, nLerp).normalize();

      // Left guide hand smoothly peels off to the left side
      this.targetVec.set(-0.96, -0.04, 0.28).normalize();
      this.lNormal.lerp(this.targetVec, nLerp).normalize();
      this.targetVec.set(0.1, 1.0, -0.04).normalize();
      this.lUp.lerp(this.targetVec, nLerp).normalize();

      // Shooting fingers uncurl smoothly into fingertip push & downward wrist snap
      this.poseHandFK(this.rightArm, 1.0 - 0.7 * e, 0.45 * e, 1.08);
      this.poseHandFK(this.leftArm, 1.0 - 0.9 * e, 0, 0.9);
      this.placeHandOnSphere(this.rightArm, this.rNormal, this.rUp, 0.015 * e, -0.85 * e);
      this.placeHandOnSphere(this.leftArm, this.lNormal, this.lUp, 0.062 * e, 0);
    } else if (this.followThroughTimer > 0) {
      // Iconic downward-dropped gooseneck follow-through held crisp then relaxing down
      this.followThroughTimer = Math.max(0, this.followThroughTimer - dt);
      const tLeft = this.followThroughTimer / 0.72;
      const dropPhase = Math.max(0, 1 - tLeft * 1.45);
      const holdEase = Math.sin(Math.min(1, tLeft * 3.2) * (Math.PI * 0.5));

      this.rig.position.set(
        this.releaseTargetRigPos.x + this.smoothAim * 0.03,
        THREE.MathUtils.lerp(this.releaseTargetRigPos.y + 0.08, -0.36, dropPhase * dropPhase),
        THREE.MathUtils.lerp(this.releaseTargetRigPos.z - 0.08, -0.6, dropPhase),
      );
      this.rig.rotation.z = 0;
      this.rig.updateMatrixWorld(true);

      this.targetVec.set(0.06, -0.28, 0.96).normalize();
      this.rNormal.lerp(this.targetVec, nLerp).normalize();
      this.targetVec.set(-0.04, 1.0, 0.12).normalize();
      this.rUp.lerp(this.targetVec, nLerp).normalize();

      this.rightArm.elbowAnchor.set(0.21, -0.28, 0.34);
      this.leftArm.elbowAnchor.set(-0.26, -0.4, 0.34);

      this.poseHandFK(this.rightArm, 0.0, holdEase, 1.0);
      this.poseHandFK(this.leftArm, 0.05, 0.0, 0.85);
      this.placeHandOnSphere(this.rightArm, this.rNormal, this.rUp, 0.048, -2.38 * holdEase);
      this.placeHandOnSphere(this.leftArm, this.lNormal, this.lUp, 0.078, 0);
    } else if (state === 'FLIGHT') {
      const k = 1 - Math.exp(-8 * dt);
      this.rig.position.lerp(this.tmpA.set(0.04, -0.52, -0.64), k);
      this.rig.updateMatrixWorld(true);
      this.poseHandFK(this.rightArm, 0.12, 0.15, 0.9);
      this.poseHandFK(this.leftArm, 0.08, 0.0, 0.85);
      this.placeHandOnSphere(this.rightArm, this.rNormal, this.rUp, 0.055, -0.2);
      this.placeHandOnSphere(this.leftArm, this.lNormal, this.lUp, 0.078, 0);
    } else {
      // Alive IDLE triple-threat -> gather dip -> loaded off-center AIMING set-point
      const idleBob = state === 'IDLE' ? Math.sin(this.time * 2.0) * 0.008 : 0;
      const idleSwayX = state === 'IDLE' ? Math.sin(this.time * 1.15) * 0.005 : 0;
      // Athletic gather dip as player loads into the jump shot
      const dip =
        state === 'AIMING'
          ? Math.sin(Math.min(1, this.smoothElev * 2.0) * Math.PI) * -0.042
          : 0;
      // Subtle loaded muscle micro-tremor near peak charge
      const tension =
        state === 'AIMING' && this.smoothCharge > 0.7
          ? Math.sin(this.time * 18.0) * 0.0022 * ((this.smoothCharge - 0.7) / 0.3)
          : 0;

      const catchT = this.catchPopTimer / 0.34;
      const catchOffset = this.catchPopTimer > 0 ? -Math.pow(catchT, 2) * 0.18 : 0;
      const gripClose = this.catchPopTimer > 0 ? THREE.MathUtils.lerp(1.0, 0.35, catchT) : 1.0;

      const rx =
        THREE.MathUtils.lerp(0.055, 0.155, this.smoothElev) +
        this.smoothAim * 0.13 +
        idleSwayX +
        tension;
      const ry =
        THREE.MathUtils.lerp(-0.22, -0.025, this.smoothElev) +
        idleBob +
        dip +
        catchOffset +
        tension * 0.6;
      const rz = THREE.MathUtils.lerp(-0.6, -0.54, this.smoothElev);

      this.rig.position.set(rx, ry, rz);
      this.rig.rotation.z = -this.smoothAim * 0.05;
      this.ballSocket.position.set(0, 0, 0);
      // Slight realistic backward tilt in the shooting pocket as shot loads
      this.ballSocket.rotation.x = this.smoothElev * 0.24;
      this.rig.updateMatrixWorld(true);

      // Right shooting hand slides from rear-bottom -> directly underneath like a waiter's tray
      this.targetVec
        .set(
          THREE.MathUtils.lerp(0.28, 0.16, this.smoothElev),
          THREE.MathUtils.lerp(-0.58, -0.78, this.smoothElev),
          THREE.MathUtils.lerp(0.76, 0.6, this.smoothElev),
        )
        .normalize();
      this.rNormal.lerp(this.targetVec, nLerp).normalize();

      this.targetVec
        .set(
          THREE.MathUtils.lerp(-0.08, -0.05, this.smoothElev),
          1.0,
          THREE.MathUtils.lerp(0.14, 0.35, this.smoothElev),
        )
        .normalize();
      this.rUp.lerp(this.targetVec, nLerp).normalize();

      // Left guide hand cradles the left panel cleanly
      this.targetVec
        .set(
          THREE.MathUtils.lerp(-0.92, -0.95, this.smoothElev),
          THREE.MathUtils.lerp(-0.1, -0.04, this.smoothElev),
          THREE.MathUtils.lerp(0.37, 0.3, this.smoothElev),
        )
        .normalize();
      this.lNormal.lerp(this.targetVec, nLerp).normalize();

      this.targetVec
        .set(
          THREE.MathUtils.lerp(0.14, 0.1, this.smoothElev),
          1.0,
          THREE.MathUtils.lerp(-0.08, -0.04, this.smoothElev),
        )
        .normalize();
      this.lUp.lerp(this.targetVec, nLerp).normalize();

      this.rightArm.elbowAnchor.set(0.24, -0.44, 0.36);
      this.leftArm.elbowAnchor.set(-0.26, -0.42, 0.34);

      const splayLoad = THREE.MathUtils.lerp(0.95, 1.08, this.smoothElev);
      this.poseHandFK(this.rightArm, gripClose, 0, splayLoad);
      this.poseHandFK(this.leftArm, gripClose, 0, 0.92);
      this.placeHandOnSphere(this.rightArm, this.rNormal, this.rUp, 0, 0);
      this.placeHandOnSphere(this.leftArm, this.lNormal, this.lUp, 0, 0);
    }

    this.rig.updateMatrixWorld(true);
  }

  public getBallWorldPose(): { position: Vec3; rotation: Quat } {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    this.ballSocket.getWorldPosition(p);
    this.ballSocket.getWorldQuaternion(q);
    return {
      position: { x: p.x, y: p.y, z: p.z },
      rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
    };
  }
}
