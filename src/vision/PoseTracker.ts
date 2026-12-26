import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { NormalizedLandmark } from './VisionCoordinateMapper';

/**
 * Offline-bundled MediaPipe PoseLandmarker wrapper using local WASM + .task model
 * under ./mediapipe/. Automatically falls back from GPU delegate to CPU if needed.
 */
export class PoseTracker {
  private landmarker: PoseLandmarker | null = null;
  private lastVideoTime = -1;
  private latestLandmarks: NormalizedLandmark[] | null = null;
  private initPromise: Promise<void> | null = null;

  public async init(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks('./mediapipe/wasm');
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: './mediapipe/models/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      } catch {
        // Fallback smoothly to CPU delegate on older GPUs / headless browsers
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: './mediapipe/models/pose_landmarker_lite.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      }
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  public detect(video: HTMLVideoElement, nowMs: number): NormalizedLandmark[] | null {
    if (!this.landmarker || video.readyState < 2) {
      return this.latestLandmarks;
    }

    if (video.currentTime === this.lastVideoTime) {
      return this.latestLandmarks;
    }
    this.lastVideoTime = video.currentTime;

    try {
      const result = this.landmarker.detectForVideo(video, nowMs);
      if (result.landmarks && result.landmarks.length > 0) {
        this.latestLandmarks = result.landmarks[0] as NormalizedLandmark[];
      } else {
        this.latestLandmarks = null;
      }
    } catch {
      // Keep running gracefully without breaking the render loop
      this.latestLandmarks = null;
    }

    return this.latestLandmarks;
  }

  public reset(): void {
    this.lastVideoTime = -1;
    this.latestLandmarks = null;
  }

  public dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.initPromise = null;
    this.latestLandmarks = null;
  }
}
