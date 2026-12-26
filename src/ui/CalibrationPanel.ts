import type { PersonalShotProfile } from '../vision/PersonalShotProfile';
import {
  DEFAULT_CALIBRATION,
  type CalibrationData,
  type GestureSettings,
  type Handedness,
} from '../vision/ShotGestureDetector';
import type { CameraDeviceInfo } from '../vision/WebcamFeedService';

export interface CalibrationPanelCallbacks {
  getSettings: () => GestureSettings;
  onUpdateSettings: (partial: Partial<GestureSettings>) => void;
  onSampleWristRelY: () => number | null;
  listCameras: () => Promise<CameraDeviceInfo[]>;
  getActiveDeviceId: () => string | null;
  onSelectCamera: (deviceId: string) => Promise<void>;
  getPersonalProfile: () => PersonalShotProfile | null;
  onStartTraining: () => void;
  onClearPersonalProfile: () => void;
  onUpdateTolerancePct: (tol: number) => void;
}

const SAMPLE_DURATION_MS = 1200;

/**
 * Translucent dark-glass calibration modal for webcam shooting:
 *  - Right/Left shooting hand toggle
 *  - Camera device selector
 *  - Flick sensitivity slider (0.6x .. 1.6x)
 *  - Quick 2-step arm height calibration (rest pose + raised shooting pose)
 */
export class CalibrationPanel {
  public readonly element: HTMLDivElement;

  private readonly callbacks: CalibrationPanelCallbacks;
  private readonly btnRight: HTMLButtonElement;
  private readonly btnLeft: HTMLButtonElement;
  private readonly cameraSelect: HTMLSelectElement;
  private readonly sensSlider: HTMLInputElement;
  private readonly sensValue: HTMLSpanElement;
  private readonly btnCalRest: HTMLButtonElement;
  private readonly btnCalRaised: HTMLButtonElement;
  private readonly calProgressBar: HTMLDivElement;
  private readonly calStatusText: HTMLDivElement;
  private readonly profileStatusEl: HTMLDivElement;
  private readonly tolSlider: HTMLInputElement;
  private readonly tolValue: HTMLSpanElement;
  private readonly btnClearProfile: HTMLButtonElement;

  private isOpen = false;
  private samplingMode: 'rest' | 'raised' | null = null;
  private sampleValues: number[] = [];
  private sampleStartMs = 0;
  private draftCal: CalibrationData = { ...DEFAULT_CALIBRATION };
  private stepRestDone = false;
  private stepRaisedDone = false;

