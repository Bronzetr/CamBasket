export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const POSE_LANDMARKS = {
  NOSE: 0,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_INDEX: 19,
  R_INDEX: 20,
  L_HIP: 23,
  R_HIP: 24,
} as const;

/**
 * Centralized horizontal mirror (user sees themselves like in a mirror)
 * for drawing MediaPipe landmarks onto the PIP canvas (0..W, 0..H, Y-down).
 */
export function toMirroredCanvasPoint(
  lm: NormalizedLandmark,
  width: number,
  height: number,
): Point2D {
  return {
    x: (1 - lm.x) * width,
    y: lm.y * height,
  };
}

/**
 * Centralized horizontal mirror + Y-axis inversion (0..1, Y-up)
 * for physics & gesture detection matching Unity/Three.js up-positive conventions.
 */
export function toMirroredUpSpace(lm: NormalizedLandmark): NormalizedLandmark {
  return {
    x: 1 - lm.x,
    y: 1 - lm.y,
    z: lm.z,
    visibility: lm.visibility ?? 1,
  };
}
