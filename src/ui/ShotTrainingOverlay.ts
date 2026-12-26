import {
  computeZoneSignature,
  type PersonalShotProfile,
  type RawShotSample,
} from '../vision/PersonalShotProfile';
import type { Handedness } from '../vision/ShotGestureDetector';

export interface ShotTrainingCallbacks {
  getHandedness: () => Handedness;
  getTolerancePct: () => number;
  onSelectSpot: (spotId: string) => void;
  onComplete: (profile: PersonalShotProfile) => void;
  onCancel: () => void;
}

const TARGET_SHOTS = 8;
const FT_DIST_M = 4.6;
const THREE_PT_DIST_M = 6.95;

type TrainingStage = 'FT' | '3PT' | 'SUMMARY';

/**
 * Top-center non-obstructing dark-glass card guiding the user through
 * recording 8 approved Free Throw shots + 8 approved 3-Point shots.
 */
export class ShotTrainingOverlay {
  public readonly element: HTMLDivElement;

  private readonly callbacks: ShotTrainingCallbacks;
  private readonly titleEl: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly dotsRow: HTMLDivElement;
  private readonly dots: HTMLSpanElement[] = [];
  private readonly readoutEl: HTMLDivElement;
  private readonly summaryGrid: HTMLDivElement;
  private readonly actionsRow: HTMLDivElement;
  private readonly summaryActionsRow: HTMLDivElement;
  private readonly btnUndo: HTMLButtonElement;

  private active = false;
  private stage: TrainingStage = 'FT';
  private ftSamples: RawShotSample[] = [];
  private threePtSamples: RawShotSample[] = [];

  constructor(callbacks: ShotTrainingCallbacks) {
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'training-overlay hud-glass hud-interactive';
    this.element.style.display = 'none';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'training-title';

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'training-subtitle';

    this.dotsRow = document.createElement('div');
    this.dotsRow.className = 'training-dots';
    for (let i = 0; i < TARGET_SHOTS; i++) {
      const dot = document.createElement('span');
      dot.className = 'training-dot';
      dot.textContent = String(i + 1);
      this.dots.push(dot);
      this.dotsRow.appendChild(dot);
    }

    this.readoutEl = document.createElement('div');
    this.readoutEl.className = 'training-readout';

    this.summaryGrid = document.createElement('div');
    this.summaryGrid.className = 'training-summary-grid';
    this.summaryGrid.style.display = 'none';

    this.actionsRow = document.createElement('div');
    this.actionsRow.className = 'training-actions';

    this.btnUndo = document.createElement('button');
    this.btnUndo.className = 'secondary-btn training-btn';
    this.btnUndo.textContent = 'Geri Al';
    this.btnUndo.addEventListener('click', () => this.undoLast());

    const btnResetStage = document.createElement('button');
    btnResetStage.className = 'secondary-btn training-btn';
    btnResetStage.textContent = 'Sıfırla';
    btnResetStage.addEventListener('click', () => this.resetCurrentStage());

    const btnCancel = document.createElement('button');
    btnCancel.className = 'secondary-btn training-btn danger';
    btnCancel.textContent = 'İptal';
    btnCancel.addEventListener('click', () => {
      this.close();
      this.callbacks.onCancel();
    });

    this.actionsRow.appendChild(this.btnUndo);
    this.actionsRow.appendChild(btnResetStage);
    this.actionsRow.appendChild(btnCancel);

    this.summaryActionsRow = document.createElement('div');
    this.summaryActionsRow.className = 'training-actions';
    this.summaryActionsRow.style.display = 'none';

    const btnDone = document.createElement('button');
    btnDone.className = 'primary-btn training-btn';
    btnDone.textContent = 'Oyuna Başla';
    btnDone.addEventListener('click', () => this.close());
    this.summaryActionsRow.appendChild(btnDone);

    this.element.appendChild(this.titleEl);
    this.element.appendChild(this.subtitleEl);
    this.element.appendChild(this.dotsRow);
    this.element.appendChild(this.readoutEl);
    this.element.appendChild(this.summaryGrid);
    this.element.appendChild(this.actionsRow);
    this.element.appendChild(this.summaryActionsRow);
  }

  public get isActive(): boolean {
    return this.active;
  }

  public start(): void {
    this.active = true;
    this.stage = 'FT';
    this.ftSamples = [];
    this.threePtSamples = [];
    this.element.style.display = 'flex';
    this.callbacks.onSelectSpot('ft');
    this.render();
  }

  public close(): void {
    this.active = false;
    this.element.style.display = 'none';
  }

  public recordSample(sample: RawShotSample): void {
    if (!this.active || this.stage === 'SUMMARY') return;

    if (this.stage === 'FT') {
      this.ftSamples.push(sample);
      if (this.ftSamples.length >= TARGET_SHOTS) {
        this.stage = '3PT';
        this.callbacks.onSelectSpot('top_key');
      }
      this.render();
      return;
    }

    this.threePtSamples.push(sample);
    if (this.threePtSamples.length >= TARGET_SHOTS) {
      const ft = computeZoneSignature(this.ftSamples);
      const threePt = computeZoneSignature(this.threePtSamples);
      const profile: PersonalShotProfile = {
        version: 1,
        handedness: this.callbacks.getHandedness(),
        tolerancePct: this.callbacks.getTolerancePct(),
        migratedTolV2: true,
        ftDistanceM: FT_DIST_M,
        threePtDistanceM: THREE_PT_DIST_M,
        ft,
        threePt,
        createdAt: Date.now(),
      };
      this.stage = 'SUMMARY';
      this.render(profile);
      this.callbacks.onComplete(profile);
      return;
    }
    this.render();
  }

