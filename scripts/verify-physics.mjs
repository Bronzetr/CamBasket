import RAPIER from '@dimforge/rapier3d-compat';

// Mirror core constants from src/core/constants.ts & src/physics/BallisticShotMapper.ts
const GRAVITY = 9.81;
const PHYSICS_DT = 1 / 120;
const RIM_CENTER = { x: 0, y: 3.05, z: -4.6 };
const RIM_RADIUS = 0.2286;
const RIM_TUBE_RADIUS = 0.011;
const RIM_SEGMENTS = 16;
const BACKBOARD_CENTER = { x: 0, y: 3.35, z: -4.98 };
const BACKBOARD_WIDTH = 1.83;
const BACKBOARD_HEIGHT = 1.07;
const BACKBOARD_THICKNESS = 0.04;
const BALL_RADIUS = 0.121;
const BALL_MASS = 0.62;
const TOP_TRIGGER = { center: { x: 0, y: 3.07, z: -4.6 }, radius: 0.175, halfHeight: 0.035 };
const BOTTOM_TRIGGER = { center: { x: 0, y: 2.76, z: -4.6 }, radius: 0.185, halfHeight: 0.05 };
const SWEET_SPOT_POWER = 0.68;
const MIN_CHARGE_POWER = 0.18;
const MAX_CHARGE_POWER = 1.0;

const SHOOTING_SPOTS = [
  { id: 'ft', label: 'FT (4.6m)', x: 0, z: 0.0 },
  { id: 'l_corner', label: 'L-Corner 3PT', x: -6.3, z: -4.1 },
  { id: 'l_wing', label: 'L-Wing 3PT', x: -5.25, z: -0.25 },
  { id: 'top_key', label: 'Top 3PT', x: 0, z: 2.35 },
  { id: 'r_wing', label: 'R-Wing 3PT', x: 5.25, z: -0.25 },
  { id: 'r_corner', label: 'R-Corner 3PT', x: 6.3, z: -4.1 },
  { id: 'close_2m', label: 'Close Jumper (2.0m)', x: 0, z: -2.6 },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function quatFromUpToXZ(tx, tz) {
  const len = Math.hypot(tx, tz) || 1;
  const nx = tx / len;
  const nz = tz / len;
  const s = Math.SQRT1_2;
  return { x: nz * s, y: 0, z: -nx * s, w: s };
}

function computeLaunch(chargePower01, aimHorizontalOffset = 0, elevationBias = 0, playerPos = { x: 0, z: 0 }) {
  const aim = clamp(aimHorizontalOffset, -1, 1);
  const power = clamp(chargePower01, MIN_CHARGE_POWER, MAX_CHARGE_POWER);
  const elevBias = clamp(elevationBias, -1, 1);

  const toRimX = RIM_CENTER.x - playerPos.x;
  const toRimZ = RIM_CENTER.z - playerPos.z;
  const distPlayer = Math.max(Math.hypot(toRimX, toRimZ), 0.5);
  const fwdX = toRimX / distPlayer;
  const fwdZ = toRimZ / distPlayer;
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const pos = {
    x: playerPos.x + fwdX * 0.52 + rightX * aim * 0.16,
    y: 2.08,
    z: playerPos.z + fwdZ * 0.52 + rightZ * aim * 0.16,
  };

  const assist = Math.abs(aim) < 0.085 ? 0.35 : 1.0;
  const assistedAim = aim * assist;
  const targetX = RIM_CENTER.x + rightX * assistedAim * 0.52;
  const targetZ = RIM_CENTER.z + rightZ * assistedAim * 0.52;

  const dx = targetX - pos.x;
  const dz = targetZ - pos.z;
  const dy = RIM_CENTER.y - pos.y;
  const D = Math.max(Math.hypot(dx, dz), 0.4);

  const entryDeg = clamp(48 + elevBias * 3.0, 44, 54);
  const tanEntry = Math.tan((entryDeg * Math.PI) / 180);
  const rawAngleDeg = (Math.atan(tanEntry + (2 * Math.max(dy, 0)) / D) * 180) / Math.PI;
  const angleDeg = clamp(rawAngleDeg, 47, 73);
  const theta = (angleDeg * Math.PI) / 180;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const tanT = Math.tan(theta);
  const vIdeal = Math.sqrt((GRAVITY * D * D) / Math.max(2 * cosT * cosT * (D * tanT - dy), 0.01));

  const sweetHalf = clamp(0.055 - Math.max(0, D - 4.2) * 0.004, 0.04, 0.055);
  const delta = power - SWEET_SPOT_POWER;
  let mult;
  if (Math.abs(delta) <= sweetHalf) {
    mult = 1 + delta * 0.3 * 0.55;
  } else if (delta < 0) {
    const t = clamp((SWEET_SPOT_POWER - sweetHalf - power) / (SWEET_SPOT_POWER - sweetHalf - MIN_CHARGE_POWER), 0, 1);
    const edge = 1 - sweetHalf * 0.3 * 0.55;
    mult = edge + (0.74 - edge) * t;
  } else {
    const t = clamp((power - (SWEET_SPOT_POWER + sweetHalf)) / (MAX_CHARGE_POWER - (SWEET_SPOT_POWER + sweetHalf)), 0, 1);
    const edge = 1 + sweetHalf * 0.3 * 0.55;
    mult = edge + (1.22 - edge) * t;
  }

  const speed = vIdeal * mult;
  const vH = speed * cosT;
  return {
    pos,
    vel: { x: vH * (dx / D), y: speed * sinT, z: vH * (dz / D) },
    angVel: { x: -13.5 * rightX, y: 0, z: -13.5 * rightZ },
  };
}

function runScenario(label, pos, vel, angVel, steps = 420) {
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = PHYSICS_DT;
  const eq = new RAPIER.EventQueue(true);
  const tags = new Map();

  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const floorCol = world.createCollider(
    RAPIER.ColliderDesc.cuboid(20, 0.1, 20)
      .setTranslation(0, -0.1, 0)
      .setRestitution(0.78)
      .setFriction(0.7)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    floorBody,
  );
  tags.set(floorCol.handle, 'FLOOR');

  const hoopBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const bb = world.createCollider(
    RAPIER.ColliderDesc.cuboid(BACKBOARD_WIDTH / 2, BACKBOARD_HEIGHT / 2, BACKBOARD_THICKNESS / 2)
      .setTranslation(BACKBOARD_CENTER.x, BACKBOARD_CENTER.y, BACKBOARD_CENTER.z)
      .setRestitution(0.58)
      .setFriction(0.35)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    hoopBody,
  );
  tags.set(bb.handle, 'BACKBOARD');

  const ringR = RIM_RADIUS + RIM_TUBE_RADIUS;
  const halfLen = ringR * Math.sin(Math.PI / RIM_SEGMENTS);
  for (let i = 0; i < RIM_SEGMENTS; i++) {
    const theta = (2 * Math.PI * i) / RIM_SEGMENTS;
    const c = world.createCollider(
      RAPIER.ColliderDesc.capsule(halfLen, RIM_TUBE_RADIUS)
        .setTranslation(RIM_CENTER.x + ringR * Math.cos(theta), RIM_CENTER.y, RIM_CENTER.z + ringR * Math.sin(theta))
        .setRotation(quatFromUpToXZ(-Math.sin(theta), Math.cos(theta)))
        .setRestitution(0.62)
        .setFriction(0.25)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      hoopBody,
    );
    tags.set(c.handle, 'RIM');
  }

  const topS = world.createCollider(
    RAPIER.ColliderDesc.cylinder(TOP_TRIGGER.halfHeight, TOP_TRIGGER.radius)
      .setTranslation(TOP_TRIGGER.center.x, TOP_TRIGGER.center.y, TOP_TRIGGER.center.z)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    hoopBody,
  );
  tags.set(topS.handle, 'TOP_TRIGGER');

  const botS = world.createCollider(
    RAPIER.ColliderDesc.cylinder(BOTTOM_TRIGGER.halfHeight, BOTTOM_TRIGGER.radius)
      .setTranslation(BOTTOM_TRIGGER.center.x, BOTTOM_TRIGGER.center.y, BOTTOM_TRIGGER.center.z)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    hoopBody,
  );
  tags.set(botS.handle, 'BOTTOM_TRIGGER');

  const ballBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setLinvel(vel.x, vel.y, vel.z)
      .setAngvel(angVel, true)
      .setCcdEnabled(true)
      .setLinearDamping(0.0)
      .setAngularDamping(0.08),
  );
  const ballCol = world.createCollider(
    RAPIER.ColliderDesc.ball(BALL_RADIUS)
      .setMass(BALL_MASS)
      .setRestitution(0.76)
      .setFriction(0.55)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    ballBody,
  );
  tags.set(ballCol.handle, 'BALL');

  let topAt = null;
  let scored = null;
  let hitRim = false;
  let hitBB = false;
  let t = 0;

  for (let s = 0; s < steps; s++) {
    world.step(eq);
    t += PHYSICS_DT;
    const v = ballBody.linvel();
    eq.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const t1 = tags.get(h1);
      const t2 = tags.get(h2);
      if (t1 !== 'BALL' && t2 !== 'BALL') return;
      const other = t1 === 'BALL' ? t2 : t1;
      if (other === 'RIM') hitRim = true;
      if (other === 'BACKBOARD') hitBB = true;
      if (other === 'TOP_TRIGGER' && v.y < -0.25 && !scored) topAt = t;
      if (other === 'BOTTOM_TRIGGER' && !scored && topAt !== null && t - topAt <= 1.2 && v.y < -0.15) {
        scored = !hitRim && !hitBB ? 'SWISH' : hitBB && !hitRim ? 'BANK_SHOT' : 'SCORED';
      }
    });
    if (scored) break;
  }

  eq.free();
  world.free();
  console.log(`[${label}] outcome=${scored ?? 'NO_SCORE'} hitRim=${hitRim} hitBB=${hitBB} t=${t.toFixed(2)}s`);
  return { scored, hitRim, hitBB };
}

