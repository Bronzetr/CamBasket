import RAPIER from '@dimforge/rapier3d-compat';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outFile = path.resolve('scripts/.tmp-gesture-module.mjs');
const mapperFile = path.resolve('scripts/.tmp-mapper-module.mjs');
const profileFile = path.resolve('scripts/.tmp-profile-module.mjs');
await build({
  entryPoints: ['src/vision/ShotGestureDetector.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: outFile,
});
await build({
  entryPoints: ['src/physics/BallisticShotMapper.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: mapperFile,
});
await build({
  entryPoints: ['src/vision/PersonalShotProfile.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: profileFile,
});

const { ShotGestureDetector } = await import(`file://${outFile.replace(/\\/g, '/')}`);
const { BallisticShotMapper } = await import(`file://${mapperFile.replace(/\\/g, '/')}`);
const {
  computeZoneSignature,
  interpolateSignature,
  evaluateAgainstSignature,
} = await import(`file://${profileFile.replace(/\\/g, '/')}`);
const capturedReleases = {};

// Helper to create 33 MediaPipe Pose landmarks (raw Y-down normalized 0..1 space)
// Right side of person sits at x~0.40, left side at x~0.60 (shoulderWidth = 0.20)
function makePose(overrides = {}) {
  const arr = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.98 }));
  arr[11] = { x: 0.6, y: 0.42, z: 0, visibility: 0.99 }; // L shoulder
  arr[12] = { x: 0.4, y: 0.42, z: 0, visibility: 0.99 }; // R shoulder
  arr[13] = { x: 0.63, y: 0.58, z: 0, visibility: 0.98 }; // L elbow
  arr[14] = { x: 0.37, y: 0.58, z: 0, visibility: 0.98 }; // R elbow
  arr[15] = { x: 0.63, y: 0.72, z: 0, visibility: 0.98 }; // L wrist
  arr[16] = { x: 0.37, y: 0.72, z: 0, visibility: 0.98 }; // R wrist
  arr[19] = { x: 0.63, y: 0.76, z: 0, visibility: 0.95 }; // L index
  arr[20] = { x: 0.37, y: 0.76, z: 0, visibility: 0.95 }; // R index
  for (const [k, v] of Object.entries(overrides)) {
    arr[Number(k)] = { ...arr[Number(k)], ...v };
  }
  return arr;
}

const dt = 1 / 30;

// Test 1: Jittery idle arm stays READY with 0 false releases
{
  const det = new ShotGestureDetector();
  let t = 0;
  let releases = 0;
  for (let i = 0; i < 40; i++) {
    t += dt;
    const j = Math.sin(i * 3.7) * 0.012;
    const out = det.update(makePose({ 16: { y: 0.72 + j }, 20: { y: 0.76 + j } }), t, true);
    if (out.release) releases++;
  }
  console.log(`[Test 1: Jittery Idle] releases=${releases} => ${releases === 0 ? 'PASS' : 'FAIL'}`);
  if (releases !== 0) process.exit(1);
}