  private undoLast(): void {
    if (this.stage === 'FT' && this.ftSamples.length > 0) {
      this.ftSamples.pop();
    } else if (this.stage === '3PT') {
      if (this.threePtSamples.length > 0) {
        this.threePtSamples.pop();
      } else if (this.ftSamples.length > 0) {
        this.stage = 'FT';
        this.ftSamples.pop();
        this.callbacks.onSelectSpot('ft');
      }
    }
    this.render();
  }

  private resetCurrentStage(): void {
    if (this.stage === 'FT') {
      this.ftSamples = [];
    } else if (this.stage === '3PT') {
      this.threePtSamples = [];
    }
    this.render();
  }

  private render(summaryProfile?: PersonalShotProfile): void {
    if (this.stage === 'SUMMARY' && summaryProfile) {
      const tolPct = Math.round(summaryProfile.tolerancePct * 100);
      this.titleEl.textContent = 'KİŞİSEL ŞUT PROFİLİ HAZIR!';
      this.subtitleEl.textContent = `Tüm parametreler ortalamanın ±%${tolPct} toleransı ile değerlendirilecek.`;
      this.dotsRow.style.display = 'none';
      this.readoutEl.style.display = 'none';
      this.actionsRow.style.display = 'none';
      this.summaryGrid.style.display = 'grid';
      this.summaryActionsRow.style.display = 'flex';

      const fmt = (v: number, d = 2) => v.toFixed(d);
      this.summaryGrid.innerHTML =
        `<div class="training-summary-card">` +
        `<div class="training-summary-zone">FT (4.6m)</div>` +
        `<div>Hız <strong>${fmt(summaryProfile.ft.armSpeed)}</strong></div>` +
        `<div>Dirsek <strong>${fmt(summaryProfile.ft.elbowFlare)}</strong></div>` +
        `<div>Destek <strong>${fmt(summaryProfile.ft.guideRelY)}</strong></div>` +
        `<div>Uzama <strong>${Math.round(summaryProfile.ft.peakElbowDeg)}°</strong></div>` +
        `<div>Bilek <strong>${fmt(summaryProfile.ft.wristSnapVel, 1)}</strong></div>` +
        `</div>` +
        `<div class="training-summary-card">` +
        `<div class="training-summary-zone">3PT (7.0m)</div>` +
        `<div>Hız <strong>${fmt(summaryProfile.threePt.armSpeed)}</strong></div>` +
        `<div>Dirsek <strong>${fmt(summaryProfile.threePt.elbowFlare)}</strong></div>` +
        `<div>Destek <strong>${fmt(summaryProfile.threePt.guideRelY)}</strong></div>` +
        `<div>Uzama <strong>${Math.round(summaryProfile.threePt.peakElbowDeg)}°</strong></div>` +
        `<div>Bilek <strong>${fmt(summaryProfile.threePt.wristSnapVel, 1)}</strong></div>` +
        `</div>`;
      return;
    }

    this.dotsRow.style.display = 'flex';
    this.readoutEl.style.display = 'block';
    this.actionsRow.style.display = 'flex';
    this.summaryGrid.style.display = 'none';
    this.summaryActionsRow.style.display = 'none';

    const list = this.stage === 'FT' ? this.ftSamples : this.threePtSamples;
    const count = list.length;

    if (this.stage === 'FT') {
      this.titleEl.textContent = 'ŞUT EĞİTİMİ · ADIM 1/2: SERBEST ATIŞ (4.6m)';
      this.subtitleEl.textContent =
        'Kabul edilmesini istediğin nizami FT atışını 8 kez tekrarla.';
    } else {
      this.titleEl.textContent = 'ŞUT EĞİTİMİ · ADIM 2/2: 3 SAYI (7.0m)';
      this.subtitleEl.textContent =
        'Şimdi kabul edilmesini istediğin 3 sayı atışını 8 kez tekrarla.';
    }

    for (let i = 0; i < TARGET_SHOTS; i++) {
      this.dots[i].classList.toggle('filled', i < count);
    }

    this.btnUndo.disabled = this.ftSamples.length === 0 && this.threePtSamples.length === 0;

    const last = list[list.length - 1];
    if (last) {
      this.readoutEl.textContent =
        `Atış ${count}/${TARGET_SHOTS}  ·  Hız ${last.armSpeed.toFixed(2)}  ·  Dirsek ${last.elbowFlare.toFixed(2)}  ·  ` +
        `Destek ${last.guideRelY.toFixed(2)}  ·  Uzama ${Math.round(last.peakElbowDeg)}°  ·  Bilek ${last.wristSnapVel.toFixed(1)}`;
    } else if (this.stage === '3PT') {
      this.readoutEl.textContent = `FT kaydedildi (${this.ftSamples.length}/8) — şimdi 3PT atışlarına başla (0/8)`;
    } else {
      this.readoutEl.textContent = 'İlk atışını yapmanı bekliyorum… (0/8)';
    }
  }
}
