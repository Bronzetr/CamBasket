import type { ShotFormBreakdown } from '../core/types';

export interface RawShotSample {
  armSpeed: number; // blended shooting-arm speed (sh-widths/s)
  elbowFlare: number; // effectiveFlare (0 = perfectly vertical)
  guideRelY: number; // guide wrist height relative to guide shoulder
  handProx: number; // guide-to-shooting wrist distance (sh-widths)
  peakElbowDeg: number; // peak shooting elbow angle at release (deg)
  wristSnapVel: number; // peak wrist snap / downward drop velocity
  shoulderTiltAbs: number; // |rSh.y - lSh.y| / shoulderWidth
  flareSigned: number; // signed flare direction for physical miss pull
  tiltSigned: number; // signed shoulder tilt
  rawAimOffset: number; // subtle horizontal aim offset
  twoHandHeave: boolean; // detected two-hand heave flag
}

export interface ShotZoneSignature {
  sampleCount: number;
  armSpeed: number;
  elbowFlare: number;
  guideRelY: number;
  handProx: number;
  peakElbowDeg: number;
  wristSnapVel: number;
  shoulderTiltAbs: number;
}

export interface PersonalShotProfile {
  version: 1;
  handedness: 'right' | 'left';
  tolerancePct: number; // default 0.22 (±22%)
  migratedTolV2?: boolean;
  ftDistanceM: number; // 4.6
  threePtDistanceM: number; // 6.95
  ft: ShotZoneSignature;
  threePt: ShotZoneSignature;
  createdAt: number;
}

export interface ProfileEvalResult {
  chargePower01: number;
  aimHorizontalOffset: number;
  elevationBias: number;
  wristSnapQuality: number;
  breakdown: ShotFormBreakdown;
  allWithinTolerance: boolean;
}

export const PROFILE_STORAGE_KEY = 'sunset-court-personal-profile-v1';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function computeZoneSignature(samples: RawShotSample[]): ShotZoneSignature {
  const n = Math.max(samples.length, 1);
  let armSpeed = 0;
  let elbowFlare = 0;
  let guideRelY = 0;
  let handProx = 0;
  let peakElbowDeg = 0;
  let wristSnapVel = 0;
  let shoulderTiltAbs = 0;

  for (const s of samples) {
    armSpeed += s.armSpeed;
    elbowFlare += s.elbowFlare;
    guideRelY += s.guideRelY;
    handProx += s.handProx;
    peakElbowDeg += s.peakElbowDeg;
    wristSnapVel += s.wristSnapVel;
    shoulderTiltAbs += s.shoulderTiltAbs;
  }

  return {
    sampleCount: samples.length,
    armSpeed: armSpeed / n,
    elbowFlare: elbowFlare / n,
    guideRelY: guideRelY / n,
    handProx: handProx / n,
    peakElbowDeg: peakElbowDeg / n,
    wristSnapVel: wristSnapVel / n,
    shoulderTiltAbs: shoulderTiltAbs / n,
  };
}

export function interpolateSignature(
  profile: PersonalShotProfile,
  distanceToRimM: number,
): ShotZoneSignature {
  const span = Math.max(profile.threePtDistanceM - profile.ftDistanceM, 0.5);
  const t = clamp((distanceToRimM - profile.ftDistanceM) / span, -0.75, 1.45);
  const ft = profile.ft;
  const tp = profile.threePt;

  return {
    sampleCount: Math.min(ft.sampleCount, tp.sampleCount),
    armSpeed: Math.max(0.6, lerp(ft.armSpeed, tp.armSpeed, t)),
    elbowFlare: Math.max(0, lerp(ft.elbowFlare, tp.elbowFlare, t)),
    guideRelY: lerp(ft.guideRelY, tp.guideRelY, t),
    handProx: Math.max(0.08, lerp(ft.handProx, tp.handProx, t)),
    peakElbowDeg: clamp(lerp(ft.peakElbowDeg, tp.peakElbowDeg, t), 95, 180),
    wristSnapVel: Math.max(0.3, lerp(ft.wristSnapVel, tp.wristSnapVel, t)),
    shoulderTiltAbs: Math.max(0, lerp(ft.shoulderTiltAbs, tp.shoulderTiltAbs, t)),
  };
}

/** Converts deviation/margin ratio (0 = exact mean, 1.0 = tolerance boundary) to 0..100 pillar score. */
function scoreWithinMargin(dev: number, margin: number): number {
  const safeM = Math.max(margin, 1e-4);
  if (dev <= safeM) {
    // 100 at exact mean, down to 76 at the tolerance edge
    return Math.round(clamp(100 - (dev / safeM) * 24, 76, 100));
  }
  // Outside tolerance: drops quickly below 55 so chip turns red and miss logic engages cleanly
  const over = (dev - safeM) / safeM;
  return Math.round(clamp(54 - over * 44, 0, 54));
}

