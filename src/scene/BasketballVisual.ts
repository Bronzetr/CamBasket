import * as THREE from 'three';
import { BALL_RADIUS } from '../core/constants';
import type { Quat, Vec3 } from '../core/types';
import {
  createPhotorealBasketballTextures,
  type PolyHavenAssetBundle,
} from './PolyHavenAssets';

const TRAIL_POINTS = 28;

export class BasketballVisual {
  public readonly mesh: THREE.Mesh;
  public readonly trail: THREE.Mesh;

  private readonly trailBuffer: THREE.Vector3[] = [];
  private readonly trailPositions: Float32Array;
  private readonly trailColors: Float32Array;
  private readonly ballMat: THREE.MeshStandardMaterial;
  private trailActive = false;
  private onFire = false;

  private readonly tmpTan = new THREE.Vector3();
  private readonly tmpToCam = new THREE.Vector3();
  private readonly tmpSide = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();

  constructor(assets: PolyHavenAssetBundle) {
    const tex = createPhotorealBasketballTextures(assets.leather);
    this.ballMat = new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 1.15,
      emissive: new THREE.Color('#ff4e14'),
      emissiveIntensity: 0,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 48, 36), this.ballMat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'Basketball';

    // 3D camera-facing tapered glowing ribbon trail mesh
    const vertCount = TRAIL_POINTS * 2;
    this.trailPositions = new Float32Array(vertCount * 3);
    this.trailColors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    const tailColor = new THREE.Color('#ff4d1a');
    const midColor = new THREE.Color('#ff9a38');
    const headColor = new THREE.Color('#ffe888');
    const c = new THREE.Color();

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const t = i / (TRAIL_POINTS - 1);
      if (t < 0.55) {
        c.copy(tailColor).lerp(midColor, t / 0.55);
      } else {
        c.copy(midColor).lerp(headColor, (t - 0.55) / 0.45);
      }
      const fade = Math.pow(t, 1.8) * 0.72;
      for (let s = 0; s < 2; s++) {
        const vi = (i * 2 + s) * 3;
        this.trailColors[vi] = c.r * fade;
        this.trailColors[vi + 1] = c.g * fade;
        this.trailColors[vi + 2] = c.b * fade;
      }

      if (i < TRAIL_POINTS - 1) {
        const row = i * 2;
        indices.push(row, row + 1, row + 2);
        indices.push(row + 1, row + 3, row + 2);
      }
    }

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailColors, 3));
    trailGeo.setIndex(indices);

    this.trail = new THREE.Mesh(
      trailGeo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.trail.visible = false;
    this.trail.frustumCulled = false;
  }

  public syncTransform(pos: Vec3, quat: Quat): void {
    this.mesh.position.set(pos.x, pos.y, pos.z);
    this.mesh.quaternion.set(quat.x, quat.y, quat.z, quat.w);
  }

  public setOnFire(active: boolean): void {
    if (this.onFire === active) return;
    this.onFire = active;
    this.ballMat.emissiveIntensity = active ? 0.42 : 0;

    const tailColor = active ? new THREE.Color('#ff1c08') : new THREE.Color('#ff4d2e');
    const midColor = active ? new THREE.Color('#ff7b00') : new THREE.Color('#ff9d42');
    const headColor = active ? new THREE.Color('#fff5a8') : new THREE.Color('#ffe89a');
    const intensity = active ? 1.45 : 0.85;
    const c = new THREE.Color();

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const t = i / (TRAIL_POINTS - 1);
      if (t < 0.55) {
        c.copy(tailColor).lerp(midColor, t / 0.55);
      } else {
        c.copy(midColor).lerp(headColor, (t - 0.55) / 0.45);
      }
      const fade = Math.pow(t, active ? 1.25 : 1.6) * intensity;
      for (let s = 0; s < 2; s++) {
        const vi = (i * 2 + s) * 3;
        this.trailColors[vi] = c.r * fade;
        this.trailColors[vi + 1] = c.g * fade;
        this.trailColors[vi + 2] = c.b * fade;
      }
    }
    (this.trail.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  public setTrailEnabled(enabled: boolean): void {
    if (enabled && !this.trailActive) {
      this.trailBuffer.length = 0;
      const p = this.mesh.position.clone();
      for (let i = 0; i < TRAIL_POINTS; i++) {
        this.trailBuffer.push(p.clone());
      }
      this.trail.visible = true;
    } else if (!enabled) {
      this.trail.visible = false;
    }
    this.trailActive = enabled;
  }

  public pushTrailPoint(cameraPos?: THREE.Vector3): void {
    if (!this.trailActive) return;
    if (this.trailBuffer.length >= TRAIL_POINTS) {
      this.trailBuffer.shift();
    }
    this.trailBuffer.push(this.mesh.position.clone());
    this.writeRibbonBuffer(cameraPos);
  }

  public fadeTrailOut(): void {
    if (!this.trailActive) return;
    this.trail.visible = false;
    this.trailActive = false;
  }

  private writeRibbonBuffer(cameraPos?: THREE.Vector3): void {
    const cam = cameraPos ?? this.tmpPos.set(0, 1.66, 0);
    const posAttr = this.trail.geometry.getAttribute('position') as THREE.BufferAttribute;

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const curr = this.trailBuffer[i];
      const prev = this.trailBuffer[Math.max(0, i - 1)];
      const next = this.trailBuffer[Math.min(TRAIL_POINTS - 1, i + 1)];

      this.tmpTan.subVectors(next, prev);
      if (this.tmpTan.lengthSq() < 1e-6) {
        this.tmpTan.set(0, 1, 0);
      } else {
        this.tmpTan.normalize();
      }

      this.tmpToCam.subVectors(cam, curr).normalize();
      this.tmpSide.crossVectors(this.tmpTan, this.tmpToCam);
      if (this.tmpSide.lengthSq() < 1e-6) {
        this.tmpSide.set(1, 0, 0);
      } else {
        this.tmpSide.normalize();
      }

      const t = i / (TRAIL_POINTS - 1);
      const halfWidth = Math.pow(t, 0.9) * BALL_RADIUS * (this.onFire ? 0.92 : 0.56);

      const li = i * 2 * 3;
      this.trailPositions[li] = curr.x - this.tmpSide.x * halfWidth;
      this.trailPositions[li + 1] = curr.y - this.tmpSide.y * halfWidth;
      this.trailPositions[li + 2] = curr.z - this.tmpSide.z * halfWidth;

      const ri = (i * 2 + 1) * 3;
      this.trailPositions[ri] = curr.x + this.tmpSide.x * halfWidth;
      this.trailPositions[ri + 1] = curr.y + this.tmpSide.y * halfWidth;
      this.trailPositions[ri + 2] = curr.z + this.tmpSide.z * halfWidth;
    }

    posAttr.needsUpdate = true;
  }
}
