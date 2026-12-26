import * as THREE from 'three';
import type { CourtAudioManager } from '../audio/CourtAudioManager';
import {
  MAX_FLIGHT_S,
  RELEASE_COOLDOWN_S,
  RESET_DELAY_S,
  RIM_CENTER,
  SERIES_LENGTH,
} from '../core/constants';
import type {
  GameMode,
  GameState,
  HudSnapshot,
  LaunchSolution,
  SeriesShotRecord,
  ShotFormBreakdown,
  ShotOutcome,
  ShotReleaseData,
} from '../core/types';
import type { IShotInputSource } from '../input/IShotInputSource';
import { BallisticShotMapper } from '../physics/BallisticShotMapper';
import { type PhysicsEvents, PhysicsWorld } from '../physics/PhysicsWorld';
import { BasketballVisual } from '../scene/BasketballVisual';
import { CourtVFX } from '../scene/CourtVFX';
import { FirstPersonHands } from '../scene/FirstPersonHands';
import { HoopAssembly } from '../scene/HoopBuilder';
import { SpotMarkers } from '../scene/SpotMarkers';
import { SunsetEnvironment } from '../scene/SunsetEnvironment';
import { PlayerMovementController } from './PlayerMovementController';

const RELEASE_SURGE_S = 0.085;

const OUTCOME_LABELS: Record<ShotOutcome, { label: string; sublabel: string }> = {
  SWISH: { label: 'SWISH!', sublabel: 'Nothing but net' },
  BANK_SHOT: { label: 'BANK SHOT!', sublabel: 'Off the glass' },
  SCORED: { label: 'SCORED!', sublabel: 'Clean make' },
  MISS: { label: 'MISS', sublabel: 'Rimmed out' },
  AIRBALL: { label: 'AIRBALL', sublabel: 'Check the arc' },
};

export class GameManager {
  private readonly env: SunsetEnvironment;
  private readonly physics: PhysicsWorld;
  private readonly hoop: HoopAssembly;
  private readonly ballVisual: BasketballVisual;
  private readonly hands: FirstPersonHands;
  private readonly input: IShotInputSource;
  private readonly movement: PlayerMovementController;
  private readonly spotMarkers: SpotMarkers;
  private readonly vfx: CourtVFX;
  private readonly mapper = new BallisticShotMapper();
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly audio?: CourtAudioManager;

  private state: GameState = 'IDLE';
  private mode: GameMode = 'SERIES_5';
  private made = 0;
  private attempts = 0;
  private swishes = 0;
  private streak = 0;
  private bestStreak = 0;
  private series: SeriesShotRecord[] = [];

  private cooldownTimer = 0;
  private releaseElapsed = 0;
  private pendingLaunch: LaunchSolution | null = null;
  private pendingPower = 0.65;
  private flightTimer = 0;
  private resetTimer = 0;
  private ballPeakY = 0;
  private currentOutcomeRecorded = false;
  private shotWasThree = false;
  private lastFormBreakdown: ShotFormBreakdown | null = null;
  private feedbackToken = 0;
  private currentFeedback: HudSnapshot['feedback'] = null;
  private trailSampleAccum = 0;
  private emberAccum = 0;
  private elapsedS = 0;

  private readonly tmpBallVec = new THREE.Vector3();

  constructor(
    env: SunsetEnvironment,
    physics: PhysicsWorld,
    hoop: HoopAssembly,
    ballVisual: BasketballVisual,
    hands: FirstPersonHands,
    input: IShotInputSource,
    movement: PlayerMovementController,
    spotMarkers: SpotMarkers,
    vfx: CourtVFX,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    audio?: CourtAudioManager,
  ) {
    this.env = env;
    this.physics = physics;
    this.hoop = hoop;
    this.ballVisual = ballVisual;
    this.hands = hands;
    this.input = input;
    this.movement = movement;
    this.spotMarkers = spotMarkers;
    this.vfx = vfx;
    this.onHudUpdate = onHudUpdate;
    this.audio = audio;

    this.initSeriesRecords();
    this.emitHud();
  }

  private initSeriesRecords(): void {
    this.series = Array.from({ length: SERIES_LENGTH }, (_, i) => ({
      index: i,
      outcome: null,
    }));
  }

  public setMode(mode: GameMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.restart();
  }

  public selectSpot(spotId: string): void {
    this.movement.glideToSpot(spotId);
  }

  public restart(): void {
    this.made = 0;
    this.attempts = 0;
    this.swishes = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.cooldownTimer = 0;
    this.releaseElapsed = 0;
    this.pendingLaunch = null;
    this.flightTimer = 0;
    this.resetTimer = 0;
    this.currentOutcomeRecorded = false;
    this.lastFormBreakdown = null;
    this.currentFeedback = null;
    this.state = 'IDLE';
    this.initSeriesRecords();
    this.input.reset();
    this.hands.reset();
    this.ballVisual.setTrailEnabled(false);
    this.ballVisual.setOnFire(false);
    this.physics.scoreDetector.reset();
    this.env.resetCameraLook();
    this.emitHud();
  }