await RAPIER.init();

let allSpotsOk = true;
for (const spot of SHOOTING_SPOTS) {
  const shot = computeLaunch(0.68, 0, 0, { x: spot.x, z: spot.z });
  const res = runScenario(spot.label, shot.pos, shot.vel, shot.angVel);
  if (res.scored !== 'SWISH' && res.scored !== 'SCORED' && res.scored !== 'BANK_SHOT') {
    allSpotsOk = false;
  }
}

const shortShot = computeLaunch(0.2, 0, 0, { x: 0, z: 0 });
const rShort = runScenario('Short Shot (0.20)', shortShot.pos, shortShot.vel, shortShot.angVel);

const wideShot = computeLaunch(0.68, 0.95, 0, { x: 0, z: 0 });
const rWide = runScenario('Wide Miss (aim=0.95)', wideShot.pos, wideShot.vel, wideShot.angVel);

const rUp = runScenario(
  'Upward Through Bottom (False-Positive Guard)',
  { x: 0, y: 2.25, z: -4.6 },
  { x: 1.4, y: 4.1, z: 0.4 },
  { x: 0, y: 0, z: 0 },
  120,
);

const ok = allSpotsOk && rShort.scored === null && rWide.scored === null && rUp.scored === null;
console.log(`\nVERIFICATION RESULT: ${ok ? 'PASS' : 'FAIL'}`);
if (!ok) {
  process.exit(1);
}
