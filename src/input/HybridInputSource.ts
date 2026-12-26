import type { GameState, ShotInputState, ShotReleaseData } from '../core/types';
import type { IShotInputSource } from './IShotInputSource';
import { MediaPipeShotInput } from './MediaPipeShotInput';
import { MouseFallbackInput } from './MouseFallbackInput';

export type ActiveInputMode = 'mouse' | 'webcam';

/**
 * Seamlessly bridges Mouse/Space fallback and MediaPipe Webcam tracking behind
 * a single IShotInputSource. Starts on Mouse/Space with zero forced camera prompt
 * and automatically falls back to Mouse/Space on permission/device errors.
 */
export class HybridInputSource implements IShotInputSource {
  public readonly mouse: MouseFallbackInput;
  public readonly webcam: MediaPipeShotInput;

  private mode: ActiveInputMode = 'mouse';
  private onAutoFallback: ((reason: string) => void) | null = null;

  constructor(domElement: HTMLElement) {
    this.mouse = new MouseFallbackInput(domElement);
    this.webcam = new MediaPipeShotInput();

    this.webcam.setOnStreamLost((reason) => {
      this.mode = 'mouse';
      this.mouse.reset();
      this.onAutoFallback?.(reason);
    });
  }

  public get name(): string {
    return this.mode === 'webcam' ? this.webcam.name : this.mouse.name;
  }

  public getMode(): ActiveInputMode {
    return this.mode;
  }

  public setOnAutoFallback(cb: (reason: string) => void): void {
    this.onAutoFallback = cb;
  }

  public async setInputMode(
    nextMode: ActiveInputMode,
    deviceId?: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (nextMode === 'mouse') {
      this.webcam.disable();
      this.mouse.reset();
      this.mode = 'mouse';
      return { ok: true };
    }

    try {
      await this.webcam.enable(deviceId);
      this.mouse.reset();
      this.mode = 'webcam';
      return { ok: true };
    } catch (err) {
      this.webcam.disable();
      this.mode = 'mouse';
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public update(dt: number, gameState: GameState, distanceToRimM?: number): void {
    if (this.mode === 'webcam') {
      this.webcam.update(dt, gameState, distanceToRimM);
    } else {
      this.mouse.update(dt, gameState);
    }
  }

  public getState(): ShotInputState {
    return this.mode === 'webcam' ? this.webcam.getState() : this.mouse.getState();
  }

  public consumeRelease(): ShotReleaseData | null {
    return this.mode === 'webcam' ? this.webcam.consumeRelease() : this.mouse.consumeRelease();
  }

  public reset(): void {
    this.mouse.reset();
    this.webcam.reset();
  }

  public dispose(): void {
    this.mouse.dispose();
    this.webcam.dispose();
  }
}
