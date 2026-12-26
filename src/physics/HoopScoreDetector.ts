import type { ShotOutcome } from '../core/types';

/**
 * Two-stage hoop score detector preventing false positives from upward bounces.
 * A valid score requires TopTrigger entry while falling (vy < -0.25), followed
 * by BottomTrigger entry while falling (vy < -0.15) within 1.2 seconds.
 */
export class HoopScoreDetector {
  private topEnteredAt: number | null = null;
  private scored = false;
  private scoreOutcome: ShotOutcome | null = null;
  private hitRim = false;
  private hitBackboard = false;
  private hitFloor = false;
  private floorBounceCount = 0;

  public reset(): void {
    this.topEnteredAt = null;
    this.scored = false;
    this.scoreOutcome = null;
    this.hitRim = false;
    this.hitBackboard = false;
    this.hitFloor = false;
    this.floorBounceCount = 0;
  }

  public onTopTriggerEnter(ballVy: number, timeS: number): void {
    if (this.scored) return;
    if (ballVy < -0.25) {
      this.topEnteredAt = timeS;
    }
  }

  public onBottomTriggerEnter(ballVy: number, timeS: number): ShotOutcome | null {
    if (this.scored) return null;
    if (this.topEnteredAt === null) return null;
    if (timeS - this.topEnteredAt > 1.2) return null;
    if (ballVy >= -0.15) return null;

    this.scored = true;
    if (!this.hitRim && !this.hitBackboard) {
      this.scoreOutcome = 'SWISH';
    } else if (this.hitBackboard && !this.hitRim) {
      this.scoreOutcome = 'BANK_SHOT';
    } else {
      this.scoreOutcome = 'SCORED';
    }
    return this.scoreOutcome;
  }

  public onRimContact(): void {
    this.hitRim = true;
  }

  public onBackboardContact(): void {
    this.hitBackboard = true;
  }

  public onFloorContact(): void {
    this.hitFloor = true;
    this.floorBounceCount += 1;
  }

  public get hasScored(): boolean {
    return this.scored;
  }

  public get outcome(): ShotOutcome | null {
    return this.scoreOutcome;
  }

  public get touchedRim(): boolean {
    return this.hitRim;
  }

  public get touchedBackboard(): boolean {
    return this.hitBackboard;
  }

  public get touchedFloor(): boolean {
    return this.hitFloor;
  }

  public get floorBounces(): number {
    return this.floorBounceCount;
  }

  public getMissOutcome(): ShotOutcome {
    return !this.hitRim && !this.hitBackboard ? 'AIRBALL' : 'MISS';
  }
}
