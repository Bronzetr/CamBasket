import type { GameState, ShotInputState, ShotReleaseData } from '../core/types';
import type { PersonalShotProfile, RawShotSample } from '../vision/PersonalShotProfile';
import { PoseTracker } from '../vision/PoseTracker';
import {
  ShotGestureDetector,
  type CalibrationData,
  type GestureFrameOutput,
  type GestureSettings,
} from '../vision/ShotGestureDetector';
import type { NormalizedLandmark } from '../vision/VisionCoordinateMapper';
import { WebcamFeedService, type CameraDeviceInfo } from '../vision/WebcamFeedService';
import type { IShotInputSource } from './IShotInputSource';

export class MediaPipeShotInput implements IShotInputSource {
  public readonly name = 'WEBCAM';

  private readonly webcam = new WebcamFeedService();
  private readonly tracker = new PoseTracker();
  private readonly detector = new ShotGestureDetector();

  private running = false;
  private pendingRelease: ShotReleaseData | null = null;
  private onTrainingSample: ((sample: RawShotSample) => void) | null = null;
  private latestLandmarks: NormalizedLandmark[] | null = null;
  private latestGesture: GestureFrameOutput = {
    status: 'NO_POSE',
    isAiming: false,
    armElevation01: 0,
    aimHorizontalOffset: 0,
    chargePower01: 0.18,
    formReadiness01: 0,
    livePillars: { balance: 0, guideHand: 0, elbowAlign: 0 },
    lastFormBreakdown: null,
    trackingConfidence: 0,
    release: null,
    recordedSample: null,
    elbowAngleDeg: 90,
    wristUpVel: 0,
    wristRelY: -0.35,
    framingWarning: null,
  };

  public setOnStreamLost(cb: (reason: string) => void): void {
    this.webcam.setOnStreamLost((msg) => {
      this.disable();
      cb(msg);
    });
  }

  public async enable(deviceId?: string): Promise<void> {
    await this.webcam.start(deviceId);
    try {
      await this.tracker.init();
    } catch (err) {
      this.webcam.stop();
      throw new Error(
        `MediaPipe modeli yüklenemedi (${err instanceof Error ? err.message : String(err)}).`,
      );
    }
    this.detector.reset();
    this.tracker.reset();
    this.pendingRelease = null;
    this.running = true;
  }

  public disable(): void {
    this.running = false;
    this.webcam.stop();
    this.tracker.reset();
    this.detector.reset();
    this.latestLandmarks = null;
    this.pendingRelease = null;
  }

  public isRunning(): boolean {
    return this.running && this.webcam.isActive();
  }

  public getVideoElement(): HTMLVideoElement {
    return this.webcam.getVideoElement();
  }

  public getActiveDeviceId(): string | null {
    return this.webcam.getActiveDeviceId();
  }

  public listCameras(): Promise<CameraDeviceInfo[]> {
    return this.webcam.listCameras();
  }

  public getLatestLandmarks(): NormalizedLandmark[] | null {
    return this.latestLandmarks;
  }

  public getLatestGesture(): GestureFrameOutput {
    return this.latestGesture;
  }

  public getSettings(): GestureSettings {
    return this.detector.getSettings();
  }

  public updateSettings(partial: Partial<GestureSettings>): void {
    this.detector.updateSettings(partial);
  }

  public setCalibration(cal: CalibrationData): void {
    this.detector.updateSettings({ calibration: cal });
  }

  public sampleWristRelY(): number | null {
    return this.detector.sampleWristRelY();
  }

  public setPersonalProfile(profile: PersonalShotProfile | null): void {
    this.detector.setPersonalProfile(profile);
  }

  public getPersonalProfile(): PersonalShotProfile | null {
    return this.detector.getPersonalProfile();
  }

  public setTolerancePct(tol: number): void {
    this.detector.setTolerancePct(tol);
  }

  public setRecordingMode(enabled: boolean): void {
    this.detector.setRecordingMode(enabled);
    if (enabled) {
      this.pendingRelease = null;
    }
  }

  public setOnTrainingSample(cb: ((sample: RawShotSample) => void) | null): void {
    this.onTrainingSample = cb;
  }

  public update(_dt: number, gameState: GameState, distanceToRimM = 4.6): void {
    if (!this.running) return;

    const nowMs = performance.now();
    this.latestLandmarks = this.tracker.detect(this.webcam.getVideoElement(), nowMs);
    const canShoot = gameState === 'IDLE' || gameState === 'AIMING';
    this.latestGesture = this.detector.update(
      this.latestLandmarks,
      nowMs / 1000,
      canShoot,
      distanceToRimM,
    );

    if (this.latestGesture.recordedSample) {
      this.onTrainingSample?.(this.latestGesture.recordedSample);
    } else if (this.latestGesture.release && canShoot) {
      this.pendingRelease = this.latestGesture.release;
    }
  }

  public getState(): ShotInputState {
    return {
      isAiming: this.latestGesture.isAiming,
      armElevation01: this.latestGesture.armElevation01,
      aimHorizontalOffset: this.latestGesture.aimHorizontalOffset,
      chargePower01: this.latestGesture.chargePower01,
      trackingConfidence: this.latestGesture.trackingConfidence,
      sourceName: this.name,
      formReadiness01: this.latestGesture.formReadiness01,
    };
  }

  public consumeRelease(): ShotReleaseData | null {
    const out = this.pendingRelease;
    this.pendingRelease = null;
    return out;
  }

  public reset(): void {
    this.pendingRelease = null;
    this.detector.reset();
  }

  public dispose(): void {
    this.disable();
    this.tracker.dispose();
  }
}