export function evaluateAgainstSignature(
  sample: RawShotSample,
  target: ShotZoneSignature,
  tolerancePct: number,
  distanceToRimM: number,
  useRight: boolean,
): ProfileEvalResult {
  const tol = clamp(tolerancePct, 0.1, 0.4);
  const tolLabel = Math.round(tol * 100);

  // 1. Shooting-arm speed (±tol)
  const speedRatio = sample.armSpeed / Math.max(target.armSpeed, 0.4);
  const speedDev = Math.abs(speedRatio - 1);
  const speedPctDiff = Math.round((speedRatio - 1) * 100);
  const speedOk = speedDev <= tol;
  const speedHigh = speedRatio > 1 + tol;
  const speedVeryHigh = speedRatio > 1 + tol * 2.05;
  const speedLow = speedRatio < 1 - tol;
  const speedVeryLow = speedRatio < 1 - tol * 2.05;

  const speedStatus: ShotFormBreakdown['speedStatus'] = speedVeryHigh
    ? 'very_high'
    : speedHigh
      ? 'high'
      : speedVeryLow
        ? 'very_low'
        : speedLow
          ? 'low'
          : 'ok';

  // 2. Balance (relaxed webcam jitter margin)
  const tiltMargin = Math.max(target.shoulderTiltAbs * tol, 0.16);
  const tiltExcess = Math.max(0, sample.shoulderTiltAbs - target.shoulderTiltAbs);
  const balance = scoreWithinMargin(tiltExcess, tiltMargin);
  const balanceOk = tiltExcess <= tiltMargin;

  // 3. Elbow flare (tighter/more vertical is always good; Photo-1 chicken-wing still fails cleanly)
  const flareMargin = Math.max(target.elbowFlare * tol, 0.22);
  const flareExcess = Math.max(0, sample.elbowFlare - target.elbowFlare);
  const elbowAlign = scoreWithinMargin(flareExcess, flareMargin);
  const elbowOk = flareExcess <= flareMargin;

  // 4. Guide hand (relaxed height + proximity margins so slight hand shift doesn't punish)
  const guideYMargin = Math.max(Math.abs(target.guideRelY) * tol, 0.28);
  const guideYDev = Math.abs(sample.guideRelY - target.guideRelY);
  const proxMargin = Math.max(target.handProx * tol, 0.28);
  const proxDev = Math.abs(sample.handProx - target.handProx);
  const guideYScore = scoreWithinMargin(guideYDev, guideYMargin);
  const proxScore = scoreWithinMargin(proxDev, proxMargin);
  const guideHand = Math.min(guideYScore, proxScore);
  const guideOk = guideYDev <= guideYMargin && proxDev <= proxMargin;

  // 5. Extension (only under-extending below mean fails; reaching closer to 180° is good form)
  const degMargin = Math.max(target.peakElbowDeg * tol, 22);
  const underExt = Math.max(0, target.peakElbowDeg - sample.peakElbowDeg);
  const extension = scoreWithinMargin(underExt, degMargin);
  const extOk = underExt <= degMargin;

  // 6. Wrist snap velocity (informational HUD metric only — finger landmark jitters too much at 30fps for a %63 hard-lock)
  const snapMargin = Math.max(target.wristSnapVel * Math.max(tol * 2.5, 0.35), 0.75);
  const snapDev = Math.abs(sample.wristSnapVel - target.wristSnapVel);
  const wristSnap = scoreWithinMargin(snapDev, snapMargin);

  const speedScore = scoreWithinMargin(speedDev, tol);
  const overallScore = Math.round(
    balance * 0.12 +
      guideHand * 0.22 +
      elbowAlign * 0.22 +
      extension * 0.16 +
      wristSnap * 0.06 +
      speedScore * 0.22,
  );

  const alignOk = balanceOk && elbowOk && guideOk;
  const allWithinTolerance = speedOk && alignOk && extOk;

  const rawSign = Math.sign(sample.flareSigned * 0.7 + sample.tiltSigned * 0.3);
  const missSign = rawSign !== 0 ? rawSign : useRight ? 1 : -1;

  // Strict 1-to-1 Rapier3D outcome mapping (same verified physics bands!)
  let chargePower01: number;
  let aimHorizontalOffset: number;
  let tip: string;

  if (speedHigh) {
    if (speedVeryHigh) {
      chargePower01 = clamp(
        lerp(0.91, 1.0, (speedRatio - (1 + tol * 2.05)) / 0.35),
        0.91,
        1.0,
      );
      tip = `Hızın ortalamanın +%${speedPctDiff} üstünde — pota arkasına uçtu`;
    } else {
      chargePower01 = lerp(0.845, 0.875, (speedRatio - (1 + tol)) / (tol * 1.05));
      tip = `Hızın ortalamanın +%${speedPctDiff} üstünde — panyaya çarptı`;
    }
    if (!alignOk) {
      const worstAlign = Math.min(elbowAlign, guideHand, balance);
      const sev = clamp((55 - worstAlign) / 55, 0, 1);
      aimHorizontalOffset = missSign * lerp(0.18, 0.36, sev);
    } else {
      aimHorizontalOffset = clamp(sample.rawAimOffset * 0.18, -0.075, 0.075);
    }
  } else if (speedLow) {
    if (speedVeryLow) {
      chargePower01 = lerp(
        0.38,
        0.54,
        clamp((speedRatio - 0.35) / Math.max(1 - tol * 2.05 - 0.35, 0.1), 0, 1),
      );
      tip =
        distanceToRimM >= 6.0
          ? `Uzak mesafe (${distanceToRimM.toFixed(1)}m): Hızın ortalamanın %${Math.abs(speedPctDiff)} altında — kısa düştü`
          : `Hızın ortalamanın -%${Math.abs(speedPctDiff)} altında — kısa düştü`;
    } else {
      chargePower01 = lerp(
        0.616,
        0.625,
        (speedRatio - (1 - tol * 2.05)) / (tol * 1.05),
      );
      tip = `Hızın ortalamanın -%${Math.abs(speedPctDiff)} altında — ön çemberden sekti`;
    }
    aimHorizontalOffset = alignOk
      ? clamp(sample.rawAimOffset * 0.18, -0.075, 0.075)
      : missSign * 0.24;
  } else if (!alignOk) {
    // Speed was right inside ±tol, but alignment deviated outside personal mean -> side-rim clank!
    const worstAlign = Math.min(elbowAlign, guideHand, balance);
    const sev = clamp((55 - worstAlign) / 55, 0, 1);
    chargePower01 = 0.682;
    aimHorizontalOffset = missSign * lerp(0.34, 0.52, sev);
    if (!elbowOk) {
      tip = 'Dirsek hizan kişisel ortalamandan saptı — çemberden sekti';
    } else if (!guideOk) {
      tip = 'Destek elin kişisel ortalamandan saptı — çemberden sekti';
    } else {
      tip = 'Omuz dengen kişisel ortalamandan saptı — çemberden sekti';
    }
  } else if (!extOk) {
    // Speed & alignment OK, only arm extension came up short -> front-rim clank!
    chargePower01 = 0.622;
    aimHorizontalOffset = clamp(sample.rawAimOffset * 0.2, -0.1, 0.1);
    tip = 'Dirsek uzaman kişisel ortalamandan kısa kaldı — ön çemberden sekti';
  } else {
    // Every single parameter is inside ±tolerancePct of the user's personal average -> CLEAN SWISH!
    chargePower01 = clamp(0.68 + (speedRatio - 1) * 0.14, 0.665, 0.702);
    aimHorizontalOffset = clamp(sample.rawAimOffset * 0.18, -0.06, 0.06);
    tip = `Kişisel formunla tam isabet! (±%${tolLabel} içinde)`;
  }

  return {
    chargePower01,
    aimHorizontalOffset,
    elevationBias: clamp((sample.peakElbowDeg - target.peakElbowDeg) * 0.01, -0.25, 0.25),
    wristSnapQuality: wristSnap / 100,
    allWithinTolerance,
    breakdown: {
      overallScore,
      balance,
      guideHand,
      elbowAlign,
      extension,
      wristSnap,
      armSpeedRatio: Number(speedRatio.toFixed(2)),
      speedStatus,
      powerPct: Math.round(chargePower01 * 100),
      tip,
    },
  };
}

export function loadPersonalProfile(): PersonalShotProfile | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersonalShotProfile>;
    if (
      parsed.version !== 1 ||
      !parsed.ft ||
      !parsed.threePt ||
      typeof parsed.ft.armSpeed !== 'number' ||
      typeof parsed.threePt.armSpeed !== 'number'
    ) {
      return null;
    }
    const profile = parsed as PersonalShotProfile;
    if (!profile.migratedTolV2 && profile.tolerancePct <= 0.12) {
      profile.tolerancePct = 0.22;
      profile.migratedTolV2 = true;
      savePersonalProfile(profile);
    }
    return profile;
  } catch {
    return null;
  }
}

export function savePersonalProfile(profile: PersonalShotProfile): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPersonalProfile(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(PROFILE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
