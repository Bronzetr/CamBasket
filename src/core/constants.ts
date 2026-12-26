export const GRAVITY = 9.81;
export const PHYSICS_DT = 1 / 120;

export const PLAYER_POS = { x: 0, y: 0, z: 0 } as const;
export const CAMERA_EYE_Y = 1.66;
export const CAMERA_LOOK_AT = { x: 0, y: 2.32, z: -4.6 } as const;
export const CAMERA_FOV = 58;

export const RIM_CENTER = { x: 0, y: 3.05, z: -4.6 } as const;
export const RIM_RADIUS = 0.2286; // Regulation inner radius (0.4572m diameter)
export const RIM_TUBE_RADIUS = 0.011;
export const RIM_SEGMENTS = 16;

export const BACKBOARD_CENTER = { x: 0, y: 3.35, z: -4.98 } as const;
export const BACKBOARD_WIDTH = 1.83;
export const BACKBOARD_HEIGHT = 1.07;
export const BACKBOARD_THICKNESS = 0.04;

export const POLE_POS = { x: 0, y: 1.75, z: -5.58 } as const;
export const POLE_RADIUS = 0.095;
export const POLE_HALF_HEIGHT = 1.75;

export const BALL_RADIUS = 0.121; // Size 7 regulation basketball
export const BALL_MASS = 0.62;
export const BALL_RESTITUTION = 0.76;
export const BALL_FRICTION = 0.55;

export const TOP_TRIGGER = {
  center: { x: 0, y: 3.07, z: -4.6 },
  radius: 0.175,
  halfHeight: 0.035,
} as const;

export const BOTTOM_TRIGGER = {
  center: { x: 0, y: 2.76, z: -4.6 },
  radius: 0.185,
  halfHeight: 0.05,
} as const;

export const RELEASE_BASE_Y = 2.08;
export const RELEASE_BASE_Z = -0.52;

export const SWEET_SPOT_POWER = 0.68;
export const SWEET_SPOT_HALF_WIDTH = 0.06;
export const MIN_CHARGE_POWER = 0.18;
export const MAX_CHARGE_POWER = 1.0;

export const RELEASE_COOLDOWN_S = 0.9;
export const RESET_DELAY_S = 1.8;
export const MAX_FLIGHT_S = 4.5;
export const SERIES_LENGTH = 5;
export const MIN_AIM_HOLD_S = 0.08;

export const COURT_BOUNDS = {
  minX: -6.8,
  maxX: 6.8,
  minZ: -5.2,
  maxZ: 3.4,
} as const;

export const MIN_RIM_STANDOFF = 1.45;
export const MIN_POLE_STANDOFF = 0.95;
export const THREE_POINT_RADIUS = 6.65;
export const THREE_POINT_CORNER_X = 6.18;
export const PLAYER_MOVE_SPEED = 4.4;

export interface ShootingSpot {
  id: string;
  key: string;
  label: string;
  x: number;
  z: number;
  isThree: boolean;
}

export const SHOOTING_SPOTS: readonly ShootingSpot[] = [
  { id: 'ft', key: '1', label: 'FT', x: 0, z: 0.0, isThree: false },
  { id: 'l_corner', key: '2', label: 'L-Corner', x: -6.3, z: -4.1, isThree: true },
  { id: 'l_wing', key: '3', label: 'L-Wing', x: -5.25, z: -0.25, isThree: true },
  { id: 'top_key', key: '4', label: 'Top 3PT', x: 0, z: 2.35, isThree: true },
  { id: 'r_wing', key: '5', label: 'R-Wing', x: 5.25, z: -0.25, isThree: true },
  { id: 'r_corner', key: '6', label: 'R-Corner', x: 6.3, z: -4.1, isThree: true },
] as const;
