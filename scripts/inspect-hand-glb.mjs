import fs from 'node:fs';
import * as THREE from 'three';

function readGlbJson(path) {
  const buf = fs.readFileSync(path);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error('Not a GLB');
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  if (chunkType !== 0x4e4f534a) throw new Error('Missing JSON chunk');
  return JSON.parse(buf.toString('utf8', 20, 20 + chunkLen));
}

function inspect(label, path) {
  const gltf = readGlbJson(path);
  console.log(`\n=== ${label} (${path}) ===`);
  const nodes = gltf.nodes || [];
  const parents = new Map();
  nodes.forEach((n, i) => {
    (n.children || []).forEach((c) => parents.set(c, i));
  });

  const worldMat = new Map();
  const getWorld = (i) => {
    if (worldMat.has(i)) return worldMat.get(i);
    const n = nodes[i];
    const m = new THREE.Matrix4();
    if (n.matrix) {
      m.fromArray(n.matrix);
    } else {
      const t = new THREE.Vector3(...(n.translation || [0, 0, 0]));
      const q = new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1]));
      const s = new THREE.Vector3(...(n.scale || [1, 1, 1]));
      m.compose(t, q, s);
    }
    if (parents.has(i)) {
      m.premultiply(getWorld(parents.get(i)));
    }
    worldMat.set(i, m);
    return m;
  };

  const watch = new Set([
    'wrist',
    'thumb-metacarpal',
    'thumb-phalanx-proximal',
    'thumb-phalanx-distal',
    'thumb-tip',
    'index-finger-metacarpal',
    'index-finger-phalanx-proximal',
    'index-finger-phalanx-intermediate',
    'index-finger-tip',
    'middle-finger-metacarpal',
    'middle-finger-phalanx-proximal',
    'middle-finger-phalanx-intermediate',
    'middle-finger-phalanx-distal',
    'middle-finger-tip',
    'ring-finger-phalanx-proximal',
    'pinky-finger-phalanx-proximal',
    'pinky-finger-tip',
  ]);

  const posMap = {};
  nodes.forEach((n, i) => {
    if (watch.has(n.name)) {
      const wm = getWorld(i);
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      wm.decompose(p, q, s);
      posMap[n.name] = { p, q, node: n };

      const axX = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const axY = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const axZ = new THREE.Vector3(0, 0, 1).applyQuaternion(q);

      console.log(
        `  ${n.name.padEnd(36)} pos=(${p.x.toFixed(4)}, ${p.y.toFixed(4)}, ${p.z.toFixed(4)})` +
          ` | X=(${axX.x.toFixed(2)},${axX.y.toFixed(2)},${axX.z.toFixed(2)})` +
          ` Y=(${axY.x.toFixed(2)},${axY.y.toFixed(2)},${axY.z.toFixed(2)})` +
          ` Z=(${axZ.x.toFixed(2)},${axZ.y.toFixed(2)},${axZ.z.toFixed(2)})`,
      );
    }
  });

  // Print derived palm & orientation vectors
  const wrist = posMap['wrist'].p;
  const idx = posMap['index-finger-phalanx-proximal'].p;
  const mid = posMap['middle-finger-phalanx-proximal'].p;
  const pnk = posMap['pinky-finger-phalanx-proximal'].p;
  const midTip = posMap['middle-finger-tip'].p;
  const thumbTip = posMap['thumb-tip'].p;
  const palmCenter = new THREE.Vector3().add(wrist).add(mid).multiplyScalar(0.5);
  const handForward = new THREE.Vector3().subVectors(mid, wrist).normalize();
  const across = new THREE.Vector3().subVectors(idx, pnk).normalize();
  const handNormal = new THREE.Vector3().crossVectors(handForward, across).normalize();

  console.log(`\n  Derived metrics:`);
  console.log(`    wrist -> midTip len : ${wrist.distanceTo(midTip).toFixed(4)} m`);
  console.log(`    idx -> pnk width    : ${idx.distanceTo(pnk).toFixed(4)} m`);
  console.log(`    palmCenter          : (${palmCenter.x.toFixed(4)}, ${palmCenter.y.toFixed(4)}, ${palmCenter.z.toFixed(4)})`);
  console.log(`    handForward (w->mid): (${handForward.x.toFixed(3)}, ${handForward.y.toFixed(3)}, ${handForward.z.toFixed(3)})`);
  console.log(`    across (pnk->idx)   : (${across.x.toFixed(3)}, ${across.y.toFixed(3)}, ${across.z.toFixed(3)})`);
  console.log(`    fwd x across        : (${handNormal.x.toFixed(3)}, ${handNormal.y.toFixed(3)}, ${handNormal.z.toFixed(3)})`);
  console.log(`    thumbTip pos        : (${thumbTip.x.toFixed(4)}, ${thumbTip.y.toFixed(4)}, ${thumbTip.z.toFixed(4)})`);

  // Check vertex bounding box from POSITION accessor
  const mesh = gltf.meshes?.[0];
  const prim = mesh?.primitives?.[0];
  const posAcc = gltf.accessors?.[prim?.attributes?.POSITION];
  if (posAcc?.min && posAcc?.max) {
    console.log(`    mesh bbox min       : (${posAcc.min.map((v) => v.toFixed(4)).join(', ')})`);
    console.log(`    mesh bbox max       : (${posAcc.max.map((v) => v.toFixed(4)).join(', ')})`);
  }
}

inspect('LEFT HAND', 'public/models/hands/left.glb');
inspect('RIGHT HAND', 'public/models/hands/right.glb');
