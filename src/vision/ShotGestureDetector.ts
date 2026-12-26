import { SWEET_SPOT_POWER } from '../core/constants';
import type { ShotFormBreakdown, ShotReleaseData } from '../core/types';
import { OneEuroPoint2D } from './OneEuroFilter';
import {
  evaluateAgainstSignature,
  interpolateSignature,
  type PersonalShotProfile,
  type RawShotSample,
} from './PersonalShotProfile';
import {
  POSE_LANDMARKS,
  toMirroredUpSpace,
  type NormalizedLandmark,
} from './VisionCoordinateMapper';

export type Handedness = 'right' | 'left';

export interface CalibrationData {
  restWristRelY: number;
  raisedWristRelY: number;
  calibrated: boolean;
}

export interface GestureSettings {
  handedness: Handedness;
  sensitivity: number; // 0.6 .. 1.6
  calibration: CalibrationData;
}

export type GestureStatus = 'NO_POSE' | 'READY' | 'AIMING' | 'RELEASE';

export interface LivePosturePillars {
  balance: number; // 0..100
  guideHand: number; // 0..100
  elbowAlign: number; // 0..100
}

export interface GestureFrameOutput {
  status: GestureStatus;
  isAiming: boolean;
  armElevation01: number;
  aimHorizontalOffset: number;
  chargePower01: number;
  formReadiness01: number;
  livePillars: LivePosturePillars;
  lastFormBreakdown: ShotFormBreakdown | null;
  trackingConfidence: number;
  release: ShotReleaseData | null;
  recordedSample: RawShotSample | null;
  elbowAngleDeg: number;
  wristUpVel: number;
  wristRelY: number;
  framingWarning: string | null;
}

export const DEFAULT_CALIBRATION: CalibrationData = {
  restWristRelY: -0.35,
  raisedWristRelY: 0.65,
  calibrated: false,
};

const RELEASE_COOLDOWN_S = 0.95;
const MIN_AIM_DURATION_S = 0.14;
const RELEASE_FLASH_S = 0.45;
const IDEAL_ARM_SPEED = 3.25;
const FREE_THROW_DIST_M = 4.6;

function distanceSpeedScale(distanceM: number): number {
  const d = clamp(distanceM, 1.5, 10.5);
  if (d >= FREE_THROW_DIST_M) {
    return 1 + (d - FREE_THROW_DIST_M) * 0.13;
  }
  return 1 - (FREE_THROW_DIST_M - d) * 0.08;
}

