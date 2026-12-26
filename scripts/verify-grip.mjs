import * as THREE from 'three';

const BALL_RADIUS = 0.121;
const PALM_HALF_THICK = 0.013;
const PALM_CLEARANCE = 0.005;
const PALM_RADIUS = BALL_RADIUS + PALM_HALF_THICK + PALM_CLEARANCE;

function buildFingerSpecs(isRight) {
  const thumbSide = isRight ? -1 : 1;
  const splay = isRight ? 1.0 : 0.72;
  return [
    { name: 'Pinky', kx: -thumbSide * 0.036, ky: 0.032, spreadDeg: -thumbSide * 22 * splay, lengths: [0.028, 0.019, 0.015], radius: 0.0068 },
    { name: 'Ring', kx: -thumbSide * 0.013, ky: 0.044, spreadDeg: -thumbSide * 7 * splay, lengths: [0.036, 0.024, 0.017], radius: 0.0076 },
    { name: 'Middle', kx: thumbSide * 0.012, ky: 0.047, spreadDeg: thumbSide * 6 * splay, lengths: [0.04, 0.026, 0.018], radius: 0.008 },
    { name: 'Index', kx: thumbSide * 0.035, ky: 0.038, spreadDeg: thumbSide * 20 * splay, lengths: [0.036, 0.024, 0.017], radius: 0.0076 },
    { name: 'Thumb', kx: thumbSide * 0.042, ky: -0.004, spreadDeg: thumbSide * 58, lengths: [0.033, 0.024, 0.018], radius: 0.0086 },
  ];
}

function auditHandPose(poseLabel, isRight, normalArr, upArr) {
  const n = new THREE.Vector3(...normalArr).normalize();
  const upHint = new THREE.Vector3(...upArr).normalize();
  const y = upHint.clone().addScaledVector(n, -upHint.dot(n)).normalize();
  const x = new THREE.Vector3().crossVectors(y, n).normalize();

  const basis = new THREE.Matrix4().makeBasis(x, y, n);
  const q = new THREE.Quaternion().setFromRotationMatrix(basis);

  const palmPos = n.clone().multiplyScalar(PALM_RADIUS);
  const wristPos = palmPos.clone().addScaledVector(y, -0.054).addScaledVector(n, 0.016);

  // Palm inner surface clearance & wrist clearance
  const palmInnerClearance = palmPos.length() - PALM_HALF_THICK - BALL_RADIUS;
  const wristClearance = wristPos.length() - 0.026 - BALL_RADIUS;

  let minClearance = Math.min(palmInnerClearance, wristClearance);
  let maxFingerClearance = -Infinity;
  let worstLabel = palmInnerClearance < wristClearance ? 'palm' : 'wrist';

  const ballCenterLocal = new THREE.Vector3(0, 0, -PALM_RADIUS);

  for (const spec of buildFingerSpecs(isRight)) {
    const rShell = BALL_RADIUS + spec.radius + 0.003;
    const rawK = new THREE.Vector3(spec.kx, spec.ky, 0);
    const u0 = rawK.clone().sub(ballCenterLocal).normalize();
    const p0 = ballCenterLocal.clone().addScaledVector(u0, rShell + 0.002);

    const sRad = (spec.spreadDeg * Math.PI) / 180;
    const rawT = new THREE.Vector3(Math.sin(sRad), Math.cos(sRad), 0);
    const t0 = rawT.addScaledVector(u0, -rawT.dot(u0)).normalize();

    const pts = [p0];
    let arc = 0;
    for (const len of spec.lengths) {
      arc += len;
      const a = arc / rShell;
      pts.push(
        ballCenterLocal
          .clone()
          .addScaledVector(u0, Math.cos(a) * rShell)
          .addScaledVector(t0, Math.sin(a) * rShell),
      );
    }

    // Transform back to ball-centered rig coordinates to confirm frame invariance
    for (let j = 0; j < pts.length; j++) {
      const worldPt = pts[j].clone().applyQuaternion(q).add(palmPos);
      const rPart = spec.radius * (j === 0 ? 1.04 : j === 1 ? 0.96 : j === 2 ? 0.88 : 0.78);
      const clr = worldPt.length() - rPart - BALL_RADIUS;
      if (clr < minClearance) {
        minClearance = clr;
        worstLabel = `${spec.name}_J${j}`;
      }
      maxFingerClearance = Math.max(maxFingerClearance, clr);
    }

    for (let s = 0; s < 3; s++) {
      const mid = pts[s].clone().add(pts[s + 1]).multiplyScalar(0.5).applyQuaternion(q).add(palmPos);
      const rSeg = spec.radius * (s === 0 ? 1.04 : s === 1 ? 0.96 : 0.88);
      const clr = mid.length() - rSeg - BALL_RADIUS;
      if (clr < minClearance) {
        minClearance = clr;
        worstLabel = `${spec.name}_SEG${s}_MID`;
      }
    }
  }

  const ok = minClearance >= 0.0005 && maxFingerClearance <= 0.045;
  console.log(
    `[${poseLabel} ${isRight ? 'R' : 'L'}] palmClr=${(palmInnerClearance * 1000).toFixed(2)}mm wristClr=${(wristClearance * 1000).toFixed(2)}mm minClr=${(minClearance * 1000).toFixed(2)}mm (${worstLabel}) maxFingerClr=${(maxFingerClearance * 1000).toFixed(2)}mm => ${ok ? 'OK' : 'FAIL'}`,
  );
  return ok;
}

const results = [
  auditHandPose('IDLE', true, [0.26, -0.58, 0.77], [-0.08, 1.0, 0.15]),
  auditHandPose('IDLE', false, [-0.92, -0.14, 0.36], [0.12, 1.0, -0.1]),
  auditHandPose('AIMING', true, [0.16, -0.78, 0.6], [-0.05, 1.0, 0.35]),
  auditHandPose('AIMING', false, [-0.95, -0.06, 0.3], [0.1, 1.0, -0.05]),
];

const allOk = results.every(Boolean);
console.log(`\nGRIP CLEARANCE AUDIT: ${allOk ? 'PASS' : 'FAIL'}`);
if (!allOk) process.exit(1);
