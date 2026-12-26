import fs from 'node:fs';
import * as THREE from 'three';

const BALL_RADIUS = 0.121;
const HAND_SCALE = 1.12;
const PALM_CLEARANCE = 0.012;

const CHAINS = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  index: ['index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'],
  middle: ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
  ring: ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
  pinky: ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'],
};

function loadHandData(path, isRight) {
  const buf = fs.readFileSync(path);
  const g = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const byName = Object.fromEntries(g.nodes.map((n) => [n.name, n]));

  const backOut = isRight ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-1, 0, 0);
  const fingerFwd = new THREE.Vector3(0, -1, 0);
  const xAxis = new THREE.Vector3().crossVectors(fingerFwd, backOut).normalize();
  const glbBasis = new THREE.Matrix4().makeBasis(xAxis, fingerFwd, backOut);
  const alignQuat = new THREE.Quaternion().setFromRotationMatrix(glbBasis).invert();

  const palmInnerGlb = isRight
    ? new THREE.Vector3(0.026, -0.008, 0.006)
    : new THREE.Vector3(-0.025, -0.008, 0.006);
  const modelPos = palmInnerGlb.clone().multiplyScalar(-HAND_SCALE).applyQuaternion(alignQuat);

  const chains = {};
  for (const [key, names] of Object.entries(CHAINS)) {
    const bindP = names.map((n) => new THREE.Vector3(...(byName[n].translation || [0, 0, 0])));
    const bindQ = names.map((n) => new THREE.Quaternion(...(byName[n].rotation || [0, 0, 0, 1])));
    const relP = [new THREE.Vector3()];
    const relQ = [new THREE.Quaternion()];
    for (let i = 1; i < names.length; i++) {
      const invPrev = bindQ[i - 1].clone().invert();
      relP.push(bindP[i].clone().sub(bindP[i - 1]).applyQuaternion(invPrev));
      relQ.push(invPrev.clone().multiply(bindQ[i]));
    }
    chains[key] = { names, bindP, bindQ, relP, relQ };
  }

  return { alignQuat, modelPos, chains, isRight };
}

function toBallSpace(bonePosInGlb, data) {
  // handAnchor sits at (0, 0, BALL_RADIUS + PALM_CLEARANCE) in ball space, facing -Z toward ball center
  const pAnchor = bonePosInGlb
    .clone()
    .multiplyScalar(HAND_SCALE)
    .applyQuaternion(data.alignQuat)
    .add(data.modelPos);
  return pAnchor.add(new THREE.Vector3(0, 0, BALL_RADIUS + PALM_CLEARANCE));
}

function evalChain(data, key, curls, splay = 0, thumbMcCurl = 0) {
  const c = data.chains[key];
  const curP = c.bindP[0].clone();
  const curQ = c.bindQ[0].clone();
  if (key === 'thumb' && thumbMcCurl !== 0) {
    curQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -thumbMcCurl));
  }

  const out = [{ name: c.names[0], ballPos: toBallSpace(curP, data) }];
  for (let i = 1; i < c.names.length; i++) {
    curP.add(c.relP[i].clone().applyQuaternion(curQ));
    curQ.multiply(c.relQ[i]);
    if (i < c.names.length - 1) {
      const curl = curls[i - 1] || 0;
      if (curl !== 0) {
        curQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -curl));
      }
      if (i === 1 && splay !== 0) {
        curQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), splay));
      }
    }
    out.push({ name: c.names[i], ballPos: toBallSpace(curP, data) });
  }
  return out;
}

function audit(label, data, perFingerCurls, splaySign) {
  console.log(`\n=== ${label} (PALM_CLEARANCE=${(PALM_CLEARANCE * 1000).toFixed(1)}mm, SCALE=${HAND_SCALE}) ===`);
  const splays = {
    index: -splaySign * 0.14,
    middle: -splaySign * 0.03,
    ring: splaySign * 0.06,
    pinky: splaySign * 0.16,
  };

  let minClr = Infinity;
  let maxTipClr = -Infinity;

  for (const key of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    const c = perFingerCurls[key];
    const curls = key === 'thumb' ? c.slice(1) : c;
    const mc = key === 'thumb' ? c[0] : 0;
    const res = evalChain(data, key, curls, splays[key] || 0, mc);
    const tip = res[res.length - 1];
    const line = res
      .map((r) => {
        const clrMm = (r.ballPos.length() - BALL_RADIUS) * 1000;
        if (!r.name.endsWith('metacarpal')) {
          minClr = Math.min(minClr, clrMm);
        }
        return `${clrMm.toFixed(1)}mm`;
      })
      .join(' -> ');
    const tipClrMm = (tip.ballPos.length() - BALL_RADIUS) * 1000;
    maxTipClr = Math.max(maxTipClr, tipClrMm);
    console.log(`  ${key.padEnd(7)}: ${line}`);
  }

  const pass = minClr >= 2.0 && maxTipClr <= 18.0;
  console.log(`  => minClr=${minClr.toFixed(1)}mm  maxTipClr=${maxTipClr.toFixed(1)}mm  [${pass ? 'OK' : 'TUNE'}]`);
  return pass;
}

const left = loadHandData('public/models/hands/left.glb', false);
const right = loadHandData('public/models/hands/right.glb', true);

// Per-finger anatomy curls matched to basketball sphere radius (0.121 m)
// Remember: bone centers sit ~6-8mm inside the finger skin, so ~7-11mm bone clearance = flush skin contact!
const GRIP_CURLS = {
  thumb: [-0.22, 0.18, 0.22],
  index: [0.42, 0.36, 0.26],
  middle: [0.46, 0.40, 0.28],
  ring: [0.40, 0.34, 0.24],
  pinky: [0.30, 0.26, 0.18],
};

const lOk = audit('LEFT GUIDE', left, GRIP_CURLS, -1);
const rOk = audit('RIGHT SHOOTING', right, GRIP_CURLS, 1);

console.log(`\nGLB FK GRIP AUDIT: ${lOk && rOk ? 'PASS' : 'FAIL'}`);
if (!(lOk && rOk)) process.exit(1);
