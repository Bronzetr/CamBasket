import * as THREE from 'three';
import { RIM_CENTER } from '../core/constants';
import type { Vec3 } from '../core/types';
import { createSoftParticleTexture } from './ProceduralTextures';

const BURST_POOL_SIZE = 180;
const DUST_COUNT = 90;

interface BurstParticle {
  alive: boolean;
  age: number;
  life: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
  drag: number;
}

/**
 * Lightweight pooled 3D VFX system for Sunset Court:
 *  - Ambient golden-hour dust motes drifting across the court
 *  - Golden swish spark burst + expanding shockwave ring
 *  - Warm make burst, rim sparks, backboard glass flash, floor dust
 *  - Rising blazing embers for 3+ shot streak ("ON FIRE!")
 */
export class CourtVFX {
  public readonly group = new THREE.Group();

  private readonly burstPool: BurstParticle[] = [];
  private readonly burstPos: Float32Array;
  private readonly burstCol: Float32Array;
  private readonly burstGeo: THREE.BufferGeometry;
  private poolCursor = 0;

  // Ambient floating golden dust motes
  private readonly dustPos: Float32Array;
  private readonly dustGeo: THREE.BufferGeometry;
  private readonly dustSeeds: Float32Array;

  // Expanding thin golden ring shockwave at rim on SWISH
  private readonly swishRing: THREE.Mesh;
  private readonly swishRingMat: THREE.MeshBasicMaterial;
  private swishRingAge = 99;

  // Crisp subtle impact flash ring on backboard glass
  private readonly bbFlash: THREE.Mesh;
  private readonly bbFlashMat: THREE.MeshBasicMaterial;
  private bbFlashAge = 99;

  constructor() {
    this.group.name = 'CourtVFX';
    const particleTex = createSoftParticleTexture();

    // Burst pool
    this.burstPos = new Float32Array(BURST_POOL_SIZE * 3);
    this.burstCol = new Float32Array(BURST_POOL_SIZE * 3);
    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      this.burstPool.push({
        alive: false,
        age: 0,
        life: 0.5,
        px: 0,
        py: -50,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        r: 1,
        g: 0.8,
        b: 0.4,
        gravity: 4.5,
        drag: 1.5,
      });
      this.burstPos[i * 3 + 1] = -50;
    }

    this.burstGeo = new THREE.BufferGeometry();
    this.burstGeo.setAttribute('position', new THREE.BufferAttribute(this.burstPos, 3));
    this.burstGeo.setAttribute('color', new THREE.BufferAttribute(this.burstCol, 3));