function speedToPower(s: number): number {
  // Very slow -> short airball (0.36..0.54)
  if (s <= 1.0) return lerp(0.36, 0.54, clamp((s - 0.5) / 0.5, 0, 1));
  // Slightly too slow -> front-rim clank (0.616..0.625, verified hitRim=true MISS at FT & 3PT)
  if (s < 1.25) return lerp(0.616, 0.625, (s - 1.0) / (1.25 - 1.0));
  // Wide forgiving sweet spot -> clean SWISH (0.665..0.705)
  if (s <= 5.6) return lerp(0.665, 0.705, (s - 1.25) / (5.6 - 1.25));
  // Moderately too fast -> hard backboard slam / high miss (0.845..0.875)
  if (s <= 7.0) return lerp(0.845, 0.875, (s - 5.6) / (7.0 - 5.6));
  // Very fast -> flies cleanly over & behind backboard (0.91..1.00)
  return clamp(lerp(0.91, 1.0, (s - 7.0) / 1.5), 0.91, 1.0);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function interiorAngleDeg(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const la = Math.hypot(bax, bay);
  const lc = Math.hypot(bcx, bcy);
  if (la < 1e-5 || lc < 1e-5) return 90;
  const cos = clamp((bax * bcx + bay * bcy) / (la * lc), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Pure 5-pillar biomechanical pose-to-shot detector (zero DOM dependencies).
 * Evaluates real basketball shooting form (BEEF):
 *   1. Balance (15%)          - level shoulders
 *   2. Guide Hand (25%)       - side support height/proximity & no two-hand heave
 *   3. Elbow Align (20%)      - tucked under wrist + loaded set-point angle
 *   4. Full Extension (20%)   - upward arm extension at release
 *   5. Wrist Snap (20%)       - follow-through flick snap
 * Maps the resulting form score into physically honest Rapier3D launch outputs.
 */
export class ShotGestureDetector {
  private settings: GestureSettings = {
    handedness: 'right',
    sensitivity: 1.0,
    calibration: { ...DEFAULT_CALIBRATION },
  };

  private readonly fLShoulder = new OneEuroPoint2D(1.4, 0.4);
  private readonly fRShoulder = new OneEuroPoint2D(1.4, 0.4);
  private readonly fShootElbow = new OneEuroPoint2D(1.6, 1.2);
  private readonly fShootWrist = new OneEuroPoint2D(1.8, 1.4);
  private readonly fShootIndex = new OneEuroPoint2D(1.8, 1.4);
  private readonly fGuideElbow = new OneEuroPoint2D(1.5, 0.6);
  private readonly fGuideWrist = new OneEuroPoint2D(1.7, 1.2);

  private status: GestureStatus = 'NO_POSE';
  private isAiming = false;
  private aimElapsedS = 0;
  private cooldownS = 0;
  private releaseFlashS = 0;

  private prevTimestampS: number | null = null;
  private prevWristRelX: number | null = null;
  private prevWristRelY: number | null = null;
  private prevIndexRelY: number | null = null;
  private prevGuideRelY: number | null = null;
  private prevElbowDeg: number | null = null;

  private lastWristRelY = -0.35;
  private smoothedPower01 = 0.18;
  private smoothedReadiness01 = 0;
  private latestConfidence = 0;
  private latestFramingWarning: string | null = null;
  private lastFormBreakdown: ShotFormBreakdown | null = null;

  // Rolling aim-phase accumulators for stable form evaluation
  private personalProfile: PersonalShotProfile | null = null;
  private recordingMode = false;
  private aimSampleCount = 0;
  private sumBalance = 0;
  private sumBalanceTilt = 0;
  private sumTiltAbs = 0;
  private sumGuideBase = 0;
  private sumGuideRelY = 0;
  private sumHandProx = 0;
  private sumElbowAlign = 0;
  private sumEffectiveFlare = 0;
  private sumFlareSigned = 0;
  private minLoadedElbowDeg = 180;
  private peakElbowDeg = 0;
  private peakWristVel = 0;
  private peakElbowOpenVel = 0;
  private peakHandSnapVel = 0;
  private peakWristDropVel = 0;

  // 2-frame (~68ms) peak-velocity release capture window
  private isCapturingRelease = false;
  private releaseCaptureS = 0;
  private releasePeakArmSpeed = 0;
  private releasePrevArmSpeed = 0;
  private releaseSpeedSum = 0;
  private releaseSpeedCount = 0;
  private releasePeakGuideVel = 0;
  private releasePeakGuideRelY = -1;
  private releasePeakWristRelY = -1;
  private releasePeakWristUpVel = 0;

  public getSettings(): GestureSettings {
    return {
      handedness: this.settings.handedness,
      sensitivity: this.settings.sensitivity,
      calibration: { ...this.settings.calibration },
    };
  }

  public updateSettings(partial: Partial<GestureSettings>): void {
    if (partial.handedness && partial.handedness !== this.settings.handedness) {
      this.settings.handedness = partial.handedness;
      this.resetFilters();
    }
    if (typeof partial.sensitivity === 'number') {
      this.settings.sensitivity = clamp(partial.sensitivity, 0.6, 1.6);
    }
    if (partial.calibration) {
      this.settings.calibration = { ...partial.calibration };
    }
  }

  public sampleWristRelY(): number | null {
    return this.latestConfidence >= 0.35 ? this.lastWristRelY : null;
  }

  public setPersonalProfile(profile: PersonalShotProfile | null): void {
    this.personalProfile = profile;
  }

  public getPersonalProfile(): PersonalShotProfile | null {
    return this.personalProfile;
  }

  public setTolerancePct(tol: number): void {
    if (this.personalProfile) {
      this.personalProfile = {
        ...this.personalProfile,
        tolerancePct: clamp(tol, 0.1, 0.4),
      };
    }
  }

  public setRecordingMode(enabled: boolean): void {
    this.recordingMode = enabled;
    if (enabled) {
      this.isAiming = false;
      this.aimElapsedS = 0;
      this.cooldownS = 0;
      this.resetAimAccumulators();
    }
  }

  public reset(): void {
    this.isAiming = false;
    this.aimElapsedS = 0;
    this.cooldownS = 0;
    this.releaseFlashS = 0;
    this.smoothedPower01 = 0.18;
    this.smoothedReadiness01 = 0;
    this.lastFormBreakdown = null;
    this.resetAimAccumulators();
    this.status = 'NO_POSE';
    this.resetFilters();
  }

  private resetAimAccumulators(): void {
    this.aimSampleCount = 0;
    this.sumBalance = 0;
    this.sumBalanceTilt = 0;
    this.sumTiltAbs = 0;
    this.sumGuideBase = 0;
    this.sumGuideRelY = 0;
    this.sumHandProx = 0;
    this.sumElbowAlign = 0;
    this.sumEffectiveFlare = 0;
    this.sumFlareSigned = 0;
    this.minLoadedElbowDeg = 180;
    this.peakElbowDeg = 0;
    this.peakWristVel = 0;
    this.peakElbowOpenVel = 0;
    this.peakHandSnapVel = 0;
    this.peakWristDropVel = 0;
    this.isCapturingRelease = false;
    this.releaseCaptureS = 0;
    this.releasePeakArmSpeed = 0;
    this.releasePrevArmSpeed = 0;
    this.releaseSpeedSum = 0;
    this.releaseSpeedCount = 0;
    this.releasePeakGuideVel = 0;
    this.releasePeakGuideRelY = -1;
    this.releasePeakWristRelY = -1;
    this.releasePeakWristUpVel = 0;
  }

  private resetFilters(): void {
    this.fLShoulder.reset();
    this.fRShoulder.reset();
    this.fShootElbow.reset();
    this.fShootWrist.reset();
    this.fShootIndex.reset();
    this.fGuideElbow.reset();
    this.fGuideWrist.reset();
    this.prevTimestampS = null;
    this.prevWristRelX = null;
    this.prevWristRelY = null;
    this.prevIndexRelY = null;
    this.prevGuideRelY = null;
    this.prevElbowDeg = null;
  }

  private scoreBalance(tiltAbs: number): number {
    if (tiltAbs <= 0.14) return 100;
    return clamp(100 - ((tiltAbs - 0.14) / 0.34) * 100, 0, 100);
  }

  private scoreGuideBase(handProx: number, guideRelY: number): number {
    // Proximity to shooting wrist (ideal ball-width range 0.15..1.10 shoulder widths)
    let proxScore = 100;
    if (handProx > 1.1) {
      proxScore = clamp(100 - ((handProx - 1.1) / 0.85) * 85, 15, 100);
    } else if (handProx < 0.12) {
      proxScore = 75;
    }

    // Guide wrist height relative to guide shoulder (should stay beside ball, not hanging at waist)
    let elevScore = 100;
    if (guideRelY < -0.22) {
      elevScore = clamp(100 - ((-0.22 - guideRelY) / 0.56) * 82, 18, 100);
    }

    return clamp(proxScore * 0.45 + elevScore * 0.55, 0, 100);
  }

  private scoreElbowFlare(effectiveFlare: number): number {
    if (effectiveFlare <= 0.3) return 100;
    return clamp(100 - ((effectiveFlare - 0.3) / 0.32) * 100, 0, 100);
  }

  private scoreLoadedElbowAngle(minAngleDeg: number): number {
    if (minAngleDeg >= 40 && minAngleDeg <= 122) return 100;
    if (minAngleDeg > 122) {
      return clamp(100 - ((minAngleDeg - 122) / 38) * 70, 30, 100);
    }
    return clamp(100 - ((40 - minAngleDeg) / 25) * 55, 45, 100);
  }

  public update(
    rawLandmarks: NormalizedLandmark[] | null,
    timestampS: number,
    canShoot = true,
    distanceToRimM = FREE_THROW_DIST_M,
  ): GestureFrameOutput {
    const dt =
      this.prevTimestampS !== null ? clamp(timestampS - this.prevTimestampS, 0.004, 0.12) : 1 / 30;
    this.prevTimestampS = timestampS;

    if (this.cooldownS > 0) this.cooldownS = Math.max(0, this.cooldownS - dt);
    if (this.releaseFlashS > 0) this.releaseFlashS = Math.max(0, this.releaseFlashS - dt);

    if (!rawLandmarks || rawLandmarks.length < 21) {
      this.isAiming = false;
      this.aimElapsedS = 0;
      this.latestConfidence = 0;
      this.smoothedReadiness01 = 0;
      this.latestFramingWarning = 'Kameranın önüne geç — omuzların ve elin görünmeli';
      this.status = 'NO_POSE';
      return {
        status: 'NO_POSE',
        isAiming: false,
        armElevation01: 0,
        aimHorizontalOffset: 0,
        chargePower01: 0.18,
        formReadiness01: 0,
        livePillars: { balance: 0, guideHand: 0, elbowAlign: 0 },
        lastFormBreakdown: this.lastFormBreakdown,
        trackingConfidence: 0,
        release: null,
        recordedSample: null,
        elbowAngleDeg: 90,
        wristUpVel: 0,
        wristRelY: this.lastWristRelY,
        framingWarning: this.latestFramingWarning,
      };
    }

    const useRight = this.settings.handedness === 'right';
    const lShRaw = toMirroredUpSpace(rawLandmarks[POSE_LANDMARKS.L_SHOULDER]);
    const rShRaw = toMirroredUpSpace(rawLandmarks[POSE_LANDMARKS.R_SHOULDER]);
    const elIdx = useRight ? POSE_LANDMARKS.R_ELBOW : POSE_LANDMARKS.L_ELBOW;
    const wrIdx = useRight ? POSE_LANDMARKS.R_WRIST : POSE_LANDMARKS.L_WRIST;
    const inIdx = useRight ? POSE_LANDMARKS.R_INDEX : POSE_LANDMARKS.L_INDEX;
    const gElIdx = useRight ? POSE_LANDMARKS.L_ELBOW : POSE_LANDMARKS.R_ELBOW;
    const gWrIdx = useRight ? POSE_LANDMARKS.L_WRIST : POSE_LANDMARKS.R_WRIST;

    const shootElRaw = toMirroredUpSpace(rawLandmarks[elIdx]);
    const shootWrRaw = toMirroredUpSpace(rawLandmarks[wrIdx]);
    const shootInRaw = toMirroredUpSpace(rawLandmarks[inIdx]);
    const guideElRaw = toMirroredUpSpace(rawLandmarks[gElIdx]);
    const guideWrRaw = toMirroredUpSpace(rawLandmarks[gWrIdx]);

    const conf =
      Math.min(
        lShRaw.visibility ?? 1,
        rShRaw.visibility ?? 1,
        shootElRaw.visibility ?? 1,
        shootWrRaw.visibility ?? 1,
      ) *
        0.7 +
      (shootInRaw.visibility ?? 1) * 0.3;
    this.latestConfidence = clamp(conf, 0, 1);

    const lSh = this.fLShoulder.filter(lShRaw.x, lShRaw.y, timestampS);
    const rSh = this.fRShoulder.filter(rShRaw.x, rShRaw.y, timestampS);
    const shPt = useRight ? rSh : lSh;
    const guideShPt = useRight ? lSh : rSh;
    const shootEl = this.fShootElbow.filter(shootElRaw.x, shootElRaw.y, timestampS);
    const shootWr = this.fShootWrist.filter(shootWrRaw.x, shootWrRaw.y, timestampS);
    const shootIn = this.fShootIndex.filter(shootInRaw.x, shootInRaw.y, timestampS);
    this.fGuideElbow.filter(guideElRaw.x, guideElRaw.y, timestampS);
    const guideWr = this.fGuideWrist.filter(guideWrRaw.x, guideWrRaw.y, timestampS);

    const shoulderWidth = Math.max(Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y), 0.08);
    const shoulderMidX = (lSh.x + rSh.x) * 0.5;

    if (conf < 0.32) {
      this.latestFramingWarning = 'Omuzların ve bileğin kadrajda görünmeli';
    } else if (shoulderWidth < 0.14) {
      this.latestFramingWarning = 'Kameraya biraz yaklaş';
    } else if (shoulderWidth > 0.58) {
      this.latestFramingWarning = 'Kameradan biraz uzaklaş';
    } else {
      this.latestFramingWarning = null;
    }

    const wristRelX = (shootWr.x - shPt.x) / shoulderWidth;
    const wristRelY = (shootWr.y - shPt.y) / shoulderWidth;
    const indexRelY = (shootIn.y - shPt.y) / shoulderWidth;
    const guideRelY = (guideWr.y - guideShPt.y) / shoulderWidth;
    const elbowAngleDeg = interiorAngleDeg(shPt, shootEl, shootWr);
    this.lastWristRelY = wristRelY;

    const wristVelX = this.prevWristRelX !== null ? (wristRelX - this.prevWristRelX) / dt : 0;
    const wristUpVel = this.prevWristRelY !== null ? (wristRelY - this.prevWristRelY) / dt : 0;
    const indexUpVel = this.prevIndexRelY !== null ? (indexRelY - this.prevIndexRelY) / dt : 0;
    const guideUpVel = this.prevGuideRelY !== null ? (guideRelY - this.prevGuideRelY) / dt : 0;
    const handSnapUp = indexUpVel - wristUpVel;
    const wristDropVel = wristUpVel - indexUpVel;
    const elbowOpenVel =
      this.prevElbowDeg !== null ? (elbowAngleDeg - this.prevElbowDeg) / dt : 0;
    const upward2DSpeed = wristUpVel > 0 ? Math.hypot(wristVelX * 0.5, wristUpVel) : 0;
    const elbowVelAssist = (Math.min(Math.max(0, elbowOpenVel), 320) / 320) * 0.45;
    const armSpeedRaw =
      Math.max(Math.max(0, wristUpVel), upward2DSpeed * 0.85) * 0.78 +
      elbowVelAssist +
      Math.max(handSnapUp, wristDropVel, 0) * 0.12;

    this.prevWristRelX = wristRelX;
    this.prevWristRelY = wristRelY;
    this.prevIndexRelY = indexRelY;
    this.prevGuideRelY = guideRelY;
    this.prevElbowDeg = elbowAngleDeg;

    const { restWristRelY, raisedWristRelY } = this.settings.calibration;
    const range = Math.max(raisedWristRelY - restWristRelY, 0.35);
    const armElevation01 = clamp((wristRelY - restWristRelY) / range, 0, 1);

    // Live biomechanical posture scores (0..100)
    const tiltSigned = (rSh.y - lSh.y) / shoulderWidth;
    const liveBalance = this.scoreBalance(Math.abs(tiltSigned));

    const handProx = Math.hypot(guideWr.x - shootWr.x, guideWr.y - shootWr.y) / shoulderWidth;
    const liveGuide = this.scoreGuideBase(handProx, guideRelY);

    const wristFlareSigned = (shootEl.x - shootWr.x) / shoulderWidth;
    const wingSigned = (shootEl.x - shPt.x) / shoulderWidth;
    const outwardWing = Math.max(
      0,
      (useRight ? shootEl.x - shPt.x : shPt.x - shootEl.x) / shoulderWidth,
    );
    const effectiveFlare = Math.max(Math.abs(wristFlareSigned), outwardWing * 1.15);
    const flareSigned =
      Math.abs(wingSigned) > Math.abs(wristFlareSigned) ? wingSigned : wristFlareSigned;
    const liveElbow = this.scoreElbowFlare(effectiveFlare);

    const rawReadiness =
      (liveBalance * 0.2 + liveGuide * 0.4 + liveElbow * 0.25) / 100 + armElevation01 * 0.15;
    this.smoothedReadiness01 +=
      (clamp(rawReadiness, 0, 1) - this.smoothedReadiness01) * (1 - Math.exp(-10 * dt));

    const relWristX = (shootWr.x - shoulderMidX) / shoulderWidth;
    const sideBaseline = useRight ? 0.38 : -0.38;
    const rawAimOffset = clamp((relWristX - sideBaseline) * 0.85, -1, 1);

    const aimEnter = lerp(restWristRelY, raisedWristRelY, 0.42);
    const aimExit = aimEnter - 0.1;
    const releaseHeightGate = lerp(restWristRelY, raisedWristRelY, 0.56);

    let emittedRelease: ShotReleaseData | null = null;
    let recordedSample: RawShotSample | null = null;

    if (!canShoot) {
      this.isAiming = false;
      this.aimElapsedS = 0;
      this.isCapturingRelease = false;
      this.releaseCaptureS = 0;
      this.smoothedPower01 = Math.max(0.18, this.smoothedPower01 - dt * 1.4);
    } else if (!this.isAiming) {
      if (this.cooldownS <= 0 && wristRelY > aimEnter && conf >= 0.28) {
        this.isAiming = true;
        this.aimElapsedS = 0;
        this.resetAimAccumulators();
      }
      this.smoothedPower01 = lerp(0.18, SWEET_SPOT_POWER, armElevation01 * 0.72);
    } else {
      this.aimElapsedS += dt;
      this.aimSampleCount += 1;
      this.sumBalance += liveBalance;
      this.sumBalanceTilt += tiltSigned;
      this.sumTiltAbs += Math.abs(tiltSigned);
      this.sumGuideBase += liveGuide;
      this.sumGuideRelY += guideRelY;
      this.sumHandProx += handProx;
      this.sumElbowAlign += liveElbow;
      this.sumEffectiveFlare += effectiveFlare;
      this.sumFlareSigned += flareSigned;
      this.minLoadedElbowDeg = Math.min(this.minLoadedElbowDeg, elbowAngleDeg);
      this.peakElbowDeg = Math.max(this.peakElbowDeg, elbowAngleDeg);
      this.peakWristVel = Math.max(this.peakWristVel, wristUpVel);
      this.peakElbowOpenVel = Math.max(this.peakElbowOpenVel, elbowOpenVel);
      this.peakHandSnapVel = Math.max(this.peakHandSnapVel, handSnapUp);
      this.peakWristDropVel = Math.max(this.peakWristDropVel, wristDropVel);

      this.smoothedPower01 = this.smoothedReadiness01;

      const sens = this.settings.sensitivity;
      const condExtendPush =
        wristUpVel > 1.5 / sens && elbowOpenVel > 80 / sens && elbowAngleDeg > 116;
      const condFullExtend = wristUpVel > 2.3 / sens && elbowAngleDeg > 122;
      const condWristDrop =
        wristDropVel > 1.4 / sens &&
        elbowAngleDeg > 104 &&
        (this.recordingMode || liveElbow >= 55) &&
        wristUpVel > -0.6;
      const condHandSnap = handSnapUp > 1.8 / sens && elbowAngleDeg > 110;

      let shouldFinalizeRelease = false;
      if (!this.isCapturingRelease) {
        if (
          this.aimElapsedS >= MIN_AIM_DURATION_S &&
          wristRelY >= releaseHeightGate &&
          (condExtendPush || condFullExtend || condWristDrop || condHandSnap)
        ) {
          this.isCapturingRelease = true;
          this.releaseCaptureS = 0;
          this.releasePeakArmSpeed = armSpeedRaw;
          this.releasePrevArmSpeed = armSpeedRaw;
          this.releaseSpeedSum = armSpeedRaw;
          this.releaseSpeedCount = 1;
          this.releasePeakGuideVel = guideUpVel;
          this.releasePeakGuideRelY = guideRelY;
          this.releasePeakWristRelY = wristRelY;
          this.releasePeakWristUpVel = wristUpVel;
        } else if (wristRelY < aimExit) {
          this.isAiming = false;
          this.aimElapsedS = 0;
          this.resetAimAccumulators();
        }
      } else {
        this.releaseCaptureS += dt;
        this.releasePeakArmSpeed = Math.max(this.releasePeakArmSpeed, armSpeedRaw);
        this.releaseSpeedSum += armSpeedRaw;
        this.releaseSpeedCount += 1;
        this.releasePeakGuideVel = Math.max(this.releasePeakGuideVel, guideUpVel);
        this.releasePeakGuideRelY = Math.max(this.releasePeakGuideRelY, guideRelY);
        this.releasePeakWristRelY = Math.max(this.releasePeakWristRelY, wristRelY);
        this.releasePeakWristUpVel = Math.max(this.releasePeakWristUpVel, wristUpVel);

        if (
          this.releaseCaptureS >= 0.068 ||
          (this.releaseCaptureS >= 0.03 && armSpeedRaw < this.releasePrevArmSpeed * 0.88)
        ) {
          shouldFinalizeRelease = true;
        }
        this.releasePrevArmSpeed = armSpeedRaw;
      }

      if (shouldFinalizeRelease) {
        const n = Math.max(this.aimSampleCount, 1);
        const balance = Math.round(this.sumBalance / n);
        const avgTilt = this.sumBalanceTilt / n;
        const avgTiltAbs = this.sumTiltAbs / n;
        const avgGuideRelY = this.sumGuideRelY / n;
        const avgHandProx = this.sumHandProx / n;
        const avgEffectiveFlare = this.sumEffectiveFlare / n;
        const avgFlare = this.sumFlareSigned / n;

        // Check two-hand heave ONLY at the release window when guide hand surges fast at or above the shooting hand
        const twoHandHeave =
          this.releasePeakGuideVel > 2.8 / sens &&
          this.releasePeakGuideRelY > this.releasePeakWristRelY - 0.06;

        const avgCaptureSpeed =
          this.releaseSpeedSum / Math.max(this.releaseSpeedCount, 1);
        const blendedArmSpeed = this.releasePeakArmSpeed * 0.6 + avgCaptureSpeed * 0.4;
        const effectiveSpeed = blendedArmSpeed * sens;
        const effectiveSnap = Math.max(this.peakHandSnapVel, this.peakWristDropVel);

        const rawSample: RawShotSample = {
          armSpeed: blendedArmSpeed,
          elbowFlare: Math.max(avgEffectiveFlare, effectiveFlare * 0.5 + avgEffectiveFlare * 0.5),
          guideRelY: avgGuideRelY,
          handProx: avgHandProx,
          peakElbowDeg: this.peakElbowDeg,
          wristSnapVel: effectiveSnap,
          shoulderTiltAbs: avgTiltAbs,
          flareSigned: avgFlare,
          tiltSigned: avgTilt,
          rawAimOffset,
          twoHandHeave,
        };

        if (this.recordingMode) {
          recordedSample = rawSample;
          this.isAiming = false;
          this.aimElapsedS = 0;
          this.isCapturingRelease = false;
          this.releaseCaptureS = 0;
          this.cooldownS = RELEASE_COOLDOWN_S;
          this.releaseFlashS = RELEASE_FLASH_S;
        } else if (this.personalProfile !== null) {
          const target = interpolateSignature(this.personalProfile, distanceToRimM);
          const evaluated = evaluateAgainstSignature(
            rawSample,
            target,
            this.personalProfile.tolerancePct,
            distanceToRimM,
            useRight,
          );
          this.lastFormBreakdown = evaluated.breakdown;
          emittedRelease = {
            chargePower01: evaluated.chargePower01,
            aimHorizontalOffset: evaluated.aimHorizontalOffset,
            elevationBias: evaluated.elevationBias,
            wristSnapQuality: evaluated.wristSnapQuality,
            formBreakdown: evaluated.breakdown,
          };
          this.isAiming = false;
          this.aimElapsedS = 0;
          this.isCapturingRelease = false;
          this.releaseCaptureS = 0;
          this.cooldownS = RELEASE_COOLDOWN_S;
          this.releaseFlashS = RELEASE_FLASH_S;
          this.smoothedPower01 = evaluated.chargePower01;
        } else {
          const guideRaw = this.sumGuideBase / n - (twoHandHeave ? 38 : 0);
          const guideHand = Math.round(clamp(guideRaw, 10, 100));

          const loadAngleScore = this.scoreLoadedElbowAngle(this.minLoadedElbowDeg);
          const avgFlareScore = this.sumElbowAlign / n;
          const flareFinal = Math.min(avgFlareScore, (avgFlareScore + liveElbow) * 0.5);
          const elbowAlign = Math.round(
            clamp(Math.min(flareFinal * 0.8 + loadAngleScore * 0.2, flareFinal + 8), 0, 100),
          );

          // Pillar 4: Full upward extension at release
          const extAngleScore = clamp(((this.peakElbowDeg - 92) / 40) * 100, 15, 100);
          const extHeightScore = clamp(((this.releasePeakWristRelY - 0.08) / 0.46) * 100, 20, 100);
          const extension = Math.round(extAngleScore * 0.6 + extHeightScore * 0.4);

          // Pillar 5: Wrist snap / downward gooseneck drop quality
          const peakWristCombined = Math.max(this.peakWristVel, this.releasePeakWristUpVel);
          const snapRatio = clamp(
            (effectiveSnap * 0.6 + (peakWristCombined / 2.2) * 0.4) / (1.6 / sens),
            0,
            1.2,
          );
          const wristSnap = Math.round(clamp(32 + snapRatio * 68, 25, 100));

          const overallScore = Math.round(
            balance * 0.15 +
              guideHand * 0.25 +
              elbowAlign * 0.2 +
              extension * 0.2 +
              wristSnap * 0.2,
          );

          const distScale = distanceSpeedScale(distanceToRimM);
          const distanceAdjustedSpeed = effectiveSpeed / distScale;
          const speedPower = speedToPower(distanceAdjustedSpeed);
          const armSpeedRatio = Number((distanceAdjustedSpeed / IDEAL_ARM_SPEED).toFixed(2));
          const minPillar = Math.min(balance, guideHand, elbowAlign, extension);

          const speedTooLow = distanceAdjustedSpeed < 1.25;
          const speedTooHigh = distanceAdjustedSpeed > 5.6;
          const speedInSweet = !speedTooLow && !speedTooHigh;
          const formClean = overallScore >= 68 && minPillar >= 50;
          const worstAlign = Math.min(elbowAlign, guideHand, balance);
          const speedStatus: ShotFormBreakdown['speedStatus'] =
            distanceAdjustedSpeed > 7.0
              ? 'very_high'
              : distanceAdjustedSpeed > 5.6
                ? 'high'
                : distanceAdjustedSpeed <= 1.0
                  ? 'very_low'
                  : distanceAdjustedSpeed < 1.25
                    ? 'low'
                    : 'ok';

          // Strict 1-to-1 physical mapping between failure cause & Rapier3D outcome
          let chargePower01: number;
          let aimHorizontalOffset: number;
          if (twoHandHeave) {
            const heaveBoost = clamp((this.releasePeakGuideVel - 2.8 / sens) / 3.5, 0.04, 0.14);
            chargePower01 = clamp(Math.max(speedPower, 0.85) + heaveBoost, 0.85, 1.0);
            const rawSign = Math.sign(avgFlare * 0.7 + avgTilt * 0.3);
            const missSign = rawSign !== 0 ? rawSign : useRight ? 1 : -1;
            aimHorizontalOffset = clamp(
              missSign * clamp(0.24 + ((100 - worstAlign) / 100) * 0.24, 0.24, 0.48),
              -0.52,
              0.52,
            );
          } else if (formClean) {
            // Clean form keeps line straight so speed maps purely to short airball / front rim / SWISH / backboard / over-BB
            chargePower01 = speedInSweet
              ? clamp(speedPower + (overallScore - 88) * 0.0008, 0.662, 0.708)
              : speedPower;
            aimHorizontalOffset = clamp(rawAimOffset * 0.22, -0.075, 0.075);
          } else if (worstAlign < 60) {
            // Alignment defect (elbow / guide hand / balance) -> side-rim clank at hoop depth when speed is good
            const alignDeficit = clamp((60 - worstAlign) / 60, 0, 1);
            const rawSign = Math.sign(avgFlare * 0.7 + avgTilt * 0.3);
            const missSign = rawSign !== 0 ? rawSign : useRight ? 1 : -1;
            aimHorizontalOffset = missSign * lerp(0.32, 0.54, alignDeficit);
            chargePower01 = speedInSweet ? clamp(speedPower, 0.672, 0.692) : speedPower;
          } else {
            // Alignment OK, only extension / wristSnap failed -> front-rim clank when speed is good
            chargePower01 = speedInSweet ? 0.622 : speedPower;
            aimHorizontalOffset = speedInSweet
              ? clamp(rawAimOffset * 0.25, -0.14, 0.14)
              : clamp(rawAimOffset * 0.25, -0.18, 0.18);
          }

          const powerPct = Math.round(chargePower01 * 100);
          const tip = this.buildCoachingTip(
            overallScore,
            { balance, guideHand, elbowAlign, extension, wristSnap },
            twoHandHeave,
            distanceAdjustedSpeed,
            distanceToRimM,
          );

          const breakdown: ShotFormBreakdown = {
            overallScore,
            balance,
            guideHand,
            elbowAlign,
            extension,
            wristSnap,
            armSpeedRatio,
            speedStatus,
            powerPct,
            tip,
          };
          this.lastFormBreakdown = breakdown;

          emittedRelease = {
            chargePower01,
            aimHorizontalOffset,
            elevationBias: clamp((extension - 75) * 0.008, -0.35, 0.35),
            wristSnapQuality: wristSnap / 100,
            formBreakdown: breakdown,
          };

          this.isAiming = false;
          this.aimElapsedS = 0;
          this.isCapturingRelease = false;
          this.releaseCaptureS = 0;
          this.cooldownS = RELEASE_COOLDOWN_S;
          this.releaseFlashS = RELEASE_FLASH_S;
          this.smoothedPower01 = chargePower01;
        }
      }
    }

    if (this.releaseFlashS > 0) {
      this.status = 'RELEASE';
    } else if (this.isAiming) {
      this.status = 'AIMING';
    } else {
      this.status = 'READY';
    }

    return {
      status: this.status,
      isAiming: this.isAiming,
      armElevation01,
      aimHorizontalOffset: rawAimOffset,
      chargePower01: this.smoothedPower01,
      formReadiness01: this.smoothedReadiness01,
      livePillars: {
        balance: Math.round(liveBalance),
        guideHand: Math.round(liveGuide),
        elbowAlign: Math.round(liveElbow),
      },
      lastFormBreakdown: this.lastFormBreakdown,
      trackingConfidence: this.latestConfidence,
      release: emittedRelease,
      recordedSample,
      elbowAngleDeg,
      wristUpVel,
      wristRelY,
      framingWarning: this.latestFramingWarning,
    };
  }

  private buildCoachingTip(
    overallScore: number,
    scores: {
      balance: number;
      guideHand: number;
      elbowAlign: number;
      extension: number;
      wristSnap: number;
    },
    twoHandHeave: boolean,
    distanceAdjustedSpeed: number,
    distanceToRimM: number,
  ): string {
    if (twoHandHeave) {
      return 'İki elle itme — destek elini bırakışta sakin tut';
    }
    if (distanceAdjustedSpeed > 7.0) {
      return 'Çok sert fırlattın — pota arkasına uçtu, kol hızını düşür';
    }
    if (distanceAdjustedSpeed > 5.6) {
      if (distanceToRimM <= 3.2) {
        return `Yakın mesafe (${distanceToRimM.toFixed(1)}m) — panyaya çarptı, daha yumuşak bırak`;
      }
      return 'Kol hızın yüksek — panyaya çarptı, daha kontrollü uzat';
    }
    if (distanceAdjustedSpeed <= 1.0) {
      if (distanceToRimM >= 6.0) {
        return `Uzak mesafe (${distanceToRimM.toFixed(1)}m) — top kısa düştü, daha hızlı fırlat`;
      }
      return 'Kol hızın çok düşük — top kısa düştü, daha canlı fırlat';
    }
    if (distanceAdjustedSpeed < 1.25) {
      if (distanceToRimM >= 6.0) {
        return `Uzak mesafe (${distanceToRimM.toFixed(1)}m) — ön çemberden sekti, biraz daha hızlı fırlat`;
      }
      return 'Biraz yavaş kaldı — ön çemberden sekti, hafifçe hızlan';
    }
    if (scores.elbowAlign < 50) {
      return 'Dirsek yana açık — çemberden sekti, kolunu öne topla';
    }
    if (scores.guideHand < 50) {
      return 'Destek eli eksik — çemberden sekti, destek elini topun yanında tut';
    }
    const minScore = Math.min(
      scores.balance,
      scores.guideHand,
      scores.elbowAlign,
      scores.extension,
    );
    if (overallScore >= 68 && minScore >= 50) {
      return 'Nizami şut formu!';
    }
    const pairs: Array<[keyof typeof scores, number]> = [
      ['guideHand', scores.guideHand],
      ['extension', scores.extension],
      ['wristSnap', scores.wristSnap],
      ['elbowAlign', scores.elbowAlign],
      ['balance', scores.balance],
    ];
    pairs.sort((a, b) => a[1] - b[1]);
    const weakest = pairs[0][0];

    switch (weakest) {
      case 'guideHand':
        return twoHandHeave
          ? 'İki elle itme — destek elini bırakışta sakin tut'
          : 'Destek elini topun yanında yukarıda tut';
      case 'elbowAlign':
        return 'Şut dirseğini yana açma, bileğinin altında hizala';
      case 'extension':
        return 'Bırakışta dirseğini yukarı doğru tam aç';
      case 'wristSnap':
        return 'Tepe noktasında bileğini aşağı doğru kırp';
      case 'balance':
        return 'Omuzlarını dengede tut, yana yatma';
    }
  }
}
