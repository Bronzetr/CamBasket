import type { GameState, ShotInputState, ShotReleaseData } from '../core/types';

export interface IShotInputSource {
  readonly name: string;
  update(dt: number, gameState: GameState, distanceToRimM?: number): void;
  getState(): ShotInputState;
  consumeRelease(): ShotReleaseData | null;
  reset(): void;
  dispose(): void;
}
