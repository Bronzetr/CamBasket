import {
  MAX_CHARGE_POWER,
  MIN_AIM_HOLD_S,
  MIN_CHARGE_POWER,
  SWEET_SPOT_HALF_WIDTH,
  SWEET_SPOT_POWER,
} from '../core/constants';
import type { GameState, ShotInputState, ShotReleaseData } from '../core/types';
import type { IShotInputSource } from './IShotInputSource';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class MouseFallbackInput implements IShotInputSource {
  public readonly name = 'MOUSE / SPACE';

  private readonly domElement: HTMLElement;
  private isPointerDown = false;
  private isSpaceDown = false;
  private isAiming = false;
  private holdDuration = 0;
  private chargeDirection: 1 | -1 = 1;
  private chargePower01 = MIN_CHARGE_POWER;
  private armElevation01 = 0;

  private rawMouseAim = 0;
  private keyboardAim = 0;
  private smoothedAim = 0;
  private keyLeft = false;
  private keyRight = false;

  private pendingRelease: ShotReleaseData | null = null;
  private currentGameState: GameState = 'IDLE';

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.closest('.hud-interactive') || target.closest('button'))) return;
    this.updatePointerAim(e.clientX);
    this.isPointerDown = true;
    this.tryBeginAim();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.updatePointerAim(e.clientX);
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    this.tryRelease();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      if (e.repeat) return;
      e.preventDefault();
      this.isSpaceDown = true;
      this.tryBeginAim();
    } else if (e.code === 'KeyQ') {
      this.keyLeft = true;
    } else if (e.code === 'KeyE') {
      this.keyRight = true;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      if (this.isSpaceDown) {
        this.isSpaceDown = false;
        this.tryRelease();
      }
    } else if (e.code === 'KeyQ') {
      this.keyLeft = false;
    } else if (e.code === 'KeyE') {
      this.keyRight = false;
    }
  };

  private readonly onWindowBlur = (): void => {
    this.isPointerDown = false;
    this.isSpaceDown = false;
    this.keyLeft = false;
    this.keyRight = false;
    this.isAiming = false;
  };

  constructor(domElement: HTMLElement) {
    this.domElement = domElement;
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private updatePointerAim(clientX: number): void {
    const w = Math.max(window.innerWidth, 1);
    const norm = ((clientX / w) * 2 - 1) * 1.15;
    // Softened curve for finer control near center
    const sign = Math.sign(norm);
    const mag = Math.min(Math.abs(norm), 1);
    this.rawMouseAim = sign * Math.pow(mag, 1.35);
    this.keyboardAim = 0;
  }

  private tryBeginAim(): void {
    if (this.currentGameState !== 'IDLE' && this.currentGameState !== 'AIMING') {
      return;
    }
    if (!this.isAiming) {
      this.isAiming = true;
      this.holdDuration = 0;
      this.chargeDirection = 1;
      this.chargePower01 = MIN_CHARGE_POWER;
      this.pendingRelease = null;
    }
  }

  private tryRelease(): void {
    if (this.isPointerDown || this.isSpaceDown) return;
    if (!this.isAiming) return;

    const held = this.holdDuration;
    const power = this.chargePower01;
    const aim = this.smoothedAim;

    this.isAiming = false;
    this.holdDuration = 0;

    if (
      held >= MIN_AIM_HOLD_S &&
      (this.currentGameState === 'IDLE' || this.currentGameState === 'AIMING')
    ) {
      const distFromSweet = Math.abs(power - SWEET_SPOT_POWER);
      const wristSnapQuality = clamp(1 - distFromSweet / (SWEET_SPOT_HALF_WIDTH * 4), 0, 1);
      const elevationBias = clamp((power - SWEET_SPOT_POWER) * 0.65, -0.5, 0.5);

      this.pendingRelease = {
        chargePower01: power,
        aimHorizontalOffset: aim,
        elevationBias,
        wristSnapQuality,
      };
    } else {
      this.chargePower01 = MIN_CHARGE_POWER;
    }
  }

  public update(dt: number, gameState: GameState): void {
    this.currentGameState = gameState;

    // Keyboard horizontal aim nudge
    const keyDir = (this.keyRight ? 1 : 0) - (this.keyLeft ? 1 : 0);
    if (keyDir !== 0) {
      this.keyboardAim = clamp(this.keyboardAim + keyDir * dt * 1.45, -1, 1);
      this.rawMouseAim = this.keyboardAim;
    }

    const aimTarget = clamp(this.rawMouseAim, -1, 1);
    const aimLerp = 1 - Math.exp(-12 * dt);
    this.smoothedAim += (aimTarget - this.smoothedAim) * aimLerp;

    if (gameState !== 'IDLE' && gameState !== 'AIMING') {
      this.isAiming = false;
      this.armElevation01 = Math.max(0, this.armElevation01 - dt * 3.8);
      return;
    }

    if (this.isAiming) {
      this.holdDuration += dt;
      this.armElevation01 = clamp(this.armElevation01 + dt / 0.35, 0, 1);

      // Smooth charge from 0.18 -> 1.0 in ~1.15s, gently ping-ponging if held
      const span = MAX_CHARGE_POWER - MIN_CHARGE_POWER;
      const chargeSpeed = span / 1.15;
      this.chargePower01 += this.chargeDirection * chargeSpeed * dt;

      if (this.chargePower01 >= MAX_CHARGE_POWER) {
        this.chargePower01 = MAX_CHARGE_POWER;
        this.chargeDirection = -1;
      } else if (this.chargePower01 <= MIN_CHARGE_POWER) {
        this.chargePower01 = MIN_CHARGE_POWER;
        this.chargeDirection = 1;
      }
    } else {
      this.armElevation01 = Math.max(0, this.armElevation01 - dt * 5.0);
      this.chargePower01 = Math.max(MIN_CHARGE_POWER, this.chargePower01 - dt * 1.8);
    }
  }

  public getState(): ShotInputState {
    return {
      isAiming: this.isAiming,
      armElevation01: this.armElevation01,
      aimHorizontalOffset: this.smoothedAim,
      chargePower01: this.chargePower01,
      trackingConfidence: 1,
      sourceName: this.name,
    };
  }

  public consumeRelease(): ShotReleaseData | null {
    const out = this.pendingRelease;
    this.pendingRelease = null;
    return out;
  }

  public reset(): void {
    this.isAiming = false;
    this.isPointerDown = false;
    this.isSpaceDown = false;
    this.holdDuration = 0;
    this.chargeDirection = 1;
    this.chargePower01 = MIN_CHARGE_POWER;
    this.armElevation01 = 0;
    this.pendingRelease = null;
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
  }
}
