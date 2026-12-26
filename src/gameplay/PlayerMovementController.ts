import {
  COURT_BOUNDS,
  MIN_POLE_STANDOFF,
  MIN_RIM_STANDOFF,
  PLAYER_MOVE_SPEED,
  POLE_POS,
  RIM_CENTER,
  SHOOTING_SPOTS,
  THREE_POINT_CORNER_X,
  THREE_POINT_RADIUS,
} from '../core/constants';
import type { GameState } from '../core/types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class PlayerMovementController {
  private x = SHOOTING_SPOTS[0].x;
  private z = SHOOTING_SPOTS[0].z;
  private vx = 0;
  private vz = 0;

  private glideTarget: { x: number; z: number } | null = null;
  private bobPhase = 0;
  private eyeBobY = 0;
  private lastStepIndex = 0;
  private pendingFootstep = false;

  private keys = {
    forward: false,
    back: false,
    left: false,
    right: false,
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      this.keys.forward = true;
      this.glideTarget = null;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
      this.keys.back = true;
      this.glideTarget = null;
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
      this.keys.left = true;
      this.glideTarget = null;
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
      this.keys.right = true;
      this.glideTarget = null;
    } else if (!e.repeat && e.code.startsWith('Digit')) {
      const num = e.code.slice(5);
      const spot = SHOOTING_SPOTS.find((s) => s.key === num);
      if (spot) {
        this.glideToSpot(spot.id);
      }
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      this.keys.forward = false;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
      this.keys.back = false;
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
      this.keys.left = false;
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
      this.keys.right = false;
    }
  };

  private readonly onBlur = (): void => {
    this.keys.forward = false;
    this.keys.back = false;
    this.keys.left = false;
    this.keys.right = false;
  };

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  public glideToSpot(spotId: string): void {
    const spot = SHOOTING_SPOTS.find((s) => s.id === spotId);
    if (!spot) return;
    this.glideTarget = { x: spot.x, z: spot.z };
  }

  public resetToFreeThrow(): void {
    this.x = SHOOTING_SPOTS[0].x;
    this.z = SHOOTING_SPOTS[0].z;
    this.vx = 0;
    this.vz = 0;
    this.glideTarget = null;
    this.eyeBobY = 0;
  }

  public update(dt: number, gameState: GameState): void {
    const canMove = gameState !== 'AIMING' && gameState !== 'ROUND_COMPLETE';
    let currentSpeed = 0;

    if (!canMove) {
      this.vx *= Math.exp(-16 * dt);
      this.vz *= Math.exp(-16 * dt);
      this.eyeBobY *= Math.exp(-12 * dt);
      return;
    }

    const inputFwd = (this.keys.forward ? 1 : 0) - (this.keys.back ? 1 : 0);
    const inputRight = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);

    if (inputFwd !== 0 || inputRight !== 0) {
      const len = Math.hypot(inputFwd, inputRight);
      const nf = inputFwd / len;
      const nr = inputRight / len;

      const toRimX = RIM_CENTER.x - this.x;
      const toRimZ = RIM_CENTER.z - this.z;
      const dist = Math.max(Math.hypot(toRimX, toRimZ), 0.25);
      const fwdX = toRimX / dist;
      const fwdZ = toRimZ / dist;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      const targetVx = (fwdX * nf + rightX * nr) * PLAYER_MOVE_SPEED;
      const targetVz = (fwdZ * nf + rightZ * nr) * PLAYER_MOVE_SPEED;
      const accel = 1 - Math.exp(-14 * dt);
      this.vx += (targetVx - this.vx) * accel;
      this.vz += (targetVz - this.vz) * accel;

      this.x += this.vx * dt;
      this.z += this.vz * dt;
      currentSpeed = Math.hypot(this.vx, this.vz);
    } else if (this.glideTarget) {
      const dx = this.glideTarget.x - this.x;
      const dz = this.glideTarget.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.025) {
        this.x = this.glideTarget.x;
        this.z = this.glideTarget.z;
        this.vx = 0;
        this.vz = 0;
        this.glideTarget = null;
      } else {
        const k = 1 - Math.exp(-10 * dt);
        const stepX = dx * k;
        const stepZ = dz * k;
        this.x += stepX;
        this.z += stepZ;
        currentSpeed = Math.min(Math.hypot(stepX, stepZ) / Math.max(dt, 0.001), PLAYER_MOVE_SPEED);
      }
    } else {
      const decel = Math.exp(-12 * dt);
      this.vx *= decel;
      this.vz *= decel;
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      currentSpeed = Math.hypot(this.vx, this.vz);
    }

    this.constrainToCourt();

    // Subtle rhythmic footstep bob when walking
    if (currentSpeed > 0.25) {
      this.bobPhase += dt * (6.5 + currentSpeed * 1.15);
      const bobScale = clamp(currentSpeed / PLAYER_MOVE_SPEED, 0, 1);
      this.eyeBobY = Math.sin(this.bobPhase) * 0.022 * bobScale;
      if (currentSpeed > 0.65) {
        const stepIdx = Math.floor(this.bobPhase / Math.PI);
        if (stepIdx !== this.lastStepIndex) {
          this.lastStepIndex = stepIdx;
          this.pendingFootstep = true;
        }
      }
    } else {
      this.eyeBobY *= Math.exp(-12 * dt);
    }
  }

  private constrainToCourt(): void {
    this.x = clamp(this.x, COURT_BOUNDS.minX, COURT_BOUNDS.maxX);
    this.z = clamp(this.z, COURT_BOUNDS.minZ, COURT_BOUNDS.maxZ);

    // Keep minimum standoff from under the rim
    const rdx = this.x - RIM_CENTER.x;
    const rdz = this.z - RIM_CENTER.z;
    const rDist = Math.hypot(rdx, rdz);
    if (rDist < MIN_RIM_STANDOFF) {
      const nx = rDist > 0.001 ? rdx / rDist : 0;
      const nz = rDist > 0.001 ? rdz / rDist : 1;
      this.x = RIM_CENTER.x + nx * MIN_RIM_STANDOFF;
      this.z = RIM_CENTER.z + nz * MIN_RIM_STANDOFF;
    }

    // Keep minimum standoff from stanchion pole
    const pdx = this.x - POLE_POS.x;
    const pdz = this.z - POLE_POS.z;
    const pDist = Math.hypot(pdx, pdz);
    if (pDist < MIN_POLE_STANDOFF) {
      const nx = pDist > 0.001 ? pdx / pDist : 0;
      const nz = pDist > 0.001 ? pdz / pDist : 1;
      this.x = POLE_POS.x + nx * MIN_POLE_STANDOFF;
      this.z = POLE_POS.z + nz * MIN_POLE_STANDOFF;
    }
  }

  public getPosition(): { x: number; z: number } {
    return { x: this.x, z: this.z };
  }

  public getEyeBobY(): number {
    return this.eyeBobY;
  }

  public consumeFootstep(): boolean {
    if (!this.pendingFootstep) return false;
    this.pendingFootstep = false;
    return true;
  }

  public getDistanceToRim(): number {
    return Math.hypot(RIM_CENTER.x - this.x, RIM_CENTER.z - this.z);
  }

  public isThreePointer(): boolean {
    const d = this.getDistanceToRim();
    // Matches the painted court 3PT arc & straight corner lines
    if (this.z < -3.0 && Math.abs(this.x) >= THREE_POINT_CORNER_X) {
      return true;
    }
    return d >= THREE_POINT_RADIUS;
  }

  public getActiveSpotId(): string | null {
    for (const s of SHOOTING_SPOTS) {
      if (Math.hypot(this.x - s.x, this.z - s.z) < 0.42) {
        return s.id;
      }
    }
    return null;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
