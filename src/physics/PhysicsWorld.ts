import RAPIER from '@dimforge/rapier3d-compat';
import {
  BACKBOARD_CENTER,
  BACKBOARD_HEIGHT,
  BACKBOARD_THICKNESS,
  BACKBOARD_WIDTH,
  BALL_FRICTION,
  BALL_MASS,
  BALL_RADIUS,
  BALL_RESTITUTION,
  BOTTOM_TRIGGER,
  GRAVITY,
  PHYSICS_DT,
  POLE_HALF_HEIGHT,
  POLE_POS,
  POLE_RADIUS,
  RIM_CENTER,
  RIM_RADIUS,
  RIM_SEGMENTS,
  RIM_TUBE_RADIUS,
  TOP_TRIGGER,
} from '../core/constants';
import type { Quat, ShotOutcome, Vec3 } from '../core/types';
import { HoopScoreDetector } from './HoopScoreDetector';

export type ColliderTag =
  | 'FLOOR'
  | 'BACKBOARD'
  | 'RIM'
  | 'POLE'
  | 'TOP_TRIGGER'
  | 'BOTTOM_TRIGGER'
  | 'BALL';

export interface RimSegmentTransform {
  position: Vec3;
  rotation: Quat;
  halfLength: number;
  radius: number;
}

/**
 * Computes the quaternion that rotates unit +Y (0, 1, 0) onto a unit tangent
 * lying in the XZ plane (tx, 0, tz).
 */
export function quatFromUpToXZ(tx: number, tz: number): Quat {
  const len = Math.hypot(tx, tz) || 1;
  const nx = tx / len;
  const nz = tz / len;
  // Cross product (0,1,0) x (nx,0,nz) = (nz, 0, -nx), dot = 0
  // Half-angle = 45° => sin(45°) = cos(45°) = sqrt(0.5)
  const s = Math.SQRT1_2;
  return {
    x: nz * s,
    y: 0,
    z: -nx * s,
    w: s,
  };
}

export function computeRimSegments(): RimSegmentTransform[] {
  const segments: RimSegmentTransform[] = [];
  const ringRadius = RIM_RADIUS + RIM_TUBE_RADIUS;
  const halfLength = ringRadius * Math.sin(Math.PI / RIM_SEGMENTS);

  for (let i = 0; i < RIM_SEGMENTS; i++) {
    const theta = (2 * Math.PI * i) / RIM_SEGMENTS;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const pos: Vec3 = {
      x: RIM_CENTER.x + ringRadius * cosT,
      y: RIM_CENTER.y,
      z: RIM_CENTER.z + ringRadius * sinT,
    };

    // Tangent vector in XZ plane: (-sin θ, 0, cos θ)
    const rot = quatFromUpToXZ(-sinT, cosT);

    segments.push({
      position: pos,
      rotation: rot,
      halfLength,
      radius: RIM_TUBE_RADIUS,
    });
  }
  return segments;
}

export interface PhysicsEvents {
  scored: ShotOutcome | null;
  rimHit: boolean;
  backboardHit: boolean;
  floorHit: boolean;
  poleHit: boolean;
  rimImpactSpeed: number;
  backboardImpactSpeed: number;
  floorImpactSpeed: number;
  poleImpactSpeed: number;
  netImpulse: Vec3 | null;
}