  public getState(): GameState {
    return this.state;
  }

  public update(dt: number): void {
    this.elapsedS += dt;
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    }

    // Move player & orient camera BEFORE updating attached hands so held ball has 0 lag
    this.movement.update(dt, this.state);
    if (this.movement.consumeFootstep()) {
      this.audio?.playFootstep();
    }
    const playerPos = this.movement.getPosition();
    const distToRim = this.movement.getDistanceToRim();
    this.env.setPlayerPose(playerPos.x, playerPos.z, this.movement.getEyeBobY(), distToRim);
    this.spotMarkers.update(dt, this.movement.getActiveSpotId());

    this.input.update(dt, this.state, distToRim);
    const inputState = this.input.getState();

    switch (this.state) {
      case 'IDLE':
      case 'AIMING': {
        this.state = inputState.isAiming ? 'AIMING' : 'IDLE';
        const release = this.input.consumeRelease();
        if (release && this.cooldownTimer <= 0) {
          this.performRelease(release);
        }
        break;
      }

      case 'RELEASE':
        this.releaseElapsed += dt;
        if (this.releaseElapsed >= RELEASE_SURGE_S && this.pendingLaunch) {
          const launch = this.pendingLaunch;
          this.pendingLaunch = null;
          this.physics.launchBall(launch.position, launch.velocity, launch.angularVelocity);
          this.audio?.playRelease(this.pendingPower);
          this.hands.triggerGooseneckSnap();
          this.ballVisual.syncTransform(launch.position, { x: 0, y: 0, z: 0, w: 1 });
          this.ballVisual.setTrailEnabled(true);
          this.flightTimer = 0;
          this.ballPeakY = launch.position.y;
          this.currentOutcomeRecorded = false;
          this.trailSampleAccum = 0;
          this.state = 'FLIGHT';
        }
        break;

      case 'FLIGHT':
        this.updateFlight(dt);
        break;

      case 'RESET': {
        this.resetTimer -= dt;
        const resetEvents = this.physics.step(dt);
        const rt = this.physics.getBallTransform();
        this.handlePhysicsAudio(resetEvents, rt.position.x);
        if (this.resetTimer <= 0) {
          if (this.mode === 'SERIES_5' && this.attempts >= SERIES_LENGTH) {
            this.state = 'ROUND_COMPLETE';
            this.ballVisual.setTrailEnabled(false);
            this.env.resetCameraLook();
            this.audio?.playRoundComplete(this.made, SERIES_LENGTH);
          } else {
            this.prepareNextShot();
          }
        }
        break;
      }

      case 'ROUND_COMPLETE':
        break;
    }

    // Update camera orientation FIRST, then hands matrix world & ball cradle pose
    if (this.state === 'FLIGHT') {
      const t = this.physics.getBallTransform();
      this.tmpBallVec.set(t.position.x, t.position.y, t.position.z);
      this.env.updateCameraFollow(this.tmpBallVec, dt);
    } else {
      this.env.updateCameraFollow(null, dt);
    }

    const releaseProgress =
      this.state === 'RELEASE' ? Math.min(this.releaseElapsed / RELEASE_SURGE_S, 1) : 0;
    this.hands.update(dt, this.state, inputState, releaseProgress);

    if (
      this.state === 'IDLE' ||
      this.state === 'AIMING' ||
      this.state === 'RELEASE' ||
      this.state === 'ROUND_COMPLETE'
    ) {
      const handPose = this.hands.getBallWorldPose();
      this.physics.setBallKinematicPose(handPose.position, handPose.rotation);
      this.ballVisual.syncTransform(handPose.position, handPose.rotation);
      this.ballVisual.setTrailEnabled(false);
    } else {
      const t = this.physics.getBallTransform();
      this.ballVisual.syncTransform(t.position, t.rotation);

      if (this.state === 'FLIGHT') {
        this.trailSampleAccum += dt;
        if (this.trailSampleAccum >= 0.016) {
          this.trailSampleAccum = 0;
          this.ballVisual.pushTrailPoint(this.env.camera.position);
        }
      }
    }

    if (this.streak >= 3) {
      this.emberAccum += dt;
      if (this.emberAccum >= (this.state === 'FLIGHT' ? 0.025 : 0.075)) {
        this.emberAccum = 0;
        this.vfx.emitFireEmber(this.ballVisual.mesh.position);
      }
    }

