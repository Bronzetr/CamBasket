export type GameState =
  | 'IDLE'
  | 'AIMING'
  | 'RELEASE'
  | 'FLIGHT'
  | 'RESET'
  | 'ROUND_COMPLETE';

export type GameMode = 'SERIES_5' | 'FREE_SHOOT';

export type ShotOutcome = 'SWISH' | 'BANK_SHOT' | 'SCORED' | 'MISS' | 'AIRBALL';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ShotFormBreakdown {
  overallScore: number; // 0..100
  balance: number; // 0..100
  guideHand: number; // 0..100
  elbowAlign: number; // 0..100
  extension: number; // 0..100
  wristSnap: number; // 0..100
  armSpeedRatio: number; // normalized shooting-arm speed (1.0 = ideal controlled tempo)
  speedStatus?: 'ok' | 'low' | 'very_low' | 'high' | 'very_high';
  powerPct: number; // launch power % produced by throw
  tip: string;
}

export interface ShotInputState {
  isAiming: boolean;
  armElevation01: number;
  aimHorizontalOffset: number;
  chargePower01: number;
  trackingConfidence: number;
  sourceName: string;
  formReadiness01?: number;
}

export interface ShotReleaseData {
  chargePower01: number;
  aimHorizontalOffset: number;
  elevationBias: number;
  wristSnapQuality: number;
  formBreakdown?: ShotFormBreakdown;
}

export interface SeriesShotRecord {
  index: number;
  outcome: ShotOutcome | null;
}

export interface LaunchSolution {
  position: Vec3;
  velocity: Vec3;
  angularVelocity: Vec3;
  launchAngleDeg: number;
  speed: number;
}

export interface HudSnapshot {
  state: GameState;
  mode: GameMode;
  made: number;
  attempts: number;
  swishes: number;
  streak: number;
  bestStreak: number;
  series: SeriesShotRecord[];
  inputState: ShotInputState;
  playerPos: { x: number; z: number };
  distanceToRimM: number;
  isThreePointer: boolean;
  activeSpotId: string | null;
  lastFormBreakdown: ShotFormBreakdown | null;
  feedback: {
    outcome: ShotOutcome;
    label: string;
    sublabel: string;
    token: number;
  } | null;
}
