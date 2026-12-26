import {
  GRAVITY,
  MAX_CHARGE_POWER,
  MIN_CHARGE_POWER,
  RELEASE_BASE_Y,
  RIM_CENTER,
  SWEET_SPOT_POWER,
} from '../core/constants';
import type { LaunchSolution, ShotReleaseData } from '../core/types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure analytical ballistic solver converting normalized shot input into
 * realistic 3D launch position, velocity, and shooter-relative backspin
 * from ANY court position and angle. Zero DOM or WebGL dependencies.
 */
export class BallisticShotMapper {
  public computeLaunch(
    release: ShotReleaseData,
    playerPos: { x: number; z: number } = { x: 0, z: 0 },
  ): LaunchSolution {
    const aim = clamp(release.aimHorizontalOffset, -1, 1);
    const power = clamp(release.chargePower01, MIN_CHARGE_POWER, MAX_CHARGE_POWER);
    const elevBias = clamp(release.elevationBias, -1, 1);

    // Shooter-to-rim basis in XZ plane
    const toRimX = RIM_CENTER.x - playerPos.x;
    const toRimZ = RIM_CENTER.z - playerPos.z;
    const distPlayer = Math.max(Math.hypot(toRimX, toRimZ), 0.5);
    const fwdX = toRimX / distPlayer;
    const fwdZ = toRimZ / distPlayer;
    // Right-handed Y-up: fwd x up => (-fwdZ, 0, fwdX) (at (0,0)->(0,-4.6), right=(+1,0,0))
    const rightX = -fwdZ;
    const rightZ = fwdX;

    // Release origin slightly forward of shooter chest + slight natural lateral offset
    const pos = {
      x: playerPos.x + fwdX * 0.52 + rightX * aim * 0.16,
      y: RELEASE_BASE_Y,
      z: playerPos.z + fwdZ * 0.52 + rightZ * aim * 0.16,
    };

    // Map aim offset perpendicular to shot line with gentle aim-assist near center
    const assistFactor = Math.abs(aim) < 0.085 ? 0.35 : 1.0;
    const assistedAim = aim * assistFactor;
    const targetX = RIM_CENTER.x + rightX * assistedAim * 0.52;
    const targetY = RIM_CENTER.y;
    const targetZ = RIM_CENTER.z + rightZ * assistedAim * 0.52;

    const dx = targetX - pos.x;
    const dz = targetZ - pos.z;
    const dy = targetY - pos.y;
    const horizontalDist = Math.max(Math.hypot(dx, dz), 0.4);

    // Constant ~48° entry angle into the hoop at any court distance:
    // tan(theta_launch) = tan(theta_entry) + 2 * dy / D
    const entryDeg = clamp(48 + elevBias * 3.0, 44, 54);
    const tanEntry = Math.tan((entryDeg * Math.PI) / 180);
    const rawAngleDeg = (Math.atan(tanEntry + (2 * Math.max(dy, 0)) / horizontalDist) * 180) / Math.PI;
    const launchAngleDeg = clamp(rawAngleDeg, 47, 73);
    const theta = (launchAngleDeg * Math.PI) / 180;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    const tanTheta = Math.tan(theta);

    const denom = 2 * cosTheta * cosTheta * (horizontalDist * tanTheta - dy);
    const vIdeal = Math.sqrt((GRAVITY * horizontalDist * horizontalDist) / Math.max(denom, 0.01));

    // Slightly tighter sweet spot from deep 3PT range
    const sweetHalf = clamp(0.055 - Math.max(0, horizontalDist - 4.2) * 0.004, 0.04, 0.055);
    const delta = power - SWEET_SPOT_POWER;
    let speedMultiplier: number;
    if (Math.abs(delta) <= sweetHalf) {
      const effectiveDelta = delta * 0.3;
      speedMultiplier = 1 + effectiveDelta * 0.55;
    } else if (delta < 0) {
      const edgeT = (SWEET_SPOT_POWER - sweetHalf - power) / (SWEET_SPOT_POWER - sweetHalf - MIN_CHARGE_POWER);
      const baseAtEdge = 1 - sweetHalf * 0.3 * 0.55;
      speedMultiplier = baseAtEdge + (0.74 - baseAtEdge) * clamp(edgeT, 0, 1);
    } else {
      const edgeT =
        (power - (SWEET_SPOT_POWER + sweetHalf)) / (MAX_CHARGE_POWER - (SWEET_SPOT_POWER + sweetHalf));
      const baseAtEdge = 1 + sweetHalf * 0.3 * 0.55;
      speedMultiplier = baseAtEdge + (1.22 - baseAtEdge) * clamp(edgeT, 0, 1);
    }

    const speed = vIdeal * speedMultiplier;
    const vHoriz = speed * cosTheta;
    const dirX = dx / horizontalDist;
    const dirZ = dz / horizontalDist;

    const velocity = {
      x: vHoriz * dirX,
      y: speed * sinTheta,
      z: vHoriz * dirZ,
    };

    // Authentic shooter-relative backspin aligned with player's right axis
    const angularVelocity = {
      x: -13.5 * rightX,
      y: 0,
      z: -13.5 * rightZ,
    };

    return {
      position: pos,
      velocity,
      angularVelocity,
      launchAngleDeg,
      speed,
    };
  }
}