    const burstPoints = new THREE.Points(
      this.burstGeo,
      new THREE.PointsMaterial({
        size: 0.16,
        map: particleTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    burstPoints.frustumCulled = false;
    this.group.add(burstPoints);

    // Ambient golden-hour dust motes
    this.dustPos = new Float32Array(DUST_COUNT * 3);
    this.dustSeeds = new Float32Array(DUST_COUNT * 2);
    const dustCol = new Float32Array(DUST_COUNT * 3);
    for (let i = 0; i < DUST_COUNT; i++) {
      this.dustPos[i * 3] = (Math.random() - 0.5) * 16;
      this.dustPos[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      this.dustPos[i * 3 + 2] = -9.0 + Math.random() * 14.0;
      this.dustSeeds[i * 2] = Math.random() * Math.PI * 2;
      this.dustSeeds[i * 2 + 1] = 0.25 + Math.random() * 0.45;
      const warm = 0.55 + Math.random() * 0.35;
      dustCol[i * 3] = warm;
      dustCol[i * 3 + 1] = warm * 0.78;
      dustCol[i * 3 + 2] = warm * 0.5;
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));

    const dustPoints = new THREE.Points(
      this.dustGeo,
      new THREE.PointsMaterial({
        size: 0.085,
        map: particleTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    dustPoints.frustumCulled = false;
    this.group.add(dustPoints);

    // Expanding golden shockwave ring for SWISH
    this.swishRingMat = new THREE.MeshBasicMaterial({
      color: '#ffcf6e',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.swishRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.31, 40), this.swishRingMat);
    this.swishRing.rotation.x = -Math.PI / 2;
    this.swishRing.position.set(RIM_CENTER.x, RIM_CENTER.y, RIM_CENTER.z);
    this.swishRing.visible = false;
    this.group.add(this.swishRing);

    // Glass shimmer ring on backboard impact
    this.bbFlashMat = new THREE.MeshBasicMaterial({
      color: '#d8f1ff',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bbFlash = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.16, 28), this.bbFlashMat);
    this.bbFlash.visible = false;
    this.group.add(this.bbFlash);
  }

  private spawn(
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    life: number,
    gravity = 5.5,
    drag = 1.4,
  ): void {
    const p = this.burstPool[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % BURST_POOL_SIZE;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.px = px;
    p.py = py;
    p.pz = pz;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.r = r;
    p.g = g;
    p.b = b;
    p.gravity = gravity;
    p.drag = drag;
  }

  public triggerSwish(pos: Vec3 = RIM_CENTER): void {
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.8;
      const vy = -0.6 + Math.random() * 2.9;
      const gold = Math.random();
      const r = 1.4;
      const g = gold > 0.35 ? 0.96 : 1.18;
      const b = gold > 0.65 ? 0.72 : 0.32;
      this.spawn(
        pos.x + Math.cos(a) * 0.14,
        pos.y - 0.1 + (Math.random() - 0.5) * 0.16,
        pos.z + Math.sin(a) * 0.14,
        Math.cos(a) * spd,
        vy,
        Math.sin(a) * spd,
        r,
        g,
        b,
        0.55 + Math.random() * 0.45,
        4.4,
        1.7,
      );
    }
    this.swishRing.position.set(pos.x, pos.y - 0.04, pos.z);
    this.swishRingAge = 0;
    this.swishRing.visible = true;
  }

  public triggerMake(pos: Vec3 = RIM_CENTER): void {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.9 + Math.random() * 2.1;
      this.spawn(
        pos.x + Math.cos(a) * 0.12,
        pos.y - 0.08,
        pos.z + Math.sin(a) * 0.12,
        Math.cos(a) * spd,
        0.4 + Math.random() * 2.1,
        Math.sin(a) * spd,
        0.55,
        1.25,
        0.82,
        0.45 + Math.random() * 0.35,
        4.8,
        1.6,
      );
    }
  }

  public triggerRimHit(pos: Vec3): void {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.4;
      this.spawn(
        pos.x,
        pos.y,
        pos.z,
        Math.cos(a) * spd,
        0.6 + Math.random() * 2.0,
        Math.sin(a) * spd,
        1.35,
        0.72,
        0.32,
        0.24 + Math.random() * 0.22,
        7.8,
        2.2,
      );
    }
  }

  public triggerBackboardHit(pos: Vec3): void {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 1.6;
      this.spawn(
        pos.x,
        pos.y,
        -4.95,
        Math.cos(a) * spd,
        Math.sin(a) * spd * 0.8 + 0.4,
        0.8 + Math.random() * 1.2,
        1.05,
        1.25,
        1.45,
        0.22 + Math.random() * 0.2,
        2.8,
        2.5,
      );
    }
    this.bbFlash.position.set(pos.x, pos.y, -4.952);
    this.bbFlashAge = 0;
    this.bbFlash.visible = true;
  }

  public triggerFloorHit(pos: Vec3): void {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.2;
      this.spawn(
        pos.x,
        0.04,
        pos.z,
        Math.cos(a) * spd,
        0.35 + Math.random() * 0.8,
        Math.sin(a) * spd,
        0.85,
        0.68,
        0.52,
        0.35 + Math.random() * 0.25,
        1.2,
        3.2,
      );
    }
  }

  public emitFireEmber(pos: Vec3): void {
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawn(
        pos.x + Math.cos(a) * 0.08,
        pos.y + (Math.random() - 0.5) * 0.08,
        pos.z + Math.sin(a) * 0.08,
        (Math.random() - 0.5) * 0.65,
        0.7 + Math.random() * 1.15,
        (Math.random() - 0.5) * 0.65,
        1.55,
        0.52 + Math.random() * 0.55,
        0.14,
        0.28 + Math.random() * 0.22,
        -1.2, // buoyant rising ember!
        2.0,
      );
    }
  }

  public update(dt: number, elapsedS: number): void {
    // Update burst particles
    let anyActive = false;
    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      const p = this.burstPool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.burstPos[i * 3 + 1] = -50;
        this.burstCol[i * 3] = 0;
        this.burstCol[i * 3 + 1] = 0;
        this.burstCol[i * 3 + 2] = 0;
        anyActive = true;
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * dt;
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;

      const fade = Math.pow(1 - p.age / p.life, 1.35);
      this.burstPos[i * 3] = p.px;
      this.burstPos[i * 3 + 1] = p.py;
      this.burstPos[i * 3 + 2] = p.pz;
      this.burstCol[i * 3] = p.r * fade;
      this.burstCol[i * 3 + 1] = p.g * fade;
      this.burstCol[i * 3 + 2] = p.b * fade;
      anyActive = true;
    }
    if (anyActive) {
      (this.burstGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.burstGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    // Gentle ambient golden-hour dust mote drift
    for (let i = 0; i < DUST_COUNT; i++) {
      const phase = this.dustSeeds[i * 2];
      const spd = this.dustSeeds[i * 2 + 1];
      this.dustPos[i * 3] += Math.sin(elapsedS * 0.4 + phase) * 0.08 * dt;
      this.dustPos[i * 3 + 1] += Math.cos(elapsedS * 0.32 + phase * 1.4) * 0.05 * dt;
      this.dustPos[i * 3 + 2] += spd * 0.09 * dt;
      if (this.dustPos[i * 3 + 2] > 5.0) {
        this.dustPos[i * 3 + 2] = -9.0;
      }
    }
    (this.dustGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // Expanding SWISH shockwave ring
    if (this.swishRingAge < 0.55) {
      this.swishRingAge += dt;
      const t = Math.min(1, this.swishRingAge / 0.55);
      const scale = 1 + t * 2.85;
      this.swishRing.scale.set(scale, scale, 1);
      this.swishRingMat.opacity = (1 - t) * (1 - t) * 0.92;
      if (t >= 1) this.swishRing.visible = false;
    }

    // Glass backboard impact shimmer ring
    if (this.bbFlashAge < 0.28) {
      this.bbFlashAge += dt;
      const t = Math.min(1, this.bbFlashAge / 0.28);
      const scale = 1 + t * 1.85;
      this.bbFlash.scale.set(scale, scale, 1);
      this.bbFlashMat.opacity = (1 - t) * 0.72;
      if (t >= 1) this.bbFlash.visible = false;
    }
  }
}