// Test 2: Controlled One-Motion Right (natural 5-frame release -> SWISH zone)
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let releaseIdx = -1;
  let count = 0;
  let stepIdx = 0;
  // Smooth gather: both hands rise together from waist to forehead (frames 0..17)
  for (let i = 0; i < 18; i++) {
    t += dt;
    stepIdx++;
    const p = i / 17;
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.54 - p * 0.16 }, // elbow tucked under wrist
        16: { x: 0.4, y: 0.68 - p * 0.36 }, // shooting wrist rises cleanly to forehead (y=0.32)
        20: { x: 0.4, y: 0.64 - p * 0.36 },
        13: { x: 0.58, y: 0.55 - p * 0.15 },
        15: { x: 0.51, y: 0.66 - p * 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
      releaseIdx = stepIdx;
    }
  }
  // Controlled 5-frame upward extension + crisp downward wrist drop
  for (let i = 0; i < 14; i++) {
    t += dt;
    stepIdx++;
    const p = Math.min(1, i / 5);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.12 },
        16: { x: 0.4, y: 0.32 - p * 0.16 },
        20: { x: 0.4, y: 0.28 - p * 0.08 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 - p * 0.02 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
      releaseIdx = stepIdx;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    releaseIdx > 18 &&
    !!fb &&
    fb.overallScore >= 78 &&
    release.chargePower01 >= 0.65 &&
    release.chargePower01 <= 0.72 &&
    fb.tip === 'Nizami şut formu!';
  capturedReleases.t2 = release;
  console.log(
    `[Test 2: Controlled One-Motion] count=${count} frame=${releaseIdx} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 3: Very Fast / Violent Right Throw (2-3 frames, clean posture -> flies over & behind backboard!)
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.54 - p * 0.16 },
        16: { x: 0.4, y: 0.68 - p * 0.36 },
        20: { x: 0.4, y: 0.64 - p * 0.36 },
        13: { x: 0.58, y: 0.55 - p * 0.15 },
        15: { x: 0.51, y: 0.66 - p * 0.33 },
      }),
      t,
      true,
    );
  }
  // Explosive 2-frame whip upward!
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 2);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.2 },
        16: { x: 0.4, y: 0.32 - p * 0.27 },
        20: { x: 0.4, y: 0.28 - p * 0.17 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 - p * 0.02 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    release.chargePower01 >= 0.9 &&
    fb.armSpeedRatio > 1.9 &&
    (fb.tip.includes('sert') || fb.tip.includes('hız'));
  capturedReleases.t3 = release;
  console.log(
    `[Test 3: Very Fast Throw] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 4: Too Soft / Wrist-Only Drop (minimal arm upward push -> short miss <= 0.60)
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  // Slowly bring hand to high set-point
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.5 - p * 0.12 },
        16: { x: 0.4, y: 0.56 - p * 0.24 },
        20: { x: 0.4, y: 0.48 - p * 0.24 },
        13: { x: 0.58, y: 0.5 - p * 0.1 },
        15: { x: 0.51, y: 0.55 - p * 0.22 },
      }),
      t,
      true,
    );
  }
  // Hold steady
  for (let i = 0; i < 6; i++) {
    t += dt;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.38 },
        16: { x: 0.4, y: 0.32 },
        20: { x: 0.4, y: 0.24 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
  }
  // Minimal arm lift (only 0.025) + lazy downward wrist drop
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 4);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.02 },
        16: { x: 0.4, y: 0.32 - p * 0.025 },
        20: { x: 0.4, y: 0.24 + p * 0.08 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    release.chargePower01 <= 0.6 &&
    (fb.tip.includes('düşük') || fb.tip.includes('hız') || fb.tip.includes('dirseğini'));
  capturedReleases.t4 = release;
  console.log(
    `[Test 4: Soft Wrist-Only] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 5: Two-Motion Set-Shot (controlled 5-frame extension + crisp downward wrist drop)
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  // Lift to high set-point
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = i / 13;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.52 - p * 0.14 },
        16: { x: 0.4, y: 0.62 - p * 0.3 },
        20: { x: 0.4, y: 0.56 - p * 0.28 },
        13: { x: 0.58, y: 0.52 - p * 0.12 },
        15: { x: 0.51, y: 0.6 - p * 0.27 },
      }),
      t,
      true,
    );
  }
  // Brief hold at set-point with loaded elbow
  for (let i = 0; i < 8; i++) {
    t += dt;
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 },
        16: { x: 0.4, y: 0.32 },
        20: { x: 0.4, y: 0.28 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  // Controlled 5-frame extension + downward gooseneck wrist drop
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.12 },
        16: { x: 0.4, y: 0.32 - p * 0.15 },
        20: { x: 0.4, y: 0.28 - p * 0.05 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    fb.overallScore >= 78 &&
    fb.wristSnap >= 75 &&
    release.chargePower01 >= 0.65 &&
    release.chargePower01 <= 0.72;
  console.log(
    `[Test 5: Two-Motion Set-Shot] count=${count} overall=${fb?.overallScore} wristSnap=${fb?.wristSnap} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 6: Low Guide Hand at waist -> low guideHand score & coaching tip mentions Destek
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.52 - p * 0.14 },
        16: { x: 0.4, y: 0.64 - p * 0.34 },
        20: { x: 0.4, y: 0.68 - p * 0.38 },
        15: { x: 0.68, y: 0.8 },
      }),
      t,
      true,
    );
  }
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.13 },
        16: { x: 0.4, y: 0.3 - p * 0.16 },
        20: { x: 0.4, y: 0.25 - p * 0.22 },
        15: { x: 0.68, y: 0.8 },
      }),
      t,
      true,
    );
    if (out.release) release = out.release;
  }
  const fb = release?.formBreakdown;
  const ok =
    !!fb &&
    fb.guideHand < 60 &&
    Math.abs(release.aimHorizontalOffset) >= 0.32 &&
    Math.abs(release.aimHorizontalOffset) <= 0.56 &&
    release.chargePower01 >= 0.66 &&
    release.chargePower01 <= 0.7 &&
    fb.tip.includes('Destek');
  capturedReleases.t6 = release;
  console.log(
    `[Test 6: Low Guide Hand] overall=${fb?.overallScore} guideHand=${fb?.guideHand} aim=${release?.aimHorizontalOffset?.toFixed(3)} power=${release?.chargePower01?.toFixed(3)} tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 7: True two-hand heave -> guideHand penalized, power >= 0.78, tip mentions İki elle
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.52 - p * 0.14 },
        16: { x: 0.4, y: 0.64 - p * 0.34 },
        20: { x: 0.4, y: 0.68 - p * 0.38 },
        13: { x: 0.58, y: 0.54 - p * 0.14 },
        15: { x: 0.51, y: 0.62 - p * 0.31 },
      }),
      t,
      true,
    );
  }
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 3);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.14 },
        16: { x: 0.4, y: 0.3 - p * 0.15 },
        20: { x: 0.4, y: 0.25 - p * 0.22 },
        13: { x: 0.58, y: 0.4 - p * 0.18 },
        15: { x: 0.51, y: 0.31 - p * 0.26 },
      }),
      t,
      true,
    );
    if (out.release) release = out.release;
  }
  const fb = release?.formBreakdown;
  const ok =
    !!fb &&
    fb.guideHand < 75 &&
    release.chargePower01 >= 0.78 &&
    fb.tip.includes('İki elle');
  console.log(
    `[Test 7: True Two-Hand Heave] overall=${fb?.overallScore} guideHand=${fb?.guideHand} power=${release?.chargePower01?.toFixed(3)} tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 8: Left-handed controlled one-motion shot
{
  const det = new ShotGestureDetector();
  det.updateSettings({ handedness: 'left', sensitivity: 1.0 });
  let t = 0;
  let release = null;
  let count = 0;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    const out = det.update(
      makePose({
        13: { x: 0.61, y: 0.54 - p * 0.16 },
        15: { x: 0.6, y: 0.68 - p * 0.36 },
        19: { x: 0.6, y: 0.64 - p * 0.36 },
        14: { x: 0.42, y: 0.55 - p * 0.15 },
        16: { x: 0.49, y: 0.66 - p * 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = det.update(
      makePose({
        13: { x: 0.61, y: 0.38 - p * 0.12 },
        15: { x: 0.6, y: 0.32 - p * 0.16 },
        19: { x: 0.6, y: 0.28 - p * 0.08 },
        14: { x: 0.42, y: 0.4 },
        16: { x: 0.49, y: 0.33 - p * 0.02 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    fb.overallScore >= 78 &&
    release.chargePower01 >= 0.65 &&
    release.chargePower01 <= 0.72;
  console.log(
    `[Test 8: Left-Handed Controlled] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 9 (Photo 1): Flared Chicken-Wing + Wrist-Only Drop -> blocked OR severe miss
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  // Hold chicken-wing pose (right elbow flared far outward to raw x=0.25 vs shoulder x=0.40, low guide hand)
  for (let i = 0; i < 16; i++) {
    t += dt;
    det.update(
      makePose({
        14: { x: 0.25, y: 0.44 }, // wide chicken-wing elbow
        16: { x: 0.42, y: 0.30 },
        20: { x: 0.42, y: 0.22 },
        15: { x: 0.68, y: 0.80 }, // guide hand down low
      }),
      t,
      true,
    );
  }
  // Drop wrist only (no upward arm extension!)
  for (let i = 0; i < 12; i++) {
    t += dt;
    const p = Math.min(1, i / 4);
    const out = det.update(
      makePose({
        14: { x: 0.25, y: 0.44 },
        16: { x: 0.42, y: 0.30 + p * 0.02 },
        20: { x: 0.42, y: 0.22 + p * 0.14 },
        15: { x: 0.68, y: 0.80 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 0 ||
    (!!fb &&
      fb.elbowAlign < 35 &&
      Math.abs(release.aimHorizontalOffset) >= 0.45 &&
      release.chargePower01 <= 0.55);
  console.log(
    `[Test 9: Photo-1 Wing + Wrist Drop] count=${count} elbowAlign=${fb?.elbowAlign ?? 'blocked'} aim=${release?.aimHorizontalOffset?.toFixed(3) ?? 'n/a'} power=${release?.chargePower01?.toFixed(3) ?? 'n/a'} => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 10 (Photo 1): Flared Chicken-Wing + Upward Arm Push -> guaranteed off-line miss & elbow coaching tip
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.26, y: 0.54 - p * 0.14 }, // chicken-wing flared outward
        16: { x: 0.42, y: 0.64 - p * 0.32 },
        20: { x: 0.42, y: 0.60 - p * 0.32 },
        13: { x: 0.58, y: 0.55 - p * 0.15 },
        15: { x: 0.51, y: 0.64 - p * 0.31 },
      }),
      t,
      true,
    );
  }
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = det.update(
      makePose({
        14: { x: 0.26 + p * 0.04, y: 0.40 - p * 0.12 },
        16: { x: 0.42 - p * 0.12, y: 0.32 - p * 0.22 },
        20: { x: 0.42 - p * 0.12, y: 0.28 - p * 0.14 },
        13: { x: 0.58, y: 0.40 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    fb.elbowAlign < 35 &&
    Math.abs(release.aimHorizontalOffset) >= 0.32 &&
    Math.abs(release.aimHorizontalOffset) <= 0.56 &&
    release.chargePower01 >= 0.66 &&
    release.chargePower01 <= 0.7 &&
    fb.tip.includes('Dirsek');
  capturedReleases.t10 = release;
  console.log(
    `[Test 10: Photo-1 Wing + Push] count=${count} overall=${fb?.overallScore} elbowAlign=${fb?.elbowAlign} aim=${release?.aimHorizontalOffset?.toFixed(3)} power=${release?.chargePower01?.toFixed(3)} tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 11 (Photo 2): Tucked Front Elbow (~48°) + Raised Guide Hand -> clean SWISH
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  // Tucked front elbow stacked cleanly under wrist & shoulder (loaded ~48° angle matching Photo 2)
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.41, y: 0.52 - p * 0.08 }, // stays tucked right in front of shoulder (0.40)
        16: { x: 0.44, y: 0.48 - p * 0.12 }, // rises cleanly beside forehead (flare=0.15 <= 0.22)
        20: { x: 0.44, y: 0.42 - p * 0.10 },
        13: { x: 0.58, y: 0.52 - p * 0.12 },
        15: { x: 0.52, y: 0.46 - p * 0.13 }, // raised guide hand beside ball
      }),
      t,
      true,
    );
  }
  // Controlled 5-frame extension upward (matching natural tempo)
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = det.update(
      makePose({
        14: { x: 0.41, y: 0.44 - p * 0.12 },
        16: { x: 0.44 - p * 0.03, y: 0.36 - p * 0.16 },
        20: { x: 0.44 - p * 0.03, y: 0.32 - p * 0.08 },
        13: { x: 0.58, y: 0.40 },
        15: { x: 0.52, y: 0.33 - p * 0.01 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    fb.elbowAlign >= 95 &&
    fb.guideHand >= 95 &&
    fb.overallScore >= 95 &&
    release.chargePower01 >= 0.65 &&
    release.chargePower01 <= 0.72 &&
    Math.abs(release.aimHorizontalOffset) <= 0.08 &&
    fb.tip === 'Nizami şut formu!';
  console.log(
    `[Test 11: Photo-2 Tucked Front] count=${count} overall=${fb?.overallScore} elbowAlign=${fb?.elbowAlign} guideHand=${fb?.guideHand} aim=${release?.aimHorizontalOffset?.toFixed(3)} power=${release?.chargePower01?.toFixed(3)} tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 12 (Desk Distance, shoulderWidth = 0.35 matching Photo 2): natural 5-frame desk shot -> SWISH!
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  const desk = (ov = {}) =>
    makePose({
      11: { x: 0.675, y: 0.56 }, // L shoulder (shoulderWidth = 0.35)
      12: { x: 0.325, y: 0.56 }, // R shoulder
      ...ov,
    });
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      desk({
        14: { x: 0.35, y: 0.66 - p * 0.14 }, // tucked right in front of shoulder
        16: { x: 0.38, y: 0.60 - p * 0.22 }, // rises cleanly to forehead (y=0.38)
        20: { x: 0.38, y: 0.54 - p * 0.22 },
        13: { x: 0.64, y: 0.66 - p * 0.16 },
        15: { x: 0.55, y: 0.60 - p * 0.22 }, // raised guide hand beside ball
      }),
      t,
      true,
    );
  }
  // Natural 5-frame desk push (dy = 0.17)
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = det.update(
      desk({
        14: { x: 0.35, y: 0.52 - p * 0.12 },
        16: { x: 0.38, y: 0.38 - p * 0.17 },
        20: { x: 0.38, y: 0.32 - p * 0.09 },
        13: { x: 0.64, y: 0.50 },
        15: { x: 0.55, y: 0.38 - p * 0.01 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    fb.overallScore >= 90 &&
    release.chargePower01 >= 0.65 &&
    release.chargePower01 <= 0.72 &&
    fb.tip === 'Nizami şut formu!';
  console.log(
    `[Test 12: Desk Distance Normal] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 13: 3PT (7.0m) with gentle FT desk speed -> falls SHORT!
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  const desk = (ov = {}) =>
    makePose({
      11: { x: 0.675, y: 0.56 },
      12: { x: 0.325, y: 0.56 },
      ...ov,
    });
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      desk({
        14: { x: 0.35, y: 0.66 - p * 0.14 },
        16: { x: 0.38, y: 0.60 - p * 0.22 },
        20: { x: 0.38, y: 0.54 - p * 0.22 },
        13: { x: 0.64, y: 0.66 - p * 0.16 },
        15: { x: 0.55, y: 0.60 - p * 0.22 },
      }),
      t,
      true,
      7.0,
    );
  }
  // Gentle 7-frame push (dy = 0.14) — fine for FT, too slow for 7.0m 3PT (< 1.25 * 1.31)
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 7);
    const out = det.update(
      desk({
        14: { x: 0.35, y: 0.52 - p * 0.10 },
        16: { x: 0.38, y: 0.38 - p * 0.14 },
        20: { x: 0.38, y: 0.32 - p * 0.06 },
        13: { x: 0.64, y: 0.50 },
        15: { x: 0.55, y: 0.38 - p * 0.01 },
      }),
      t,
      true,
      7.0,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    release.chargePower01 <= 0.64 &&
    fb.armSpeedRatio < 0.48 &&
    fb.tip.includes('Uzak mesafe');
  console.log(
    `[Test 13: 3PT Gentle -> Short] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 14: 3PT (7.0m) with brisk 3PT desk speed -> SWISH!
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  const desk = (ov = {}) =>
    makePose({
      11: { x: 0.675, y: 0.56 },
      12: { x: 0.325, y: 0.56 },
      ...ov,
    });
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      desk({
        14: { x: 0.35, y: 0.66 - p * 0.14 },
        16: { x: 0.38, y: 0.60 - p * 0.22 },
        20: { x: 0.38, y: 0.54 - p * 0.22 },
        13: { x: 0.64, y: 0.66 - p * 0.16 },
        15: { x: 0.55, y: 0.60 - p * 0.22 },
      }),
      t,
      true,
      7.0,
    );
  }
  // Brisk 4-frame push (dy = 0.20) for 7.0m 3PT
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 4);
    const out = det.update(
      desk({
        14: { x: 0.35, y: 0.52 - p * 0.14 },
        16: { x: 0.38, y: 0.38 - p * 0.20 },
        20: { x: 0.38, y: 0.32 - p * 0.12 },
        13: { x: 0.64, y: 0.50 },
        15: { x: 0.55, y: 0.38 - p * 0.01 },
      }),
      t,
      true,
      7.0,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    fb.overallScore >= 90 &&
    release.chargePower01 >= 0.65 &&
    release.chargePower01 <= 0.72 &&
    fb.tip === 'Nizami şut formu!';
  capturedReleases.t14 = release;
  console.log(
    `[Test 14: 3PT Brisk -> SWISH] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 15: Moderately Too Fast FT Throw -> Backboard Slam (0.845..0.875, NO lucky bank, NO over-BB)
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.54 - p * 0.16 },
        16: { x: 0.4, y: 0.68 - p * 0.36 },
        20: { x: 0.4, y: 0.64 - p * 0.36 },
        13: { x: 0.58, y: 0.55 - p * 0.15 },
        15: { x: 0.51, y: 0.66 - p * 0.33 },
      }),
      t,
      true,
    );
  }
  // Brisk 3-frame push (dy = 0.17) -> lands inside [5.6, 7.0] moderately fast band
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 3);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.13 },
        16: { x: 0.4, y: 0.32 - p * 0.17 },
        20: { x: 0.4, y: 0.28 - p * 0.09 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 - p * 0.02 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    release.chargePower01 >= 0.84 &&
    release.chargePower01 <= 0.88 &&
    (fb.tip.includes('panya') || fb.tip.includes('yüksek'));
  capturedReleases.t15 = release;
  console.log(
    `[Test 15: Mod-Fast FT -> BB Slam] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// Test 16: Slightly Too Slow FT Throw -> Front-Rim Clank (0.622..0.634)
{
  const det = new ShotGestureDetector();
  let t = 0;
  let release = null;
  let count = 0;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.52 - p * 0.14 },
        16: { x: 0.4, y: 0.62 - p * 0.3 },
        20: { x: 0.4, y: 0.56 - p * 0.28 },
        13: { x: 0.58, y: 0.52 - p * 0.12 },
        15: { x: 0.51, y: 0.6 - p * 0.27 },
      }),
      t,
      true,
    );
  }
  // Hold steady briefly
  for (let i = 0; i < 6; i++) {
    t += dt;
    det.update(
      makePose({
        14: { x: 0.39, y: 0.38 },
        16: { x: 0.4, y: 0.32 },
        20: { x: 0.4, y: 0.26 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
  }
  // Slightly slow 8-frame push (dy = 0.07) + crisp wrist drop -> lands in (1.00, 1.25) front-rim band
  for (let i = 0; i < 16; i++) {
    t += dt;
    const p = Math.min(1, i / 8);
    const out = det.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.055 },
        16: { x: 0.4, y: 0.32 - p * 0.07 },
        20: { x: 0.4, y: 0.26 + p * 0.05 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 },
      }),
      t,
      true,
    );
    if (out.release) {
      count++;
      release = out.release;
    }
  }
  const fb = release?.formBreakdown;
  const ok =
    count === 1 &&
    !!fb &&
    release.chargePower01 >= 0.61 &&
    release.chargePower01 <= 0.63 &&
    fb.tip.includes('çember');
  capturedReleases.t16 = release;
  console.log(
    `[Test 16: Slightly Slow -> Front Rim] count=${count} overall=${fb?.overallScore} spdRatio=${fb?.armSpeedRatio} power=${release?.chargePower01?.toFixed(3)} (${fb?.powerPct}%) tip="${fb?.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    console.log('  breakdown:', fb);
    process.exit(1);
  }
}

// === End-to-End Rapier3D Physical Outcome Proofs ===
await RAPIER.init();
const mapper = new BallisticShotMapper();
const G = 9.81;
const DT = 1 / 120;
const RIM = { x: 0, y: 3.05, z: -4.6 };
const BB = { x: 0, y: 3.35, z: -4.98, w: 1.83, h: 1.07, t: 0.04 };

function simulateRelease(release, playerPos = { x: 0, z: 0 }) {
  const s = mapper.computeLaunch(release, playerPos);
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 });
  w.timestep = DT;
  const eq = new RAPIER.EventQueue(true);
  const tags = new Map();
  const hb = w.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  tags.set(
    w
      .createCollider(
        RAPIER.ColliderDesc.cuboid(BB.w / 2, BB.h / 2, BB.t / 2)
          .setTranslation(BB.x, BB.y, BB.z)
          .setRestitution(0.58)
          .setFriction(0.35)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        hb,
      )
      .handle,
    'BB',
  );
  const ringR = 0.2286 + 0.011;
  const hl = ringR * Math.sin(Math.PI / 16);
  for (let i = 0; i < 16; i++) {
    const th = (2 * Math.PI * i) / 16;
    const tx = -Math.sin(th);
    const tz = Math.cos(th);
    const sr = Math.SQRT1_2;
    tags.set(
      w
        .createCollider(
          RAPIER.ColliderDesc.capsule(hl, 0.011)
            .setTranslation(RIM.x + ringR * Math.cos(th), RIM.y, RIM.z + ringR * Math.sin(th))
            .setRotation({ x: tz * sr, y: 0, z: -tx * sr, w: sr })
            .setRestitution(0.62)
            .setFriction(0.25)
            .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
          hb,
        )
        .handle,
      'RIM',
    );
  }
  tags.set(
    w
      .createCollider(
        RAPIER.ColliderDesc.cylinder(0.035, 0.175)
          .setTranslation(0, 3.07, -4.6)
          .setSensor(true)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        hb,
      )
      .handle,
    'TOP',
  );
  tags.set(
    w
      .createCollider(
        RAPIER.ColliderDesc.cylinder(0.05, 0.185)
          .setTranslation(0, 2.76, -4.6)
          .setSensor(true)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        hb,
      )
      .handle,
    'BOT',
  );
  const ballBody = w.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(s.position.x, s.position.y, s.position.z)
      .setLinvel(s.velocity.x, s.velocity.y, s.velocity.z)
      .setAngvel(s.angularVelocity, true)
      .setCcdEnabled(true)
      .setLinearDamping(0)
      .setAngularDamping(0.08),
  );
  tags.set(
    w
      .createCollider(
        RAPIER.ColliderDesc.ball(0.121)
          .setMass(0.62)
          .setRestitution(0.76)
          .setFriction(0.55)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        ballBody,
      )
      .handle,
    'BALL',
  );

  let hitRim = false;
  let hitBB = false;
  let topAt = null;
  let scored = null;
  let yAtBB = null;
  let t = 0;
  for (let i = 0; i < 420; i++) {
    w.step(eq);
    t += DT;
    const tr = ballBody.translation();
    const v = ballBody.linvel();
    if (yAtBB === null && tr.z <= -4.96) yAtBB = tr.y;
    eq.drainCollisionEvents((h1, h2, st) => {
      if (!st) return;
      const t1 = tags.get(h1);
      const t2 = tags.get(h2);
      if (t1 === 'BALL' || t2 === 'BALL') {
        const o = t1 === 'BALL' ? t2 : t1;
        if (o === 'BB') hitBB = true;
        if (o === 'RIM') hitRim = true;
        if (o === 'TOP' && v.y < -0.25 && !scored) topAt = t;
        if (o === 'BOT' && !scored && topAt !== null && v.y < -0.15) {
          scored = !hitRim && !hitBB ? 'SWISH' : hitBB && !hitRim ? 'BANK_SHOT' : 'SCORED';
        }
      }
    });
    if (scored) break;
  }
  eq.free();
  w.free();
  return { outcome: scored ?? 'MISS', hitRim, hitBB, overBB: yAtBB !== null && yAtBB > 3.88 };
}

console.log('\n=== END-TO-END RAPIER3D OUTCOME PROOFS ===');
const proofs = [
  ['1. Controlled FT -> SWISH', capturedReleases.t2, { x: 0, z: 0 }, (r) => r.outcome === 'SWISH'],
  ['2. Very Fast FT -> Over BB', capturedReleases.t3, { x: 0, z: 0 }, (r) => r.outcome === 'MISS' && r.overBB],
  ['3. Mod-Fast FT -> BB Slam', capturedReleases.t15, { x: 0, z: 0 }, (r) => r.outcome === 'MISS' && r.hitBB],
  ['4. Very Slow FT -> Airball', capturedReleases.t4, { x: 0, z: 0 }, (r) => r.outcome === 'MISS' && !r.hitRim && !r.hitBB],
  ['5. Slightly Slow FT -> Front Rim', capturedReleases.t16, { x: 0, z: 0 }, (r) => r.outcome === 'MISS' && r.hitRim],
  ['6. Photo-1 Wing FT -> Side Rim', capturedReleases.t10, { x: 0, z: 0 }, (r) => r.outcome === 'MISS' && r.hitRim],
  ['7. Low Guide FT -> Side Rim', capturedReleases.t6, { x: 0, z: 0 }, (r) => r.outcome === 'MISS' && r.hitRim],
  ['8. 3PT Brisk (7.0m) -> SWISH', capturedReleases.t14, { x: 0, z: 2.35 }, (r) => r.outcome === 'SWISH'],
];
for (const [label, rel, pos, check] of proofs) {
  const res = simulateRelease(rel, pos);
  const pass = check(res);
  console.log(
    `[Proof ${label}] outcome=${res.outcome} rim=${res.hitRim} bb=${res.hitBB} overBB=${res.overBB} => ${pass ? 'PASS' : 'FAIL'}`,
  );
  if (!pass) {
    fs.unlinkSync(outFile);
    fs.unlinkSync(mapperFile);
    fs.unlinkSync(profileFile);
    process.exit(1);
  }
}

// === Personal Shot Profile (8 FT + 8 3PT, ±10% Tolerance) Tests + Rapier3D Proofs ===
console.log('\n=== PERSONAL SHOT PROFILE (±10% TOLERANCE) ===');

// Verify recording mode emits recordedSample and suppresses live release
{
  const recDet = new ShotGestureDetector();
  recDet.setRecordingMode(true);
  let t = 0;
  let recCount = 0;
  let relCount = 0;
  for (let i = 0; i < 18; i++) {
    t += dt;
    const p = i / 17;
    const out = recDet.update(
      makePose({
        14: { x: 0.39, y: 0.54 - p * 0.16 },
        16: { x: 0.4, y: 0.68 - p * 0.36 },
        20: { x: 0.4, y: 0.64 - p * 0.36 },
        13: { x: 0.58, y: 0.55 - p * 0.15 },
        15: { x: 0.51, y: 0.66 - p * 0.33 },
      }),
      t,
      true,
      4.6,
    );
    if (out.recordedSample) recCount++;
    if (out.release) relCount++;
  }
  for (let i = 0; i < 14; i++) {
    t += dt;
    const p = Math.min(1, i / 5);
    const out = recDet.update(
      makePose({
        14: { x: 0.39, y: 0.38 - p * 0.12 },
        16: { x: 0.4, y: 0.32 - p * 0.16 },
        20: { x: 0.4, y: 0.28 - p * 0.08 },
        13: { x: 0.58, y: 0.4 },
        15: { x: 0.51, y: 0.33 - p * 0.02 },
      }),
      t,
      true,
      4.6,
    );
    if (out.recordedSample) recCount++;
    if (out.release) relCount++;
  }
  const ok = recCount === 1 && relCount === 0;
  console.log(`[Recording Mode] recorded=${recCount} liveRelease=${relCount} => ${ok ? 'PASS' : 'FAIL'}`);
  if (!ok) process.exit(1);
}

const makeSample = (overrides = {}) => ({
  armSpeed: 2.4,
  elbowFlare: 0.12,
  guideRelY: 0.35,
  handProx: 0.55,
  peakElbowDeg: 155,
  wristSnapVel: 2.5,
  shoulderTiltAbs: 0.04,
  flareSigned: 0.12,
  tiltSigned: 0.02,
  rawAimOffset: 0.04,
  twoHandHeave: false,
  ...overrides,
});

const ftSamples = [
  makeSample({ armSpeed: 2.32 }),
  makeSample({ armSpeed: 2.36 }),
  makeSample({ armSpeed: 2.38 }),
  makeSample({ armSpeed: 2.4 }),
  makeSample({ armSpeed: 2.4 }),
  makeSample({ armSpeed: 2.42 }),
  makeSample({ armSpeed: 2.44 }),
  makeSample({ armSpeed: 2.48 }),
];
const threePtSamples = [
  makeSample({ armSpeed: 3.3 }),
  makeSample({ armSpeed: 3.35 }),
  makeSample({ armSpeed: 3.38 }),
  makeSample({ armSpeed: 3.4 }),
  makeSample({ armSpeed: 3.4 }),
  makeSample({ armSpeed: 3.42 }),
  makeSample({ armSpeed: 3.45 }),
  makeSample({ armSpeed: 3.5 }),
];

const profile = {
  version: 1,
  handedness: 'right',
  tolerancePct: 0.22,
  migratedTolV2: true,
  ftDistanceM: 4.6,
  threePtDistanceM: 6.95,
  ft: computeZoneSignature(ftSamples),
  threePt: computeZoneSignature(threePtSamples),
  createdAt: Date.now(),
};

const ftTarget = interpolateSignature(profile, 4.6);
const tpTarget = interpolateSignature(profile, 6.95);

function runProfileProof(label, sample, target, distM, pos, check) {
  const ev = evaluateAgainstSignature(sample, target, profile.tolerancePct, distM, true);
  const rel = {
    chargePower01: ev.chargePower01,
    aimHorizontalOffset: ev.aimHorizontalOffset,
    elevationBias: ev.elevationBias,
    wristSnapQuality: ev.wristSnapQuality,
    formBreakdown: ev.breakdown,
  };
  const sim = simulateRelease(rel, pos);
  const ok = check(ev, sim);
  console.log(
    `[${label}] spdR=${ev.breakdown.armSpeedRatio} pwr=${ev.chargePower01.toFixed(3)} aim=${ev.aimHorizontalOffset.toFixed(3)} => ${sim.outcome} (rim=${sim.hitRim} bb=${sim.hitBB} overBB=${sim.overBB}) tip="${ev.breakdown.tip}" => ${ok ? 'PASS' : 'FAIL'}`,
  );
  if (!ok) {
    fs.unlinkSync(outFile);
    fs.unlinkSync(mapperFile);
    fs.unlinkSync(profileFile);
    process.exit(1);
  }
}

runProfileProof(
  'Test 17: FT within ±22% (+14%) -> SWISH',
  makeSample({ armSpeed: 2.74 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => ev.allWithinTolerance && s.outcome === 'SWISH',
);
runProfileProof(
  'Test 18: FT +32% -> BB Slam',
  makeSample({ armSpeed: 3.17 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => !ev.allWithinTolerance && s.outcome === 'MISS' && s.hitBB,
);
runProfileProof(
  'Test 19: FT +55% -> Over BB',
  makeSample({ armSpeed: 3.72 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => !ev.allWithinTolerance && s.outcome === 'MISS' && s.overBB,
);
runProfileProof(
  'Test 20: FT -30% -> Front Rim',
  makeSample({ armSpeed: 1.68 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => !ev.allWithinTolerance && s.outcome === 'MISS' && s.hitRim,
);
runProfileProof(
  'Test 21: FT -55% -> Short Airball',
  makeSample({ armSpeed: 1.08 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => !ev.allWithinTolerance && s.outcome === 'MISS' && !s.hitRim && !s.hitBB,
);
runProfileProof(
  'Test 22a: 3PT at FT speed (-29%) -> Front Rim Miss',
  makeSample({ armSpeed: 2.4 }),
  tpTarget,
  6.95,
  { x: 0, z: 2.35 },
  (ev, s) => !ev.allWithinTolerance && s.outcome === 'MISS' && s.hitRim,
);
runProfileProof(
  'Test 22b: 3PT at 3PT mean -> SWISH',
  makeSample({ armSpeed: 3.4 }),
  tpTarget,
  6.95,
  { x: 0, z: 2.35 },
  (ev, s) => ev.allWithinTolerance && s.outcome === 'SWISH',
);
runProfileProof(
  'Test 23: FT chicken-wing elbow (0.46) -> Side Rim',
  makeSample({ armSpeed: 2.4, elbowFlare: 0.46 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => !ev.allWithinTolerance && s.outcome === 'MISS' && s.hitRim,
);
runProfileProof(
  'Test 24a: FT noisy wristSnap (-45%) -> SWISH',
  makeSample({ armSpeed: 2.4, wristSnapVel: 1.35 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) => ev.allWithinTolerance && ev.chargePower01 >= 0.665 && s.outcome === 'SWISH',
);
runProfileProof(
  'Test 24b: FT under-extended elbow (115°) -> Front Rim',
  makeSample({ armSpeed: 2.4, peakElbowDeg: 115 }),
  ftTarget,
  4.6,
  { x: 0, z: 0 },
  (ev, s) =>
    !ev.allWithinTolerance &&
    ev.chargePower01 === 0.622 &&
    s.outcome === 'MISS' &&
    s.hitRim,
);

fs.unlinkSync(outFile);
fs.unlinkSync(mapperFile);
fs.unlinkSync(profileFile);
console.log('\nALL 24 GESTURE, PROFILE & RAPIER3D VERIFICATIONS: PASS');