export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly colliderTags = new Map<number, ColliderTag>();
  private readonly ballBody: RAPIER.RigidBody;
  private readonly ballCollider: RAPIER.Collider;
  public readonly scoreDetector = new HoopScoreDetector();

  private simTimeS = 0;
  private accumulator = 0;
  private ballInFlight = false;
  private pendingNetImpulse: Vec3 | null = null;
  private lastScoredOutcome: ShotOutcome | null = null;
  private stepRimHit = false;
  private stepBackboardHit = false;
  private stepFloorHit = false;
  private stepPoleHit = false;
  private stepRimImpactSpeed = 0;
  private stepBackboardImpactSpeed = 0;
  private stepFloorImpactSpeed = 0;
  private stepPoleImpactSpeed = 0;

  private constructor(rapierWorld: RAPIER.World) {
    this.world = rapierWorld;
    this.eventQueue = new RAPIER.EventQueue(true);

    this.buildStaticCourt();
    this.buildHoopAssembly();

    const ballDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(0, 1.35, -0.52)
      .setCcdEnabled(true)
      .setLinearDamping(0.0)
      .setAngularDamping(0.08);
    this.ballBody = this.world.createRigidBody(ballDesc);

    const ballColDesc = RAPIER.ColliderDesc.ball(BALL_RADIUS)
      .setMass(BALL_MASS)
      .setRestitution(BALL_RESTITUTION)
      .setFriction(BALL_FRICTION)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    this.ballCollider = this.world.createCollider(ballColDesc, this.ballBody);
    this.colliderTags.set(this.ballCollider.handle, 'BALL');
  }

  public static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    world.timestep = PHYSICS_DT;
    return new PhysicsWorld(world);
  }

  private buildStaticCourt(): void {
    const floorBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const floorCol = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(20, 0.1, 20)
        .setTranslation(0, -0.1, 0)
        .setRestitution(0.78)
        .setFriction(0.7)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      floorBody,
    );
    this.colliderTags.set(floorCol.handle, 'FLOOR');
  }

  private buildHoopAssembly(): void {
    const hoopBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    // Backboard
    const bbCol = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        BACKBOARD_WIDTH / 2,
        BACKBOARD_HEIGHT / 2,
        BACKBOARD_THICKNESS / 2,
      )
        .setTranslation(BACKBOARD_CENTER.x, BACKBOARD_CENTER.y, BACKBOARD_CENTER.z)
        .setRestitution(0.58)
        .setFriction(0.35)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      hoopBody,
    );
    this.colliderTags.set(bbCol.handle, 'BACKBOARD');

    // Pole
    const poleCol = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(POLE_HALF_HEIGHT, POLE_RADIUS)
        .setTranslation(POLE_POS.x, POLE_POS.y, POLE_POS.z)
        .setRestitution(0.45)
        .setFriction(0.5)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      hoopBody,
    );
    this.colliderTags.set(poleCol.handle, 'POLE');

    // Support arm behind backboard
    const armCol = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.08, 0.08, 0.34)
        .setTranslation(0, 3.35, -5.3)
        .setRestitution(0.45)
        .setFriction(0.5)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      hoopBody,
    );
    this.colliderTags.set(armCol.handle, 'POLE');

    // 16-segment hollow rim ring
    const segments = computeRimSegments();
    for (const seg of segments) {
      const colDesc = RAPIER.ColliderDesc.capsule(seg.halfLength, seg.radius)
        .setTranslation(seg.position.x, seg.position.y, seg.position.z)
        .setRotation(seg.rotation)
        .setRestitution(0.62)
        .setFriction(0.25)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      const col = this.world.createCollider(colDesc, hoopBody);
      this.colliderTags.set(col.handle, 'RIM');
    }

    // Two-stage score sensor cylinders
    const topSensor = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(TOP_TRIGGER.halfHeight, TOP_TRIGGER.radius)
        .setTranslation(TOP_TRIGGER.center.x, TOP_TRIGGER.center.y, TOP_TRIGGER.center.z)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      hoopBody,
    );
    this.colliderTags.set(topSensor.handle, 'TOP_TRIGGER');

    const bottomSensor = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(BOTTOM_TRIGGER.halfHeight, BOTTOM_TRIGGER.radius)
        .setTranslation(
          BOTTOM_TRIGGER.center.x,
          BOTTOM_TRIGGER.center.y,
          BOTTOM_TRIGGER.center.z,
        )
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      hoopBody,
    );
    this.colliderTags.set(bottomSensor.handle, 'BOTTOM_TRIGGER');
  }

  public setBallKinematicPose(pos: Vec3, quat: Quat): void {
    if (this.ballInFlight) {
      this.ballBody.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      this.ballInFlight = false;
    }
    this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.ballBody.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.ballBody.setNextKinematicTranslation(pos);
    this.ballBody.setNextKinematicRotation(quat);
    this.ballBody.setTranslation(pos, true);
    this.ballBody.setRotation(quat, true);
  }

  public launchBall(pos: Vec3, velocity: Vec3, angularVelocity: Vec3): void {
    this.scoreDetector.reset();
    this.pendingNetImpulse = null;
    this.lastScoredOutcome = null;
    this.accumulator = 0;

    this.ballBody.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.ballBody.setTranslation(pos, true);
    this.ballBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.ballBody.setLinvel(velocity, true);
    this.ballBody.setAngvel(angularVelocity, true);
    this.ballBody.wakeUp();
    this.ballInFlight = true;
  }

  public step(dt: number): PhysicsEvents {
    this.pendingNetImpulse = null;
    this.lastScoredOutcome = null;
    this.stepRimHit = false;
    this.stepBackboardHit = false;
    this.stepFloorHit = false;
    this.stepPoleHit = false;
    this.stepRimImpactSpeed = 0;
    this.stepBackboardImpactSpeed = 0;
    this.stepFloorImpactSpeed = 0;
    this.stepPoleImpactSpeed = 0;

    const clampedDt = Math.min(dt, 0.05);
    this.accumulator += clampedDt;

    while (this.accumulator >= PHYSICS_DT) {
      this.stepFixed();
      this.accumulator -= PHYSICS_DT;
    }

    return {
      scored: this.lastScoredOutcome,
      rimHit: this.stepRimHit,
      backboardHit: this.stepBackboardHit,
      floorHit: this.stepFloorHit,
      poleHit: this.stepPoleHit,
      rimImpactSpeed: this.stepRimImpactSpeed,
      backboardImpactSpeed: this.stepBackboardImpactSpeed,
      floorImpactSpeed: this.stepFloorImpactSpeed,
      poleImpactSpeed: this.stepPoleImpactSpeed,
      netImpulse: this.pendingNetImpulse,
    };
  }

  public stepFixed(): void {
    const preVel = this.ballBody.linvel();
    const preSpeed = Math.hypot(preVel.x, preVel.y, preVel.z);

    this.world.step(this.eventQueue);
    this.simTimeS += PHYSICS_DT;

    const vel = this.ballBody.linvel();
    const impactSpeed = Math.max(preSpeed, Math.hypot(vel.x, vel.y, vel.z));

    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const t1 = this.colliderTags.get(h1);
      const t2 = this.colliderTags.get(h2);
      if (!t1 || !t2) return;
      if (t1 !== 'BALL' && t2 !== 'BALL') return;

      const other = t1 === 'BALL' ? t2 : t1;
      if (!this.ballInFlight) return;

      switch (other) {
        case 'TOP_TRIGGER':
          this.scoreDetector.onTopTriggerEnter(vel.y, this.simTimeS);
          break;
        case 'BOTTOM_TRIGGER': {
          const outcome = this.scoreDetector.onBottomTriggerEnter(vel.y, this.simTimeS);
          if (outcome) {
            this.lastScoredOutcome = outcome;
            this.pendingNetImpulse = {
              x: vel.x * 0.45,
              y: Math.min(vel.y, -2.5),
              z: vel.z * 0.45,
            };
          }
          break;
        }
        case 'RIM':
          this.scoreDetector.onRimContact();
          this.stepRimHit = true;
          this.stepRimImpactSpeed = Math.max(this.stepRimImpactSpeed, impactSpeed);
          break;
        case 'BACKBOARD':
          this.scoreDetector.onBackboardContact();
          this.stepBackboardHit = true;
          this.stepBackboardImpactSpeed = Math.max(this.stepBackboardImpactSpeed, impactSpeed);
          break;
        case 'FLOOR':
          this.scoreDetector.onFloorContact();
          this.stepFloorHit = true;
          this.stepFloorImpactSpeed = Math.max(this.stepFloorImpactSpeed, impactSpeed);
          break;
        case 'POLE':
          this.stepPoleHit = true;
          this.stepPoleImpactSpeed = Math.max(this.stepPoleImpactSpeed, impactSpeed);
          break;
        default:
          break;
      }
    });
  }

  public getBallTransform(): { position: Vec3; rotation: Quat } {
    const t = this.ballBody.translation();
    const r = this.ballBody.rotation();
    return {
      position: { x: t.x, y: t.y, z: t.z },
      rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
    };
  }

  public getBallVelocity(): Vec3 {
    const v = this.ballBody.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  public get isBallInFlight(): boolean {
    return this.ballInFlight;
  }

  public dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