  constructor(callbacks: CalibrationPanelCallbacks) {
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hud-interactive';

    const card = document.createElement('div');
    card.className = 'modal-card cal-card hud-glass';

    const eyebrow = document.createElement('div');
    eyebrow.className = 'modal-eyebrow';
    eyebrow.textContent = 'WEBCAM KALİBRASYON';

    const title = document.createElement('div');
    title.className = 'cal-title';
    title.textContent = 'Şut Takip Ayarları';

    // Shooting Hand Toggle
    const handRow = this.createRow('Atış Eli');
    const handToggle = document.createElement('div');
    handToggle.className = 'cal-toggle-group';

    this.btnRight = document.createElement('button');
    this.btnRight.className = 'hud-btn active';
    this.btnRight.textContent = 'Sağ El';
    this.btnRight.addEventListener('click', () => {
      callbacks.onUpdateSettings({ handedness: 'right' });
      this.syncFromSettings();
    });

    this.btnLeft = document.createElement('button');
    this.btnLeft.className = 'hud-btn';
    this.btnLeft.textContent = 'Sol El';
    this.btnLeft.addEventListener('click', () => {
      callbacks.onUpdateSettings({ handedness: 'left' });
      this.syncFromSettings();
    });

    handToggle.appendChild(this.btnRight);
    handToggle.appendChild(this.btnLeft);
    handRow.appendChild(handToggle);

    // Camera selector
    const camRow = this.createRow('Kamera');
    this.cameraSelect = document.createElement('select');
    this.cameraSelect.className = 'cal-select';
    this.cameraSelect.addEventListener('change', () => {
      if (this.cameraSelect.value) {
        void callbacks.onSelectCamera(this.cameraSelect.value);
      }
    });
    camRow.appendChild(this.cameraSelect);

    // Sensitivity slider
    const sensRow = this.createRow('Hassasiyet');
    const sensWrap = document.createElement('div');
    sensWrap.className = 'cal-slider-wrap';

    this.sensSlider = document.createElement('input');
    this.sensSlider.type = 'range';
    this.sensSlider.min = '0.6';
    this.sensSlider.max = '1.6';
    this.sensSlider.step = '0.05';
    this.sensSlider.value = '1.0';
    this.sensSlider.className = 'cal-slider';

    this.sensValue = document.createElement('span');
    this.sensValue.className = 'cal-slider-val';
    this.sensValue.textContent = '1.00×';

    this.sensSlider.addEventListener('input', () => {
      const val = parseFloat(this.sensSlider.value);
      this.sensValue.textContent = `${val.toFixed(2)}×`;
      callbacks.onUpdateSettings({ sensitivity: val });
    });

    sensWrap.appendChild(this.sensSlider);
    sensWrap.appendChild(this.sensValue);
    sensRow.appendChild(sensWrap);

    // 2-Step quick arm height calibration
    const calBox = document.createElement('div');
    calBox.className = 'cal-steps-box';

    const calHeading = document.createElement('div');
    calHeading.className = 'cal-steps-title';
    calHeading.textContent = 'Hızlı 2 Adımlı Kol Kalibrasyonu';

    const calButtons = document.createElement('div');
    calButtons.className = 'cal-steps-buttons';

    this.btnCalRest = document.createElement('button');
    this.btnCalRest.className = 'secondary-btn cal-step-btn';
    this.btnCalRest.textContent = '1. Hazır Poz (1.2s)';
    this.btnCalRest.addEventListener('click', () => this.beginSampling('rest'));

    this.btnCalRaised = document.createElement('button');
    this.btnCalRaised.className = 'secondary-btn cal-step-btn';
    this.btnCalRaised.textContent = '2. Şut Pozu (1.2s)';
    this.btnCalRaised.addEventListener('click', () => this.beginSampling('raised'));

    calButtons.appendChild(this.btnCalRest);
    calButtons.appendChild(this.btnCalRaised);

    const progressTrack = document.createElement('div');
    progressTrack.className = 'cal-progress-track';
    this.calProgressBar = document.createElement('div');
    this.calProgressBar.className = 'cal-progress-fill';
    progressTrack.appendChild(this.calProgressBar);

    this.calStatusText = document.createElement('div');
    this.calStatusText.className = 'cal-status-text';
    this.calStatusText.textContent = 'Kolların aşağıdayken Adım 1, atış pozunda Adım 2 tuşuna bas.';

    calBox.appendChild(calHeading);
    calBox.appendChild(calButtons);
    calBox.appendChild(progressTrack);
    calBox.appendChild(this.calStatusText);

    // Personal 8 FT + 8 3PT Shot Profile box
    const profileBox = document.createElement('div');
    profileBox.className = 'cal-steps-box cal-profile-box';

    const profileHeading = document.createElement('div');
    profileHeading.className = 'cal-steps-title';
    profileHeading.textContent = 'Kişisel Şut Profili (8 FT + 8 3PT)';

    this.profileStatusEl = document.createElement('div');
    this.profileStatusEl.className = 'cal-status-text';
    this.profileStatusEl.textContent = 'Henüz eğitilmedi — varsayılan mod';

    const tolRow = this.createRow('Tolerans');
    const tolWrap = document.createElement('div');
    tolWrap.className = 'cal-slider-wrap';

    this.tolSlider = document.createElement('input');
    this.tolSlider.type = 'range';
    this.tolSlider.min = '10';
    this.tolSlider.max = '40';
    this.tolSlider.step = '1';
    this.tolSlider.value = '22';
    this.tolSlider.className = 'cal-slider';

    this.tolValue = document.createElement('span');
    this.tolValue.className = 'cal-slider-val';
    this.tolValue.textContent = '±%22';

    this.tolSlider.addEventListener('input', () => {
      const pct = parseInt(this.tolSlider.value, 10);
      this.tolValue.textContent = `±%${pct}`;
      callbacks.onUpdateTolerancePct(pct / 100);
    });

    tolWrap.appendChild(this.tolSlider);
    tolWrap.appendChild(this.tolValue);
    tolRow.appendChild(tolWrap);

    const profileBtns = document.createElement('div');
    profileBtns.className = 'cal-steps-buttons';

    const btnTrain = document.createElement('button');
    btnTrain.className = 'primary-btn cal-step-btn';
    btnTrain.textContent = '8 FT + 8 3PT Eğit';
    btnTrain.addEventListener('click', () => {
      this.close();
      callbacks.onStartTraining();
    });

    this.btnClearProfile = document.createElement('button');
    this.btnClearProfile.className = 'secondary-btn cal-step-btn';
    this.btnClearProfile.textContent = 'Profili Sil';
    this.btnClearProfile.style.display = 'none';
    this.btnClearProfile.addEventListener('click', () => {
      callbacks.onClearPersonalProfile();
      this.syncFromSettings();
    });

    profileBtns.appendChild(btnTrain);
    profileBtns.appendChild(this.btnClearProfile);

    profileBox.appendChild(profileHeading);
    profileBox.appendChild(this.profileStatusEl);
    profileBox.appendChild(tolRow);
    profileBox.appendChild(profileBtns);

    // Footer buttons
    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const resetBtn = document.createElement('button');
    resetBtn.className = 'secondary-btn';
    resetBtn.textContent = 'Varsayılanlar';
    resetBtn.addEventListener('click', () => {
      this.draftCal = { ...DEFAULT_CALIBRATION };
      this.stepRestDone = false;
      this.stepRaisedDone = false;
      callbacks.onUpdateSettings({
        sensitivity: 1.0,
        calibration: { ...DEFAULT_CALIBRATION },
      });
      this.calProgressBar.style.width = '0%';
      this.calStatusText.textContent = 'Varsayılan kalibrasyon değerleri yüklendi.';
      this.syncFromSettings();
    });

    const closeBtn = document.createElement('button');
    closeBtn.className = 'primary-btn';
    closeBtn.textContent = 'Oyuna Dön';
    closeBtn.addEventListener('click', () => this.close());

    actions.appendChild(resetBtn);
    actions.appendChild(closeBtn);

    card.appendChild(eyebrow);
    card.appendChild(title);
    card.appendChild(handRow);
    card.appendChild(camRow);
    card.appendChild(sensRow);
    card.appendChild(calBox);
    card.appendChild(profileBox);
    card.appendChild(actions);

    this.element.appendChild(card);
  }