    this.hoop.update(dt);
    this.vfx.update(dt, this.elapsedS);
    this.emitHud();
  }

  private performRelease(release: ShotReleaseData): void {
    const playerPos = this.movement.getPosition();
    this.shotWasThree = this.movement.isThreePointer();
    this.lastFormBreakdown = release.formBreakdown ?? null;
    const solution = this.mapper.computeLaunch(release, playerPos);

    this.pendingLaunch = solution;
    this.pendingPower = release.chargePower01;
    this.releaseElapsed = 0;
    this.cooldownTimer = RELEASE_COOLDOWN_S;
    this.hands.beginReleaseExtension(solution.position);
    this.state = 'RELEASE';
  }

  private handlePhysicsAudio(events: PhysicsEvents, ballX: number): void {
    if (events.rimHit) {
      this.audio?.playRimHit(events.rimImpactSpeed, ballX);
    }
    if (events.backboardHit) {
      this.audio?.playBackboardHit(events.backboardImpactSpeed, ballX);
    }
    if (events.poleHit) {
      this.audio?.playPoleHit(events.poleImpactSpeed, ballX);
    }
    if (events.floorHit) {
      this.audio?.playBounce(events.floorImpactSpeed, ballX);
    }
  }

  private updateFlight(dt: number): void {
    this.flightTimer += dt;
    const events = this.physics.step(dt);
    const t = this.physics.getBallTransform();
    this.ballPeakY = Math.max(this.ballPeakY, t.position.y);

    this.handlePhysicsAudio(events, t.position.x);

    if (events.rimHit) {
      this.vfx.triggerRimHit(t.position);
    }
    if (events.backboardHit) {
      this.vfx.triggerBackboardHit(t.position);
    }
    if (events.floorHit) {
      this.vfx.triggerFloorHit(t.position);
    }

    if (events.scored && !this.currentOutcomeRecorded) {
      if (events.netImpulse) {
        this.hoop.triggerSwish(events.netImpulse);
      }
      if (events.scored === 'SWISH') {
        this.vfx.triggerSwish(RIM_CENTER);
        this.audio?.playSwish(this.shotWasThree);
      } else {
        this.vfx.triggerMake(RIM_CENTER);
      }
      this.recordOutcome(events.scored);
      this.audio?.playMakeChime(events.scored, this.streak, this.shotWasThree);
      if (this.streak === 3) {
        this.audio?.playOnFire();
      }
      this.ballVisual.fadeTrailOut();
      this.state = 'RESET';
      this.resetTimer = RESET_DELAY_S;
      return;
    }

    const hitGroundAfterArc =
      this.physics.scoreDetector.touchedFloor &&
      this.flightTimer > 0.6 &&
      this.ballPeakY > 2.3;
    const fellLow = this.flightTimer > 0.9 && t.position.y < 0.35;
    const timedOut = this.flightTimer >= MAX_FLIGHT_S;

    if (!this.currentOutcomeRecorded && (hitGroundAfterArc || fellLow || timedOut)) {
      const missOutcome = this.physics.scoreDetector.getMissOutcome();
      this.recordOutcome(missOutcome);
      if (missOutcome === 'AIRBALL') {
        this.audio?.playAirball();
      }
      this.ballVisual.fadeTrailOut();
      this.state = 'RESET';
      this.resetTimer = RESET_DELAY_S;
    }
  }

  private recordOutcome(outcome: ShotOutcome): void {
    this.currentOutcomeRecorded = true;
    const isMake = outcome === 'SWISH' || outcome === 'BANK_SHOT' || outcome === 'SCORED';

    if (this.mode === 'SERIES_5' && this.attempts < SERIES_LENGTH) {
      this.series[this.attempts].outcome = outcome;
    }

    this.attempts += 1;
    if (isMake) {
      this.made += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      if (outcome === 'SWISH') {
        this.swishes += 1;
      }
    } else {
      this.streak = 0;
    }
    this.ballVisual.setOnFire(this.streak >= 3);

    const text = OUTCOME_LABELS[outcome];
    const zoneTag = isMake && this.shotWasThree ? '3PT ' : '';
    this.feedbackToken += 1;
    this.currentFeedback = {
      outcome,
      label: `${zoneTag}${text.label}`,
      sublabel:
        this.mode === 'SERIES_5'
          ? `${this.made} / ${this.attempts}  •  ${text.sublabel}`
          : text.sublabel,
      token: this.feedbackToken,
    };
  }

  private prepareNextShot(): void {
    this.currentFeedback = null;
    this.lastFormBreakdown = null;
    this.currentOutcomeRecorded = false;
    this.pendingLaunch = null;
    this.releaseElapsed = 0;
    this.input.reset();
    this.hands.reset();
    this.physics.scoreDetector.reset();
    this.ballVisual.setTrailEnabled(false);
    this.state = 'IDLE';
  }

  private emitHud(): void {
    this.onHudUpdate({
      state: this.state,
      mode: this.mode,
      made: this.made,
      attempts: this.attempts,
      swishes: this.swishes,
      streak: this.streak,
      bestStreak: this.bestStreak,
      series: this.series,
      inputState: this.input.getState(),
      playerPos: this.movement.getPosition(),
      distanceToRimM: this.movement.getDistanceToRim(),
      isThreePointer: this.movement.isThreePointer(),
      activeSpotId: this.movement.getActiveSpotId(),
      lastFormBreakdown: this.lastFormBreakdown,
      feedback: this.currentFeedback,
    });
  }
}