  private createRow(label: string): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'cal-row';
    const lbl = document.createElement('span');
    lbl.className = 'cal-label';
    lbl.textContent = label;
    row.appendChild(lbl);
    return row;
  }

  public async open(): Promise<void> {
    this.isOpen = true;
    this.samplingMode = null;
    this.calProgressBar.style.width = '0%';
    this.syncFromSettings();
    this.element.classList.add('open');

    // Refresh camera device list
    try {
      const devices = await this.callbacks.listCameras();
      const activeId = this.callbacks.getActiveDeviceId();
      this.cameraSelect.innerHTML = '';
      if (devices.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Kamera bulunamadı';
        this.cameraSelect.appendChild(opt);
      } else {
        for (const d of devices) {
          const opt = document.createElement('option');
          opt.value = d.deviceId;
          opt.textContent = d.label;
          if (d.deviceId === activeId) opt.selected = true;
          this.cameraSelect.appendChild(opt);
        }
      }
    } catch {
      this.cameraSelect.innerHTML = '<option value="">Varsayılan Kamera</option>';
    }
  }

  public close(): void {
    this.isOpen = false;
    this.samplingMode = null;
    this.element.classList.remove('open');
  }

  public get openState(): boolean {
    return this.isOpen;
  }

  private syncFromSettings(): void {
    const s = this.callbacks.getSettings();
    this.setHandVisual(s.handedness);
    this.sensSlider.value = String(s.sensitivity);
    this.sensValue.textContent = `${s.sensitivity.toFixed(2)}×`;
    this.btnCalRest.textContent = this.stepRestDone ? '1. Hazır Poz ✓' : '1. Hazır Poz (1.2s)';
    this.btnCalRaised.textContent = this.stepRaisedDone ? '2. Şut Pozu ✓' : '2. Şut Pozu (1.2s)';

    const profile = this.callbacks.getPersonalProfile();
    if (profile) {
      const pct = Math.round(profile.tolerancePct * 100);
      this.tolSlider.value = String(pct);
      this.tolValue.textContent = `±%${pct}`;
      this.profileStatusEl.textContent =
        `Kişisel Profil Aktif · FT Hız ${profile.ft.armSpeed.toFixed(2)} / 3PT Hız ${profile.threePt.armSpeed.toFixed(2)}`;
      this.btnClearProfile.style.display = '';
    } else {
      this.profileStatusEl.textContent = 'Henüz eğitilmedi — varsayılan mod';
      this.btnClearProfile.style.display = 'none';
    }
  }

  private setHandVisual(hand: Handedness): void {
    this.btnRight.classList.toggle('active', hand === 'right');
    this.btnLeft.classList.toggle('active', hand === 'left');
  }

  private beginSampling(mode: 'rest' | 'raised'): void {
    this.samplingMode = mode;
    this.sampleValues = [];
    this.sampleStartMs = performance.now();
    this.calProgressBar.style.width = '0%';
    this.calStatusText.textContent =
      mode === 'rest'
        ? 'Kollarını rahatça aşağıda tut… ölçülüyor.'
        : 'Atış kolunu omuz üstüne kaldırıp tut… ölçülüyor.';
  }

  public tick(): void {
    if (!this.isOpen || !this.samplingMode) return;

    const elapsed = performance.now() - this.sampleStartMs;
    const pct = Math.min(100, (elapsed / SAMPLE_DURATION_MS) * 100);
    this.calProgressBar.style.width = `${pct.toFixed(1)}%`;

    const sample = this.callbacks.onSampleWristRelY();
    if (sample !== null) {
      this.sampleValues.push(sample);
    }

    if (elapsed >= SAMPLE_DURATION_MS) {
      const mode = this.samplingMode;
      this.samplingMode = null;

      if (this.sampleValues.length < 3) {
        this.calStatusText.textContent =
          'Yeterli poz örneği alınamadı. Omuz ve bileğin kamerada göründüğünden emin ol.';
        this.calProgressBar.style.width = '0%';
        return;
      }

      const avg = this.sampleValues.reduce((a, b) => a + b, 0) / this.sampleValues.length;
      if (mode === 'rest') {
        this.draftCal.restWristRelY = avg;
        this.stepRestDone = true;
        this.calStatusText.textContent = `Hazır poz kaydedildi (${avg.toFixed(2)}). Şimdi Adım 2'ye geçebilirsin.`;
      } else {
        this.draftCal.raisedWristRelY = Math.max(avg, this.draftCal.restWristRelY + 0.4);
        this.stepRaisedDone = true;
        this.calStatusText.textContent = `Şut pozu kaydedildi (${avg.toFixed(2)}). Kalibrasyon aktif!`;
      }

      this.draftCal.calibrated = this.stepRestDone && this.stepRaisedDone;
      this.callbacks.onUpdateSettings({ calibration: { ...this.draftCal } });
      this.syncFromSettings();
    }
  }
}
