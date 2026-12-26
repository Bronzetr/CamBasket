import type { AudioSettings } from '../audio/CourtAudioManager';
import { SERIES_LENGTH, SHOOTING_SPOTS } from '../core/constants';
import type { GameMode, HudSnapshot } from '../core/types';
import { PowerArcMeter } from './PowerArcMeter';

export interface HUDCallbacks {
  onModeChange: (mode: GameMode) => void;
  onReset: () => void;
  onSelectSpot: (spotId: string) => void;
  onToggleWebcam: () => void;
  initialAudio: AudioSettings;
  onToggleMute: () => boolean;
  onSfxVolumeChange: (v: number) => void;
  onAmbientVolumeChange: (v: number) => void;
  onPreviewSound: () => void;
  onPreviewRim?: () => void;
  onUiClick?: (variant?: 'soft' | 'spot') => void;
}

export class HUDController {
  private readonly root: HTMLElement;
  private readonly scoreValue: HTMLDivElement;
  private readonly streakBadge: HTMLDivElement;
  private readonly pillsRow: HTMLDivElement;
  private readonly pillElements: HTMLDivElement[] = [];
  private readonly subStats: HTMLDivElement;
  private readonly distBadge: HTMLSpanElement;
  private readonly zoneBadge: HTMLSpanElement;
  private readonly spotButtons = new Map<string, HTMLButtonElement>();
  private readonly btnSeries: HTMLButtonElement;
  private readonly btnFree: HTMLButtonElement;
  private readonly inputBtn: HTMLButtonElement;
  private readonly audioMuteBtn: HTMLButtonElement;
  private readonly audioChevronBtn: HTMLButtonElement;
  private readonly audioPopover: HTMLDivElement;
  private readonly statusDot: HTMLSpanElement;
  private readonly sourceLabel: HTMLSpanElement;
  private readonly noticeBanner: HTMLDivElement;
  private noticeTimer: number | null = null;
  private readonly statePill: HTMLDivElement;
  private readonly aimIndicator: HTMLDivElement;
  private readonly powerArc: PowerArcMeter;

  private readonly feedbackToast: HTMLDivElement;
  private readonly feedbackMain: HTMLDivElement;
  private readonly feedbackSub: HTMLDivElement;
  private lastFeedbackToken = -1;

  private readonly formCard: HTMLDivElement;
  private readonly formScorePill: HTMLSpanElement;
  private readonly formChips: Record<
    'balance' | 'guideHand' | 'elbowAlign' | 'extension' | 'wristSnap' | 'armSpeed',
    HTMLSpanElement
  >;
  private readonly formTip: HTMLDivElement;

  private readonly modalBackdrop: HTMLDivElement;
  private readonly modalScore: HTMLDivElement;
  private readonly modalHeadline: HTMLDivElement;
  private readonly modalSwishes: HTMLDivElement;
  private readonly modalAcc: HTMLDivElement;
  private readonly modalStreak: HTMLDivElement;

  constructor(root: HTMLElement, callbacks: HUDCallbacks) {
    this.root = root;

    // Top-left scoreboard
    const topLeft = document.createElement('div');
    topLeft.className = 'hud-top-left';

    const scorePanel = document.createElement('div');
    scorePanel.className = 'score-panel hud-glass';

    const scoreLabel = document.createElement('div');
    scoreLabel.className = 'score-label';
    scoreLabel.textContent = 'SUNSET COURT';

    const scoreRow = document.createElement('div');
    scoreRow.className = 'score-row';

    this.scoreValue = document.createElement('div');
    this.scoreValue.className = 'score-value';
    this.scoreValue.innerHTML = '0 <span>/ 5</span>';

    this.streakBadge = document.createElement('div');
    this.streakBadge.className = 'streak-badge';
    this.streakBadge.textContent = 'STREAK 0';

    scoreRow.appendChild(this.scoreValue);
    scoreRow.appendChild(this.streakBadge);

    this.pillsRow = document.createElement('div');
    this.pillsRow.className = 'shot-pills';
    for (let i = 0; i < SERIES_LENGTH; i++) {
      const pill = document.createElement('div');
      pill.className = 'shot-pill';
      this.pillElements.push(pill);
      this.pillsRow.appendChild(pill);
    }

    scorePanel.appendChild(scoreLabel);
    scorePanel.appendChild(scoreRow);
    scorePanel.appendChild(this.pillsRow);

    this.subStats = document.createElement('div');
    this.subStats.className = 'sub-stats hud-glass';
    this.subStats.textContent = 'SWISHES 0  •  ACC 0%';

    const locRow = document.createElement('div');
    locRow.className = 'location-badge hud-glass';
    this.distBadge = document.createElement('span');
    this.distBadge.className = 'dist-value';
    this.distBadge.textContent = '4.6m';
    this.zoneBadge = document.createElement('span');
    this.zoneBadge.className = 'zone-chip';
    this.zoneBadge.textContent = '2PT';
    locRow.appendChild(this.distBadge);
    locRow.appendChild(this.zoneBadge);

    topLeft.appendChild(scorePanel);
    topLeft.appendChild(this.subStats);
    topLeft.appendChild(locRow);
    this.root.appendChild(topLeft);

    // Top-right controls
    const topRight = document.createElement('div');
    topRight.className = 'hud-top-right hud-interactive';

    const modeToggle = document.createElement('div');
    modeToggle.className = 'mode-toggle hud-glass';

    this.btnSeries = document.createElement('button');
    this.btnSeries.className = 'hud-btn active';
    this.btnSeries.textContent = '5-Shot Series';
    this.btnSeries.addEventListener('click', () => {
      callbacks.onUiClick?.('soft');
      callbacks.onModeChange('SERIES_5');
    });

    this.btnFree = document.createElement('button');
    this.btnFree.className = 'hud-btn';
    this.btnFree.textContent = 'Free Shoot';
    this.btnFree.addEventListener('click', () => {
      callbacks.onUiClick?.('soft');
      callbacks.onModeChange('FREE_SHOOT');
    });

    modeToggle.appendChild(this.btnSeries);
    modeToggle.appendChild(this.btnFree);

    const resetBtn = document.createElement('button');
    resetBtn.className = 'hud-btn icon-btn hud-glass';
    resetBtn.textContent = 'Reset (R)';
    resetBtn.addEventListener('click', () => {
      callbacks.onUiClick?.('soft');
      callbacks.onReset();
    });

    // Compact audio mute + chevron mixer popover
    const audioWrap = document.createElement('div');
    audioWrap.className = 'audio-control-wrap';

    const audioPill = document.createElement('div');
    audioPill.className = 'audio-control hud-glass';

    this.audioMuteBtn = document.createElement('button');
    this.audioMuteBtn.className = 'audio-icon-btn';
    this.audioMuteBtn.title = 'Sesi Aç / Kapat (M)';
    this.audioMuteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.syncAudioMuted(muted);
    });

    this.audioChevronBtn = document.createElement('button');
    this.audioChevronBtn.className = 'audio-chevron-btn';
    this.audioChevronBtn.title = 'Ses Ayarları';
    this.audioChevronBtn.textContent = '▾';

    this.audioPopover = document.createElement('div');
    this.audioPopover.className = 'audio-popover hud-glass';

    const makeAudioSlider = (
      label: string,
      initial: number,
      onChange: (val: number) => void,
    ) => {
      const row = document.createElement('div');
      row.className = 'audio-slider-row';
      const head = document.createElement('div');
      head.className = 'audio-slider-head';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const pct = document.createElement('span');
      pct.className = 'audio-slider-pct';
      const initPct = Math.round(initial * 100);
      pct.textContent = `%${initPct}`;
      head.appendChild(lbl);
      head.appendChild(pct);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.value = String(initPct);
      input.className = 'audio-slider';
      input.addEventListener('input', () => {
        const v = Number(input.value);
        pct.textContent = `%${v}`;
        onChange(v / 100);
      });

      row.appendChild(head);
      row.appendChild(input);
      return row;
    };

    this.audioPopover.appendChild(
      makeAudioSlider('Efektler (SFX)', callbacks.initialAudio.sfxVolume, callbacks.onSfxVolumeChange),
    );
    this.audioPopover.appendChild(
      makeAudioSlider(
        'Sahil Ambiyansı',
        callbacks.initialAudio.ambientVolume,
        callbacks.onAmbientVolumeChange,
      ),
    );

    const previewRow = document.createElement('div');
    previewRow.className = 'audio-preview-row';

    const previewBtn = document.createElement('button');
    previewBtn.className = 'audio-preview-btn';
    previewBtn.textContent = 'Swish Test';
    previewBtn.addEventListener('click', () => callbacks.onPreviewSound());
    previewRow.appendChild(previewBtn);

    if (callbacks.onPreviewRim) {
      const previewRimBtn = document.createElement('button');
      previewRimBtn.className = 'audio-preview-btn';
      previewRimBtn.textContent = 'Çember Test';
      previewRimBtn.addEventListener('click', () => callbacks.onPreviewRim?.());
      previewRow.appendChild(previewRimBtn);
    }

    this.audioPopover.appendChild(previewRow);

    this.audioChevronBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = this.audioPopover.classList.toggle('open');
      this.audioChevronBtn.classList.toggle('open', open);
    });

    window.addEventListener('pointerdown', (e) => {
      if (
        this.audioPopover.classList.contains('open') &&
        !audioWrap.contains(e.target as Node)
      ) {
        this.audioPopover.classList.remove('open');
        this.audioChevronBtn.classList.remove('open');
      }
    });

    this.syncAudioMuted(callbacks.initialAudio.muted);

    audioPill.appendChild(this.audioMuteBtn);
    audioPill.appendChild(this.audioChevronBtn);
    audioWrap.appendChild(audioPill);
    audioWrap.appendChild(this.audioPopover);

    this.inputBtn = document.createElement('button');
    this.inputBtn.className = 'hud-btn input-badge hud-glass';
    this.inputBtn.title = 'Webcam şut takibini aç / kapat';
    this.statusDot = document.createElement('span');
    this.statusDot.className = 'status-dot';
    this.sourceLabel = document.createElement('span');
    this.sourceLabel.textContent = 'MOUSE / SPACE';
    this.inputBtn.appendChild(this.statusDot);
    this.inputBtn.appendChild(this.sourceLabel);
    this.inputBtn.addEventListener('click', () => callbacks.onToggleWebcam());

    topRight.appendChild(modeToggle);
    topRight.appendChild(resetBtn);
    topRight.appendChild(audioWrap);
    topRight.appendChild(this.inputBtn);
    this.root.appendChild(topRight);

    // Subtle transient notice banner for webcam errors / fallback notifications
    this.noticeBanner = document.createElement('div');
    this.noticeBanner.className = 'hud-notice hud-glass';
    this.root.appendChild(this.noticeBanner);

    // Right-side curved power meter
    this.powerArc = new PowerArcMeter();
    this.root.appendChild(this.powerArc.element);

    // Subtle floating aim reticle near hoop horizon when aiming
    this.aimIndicator = document.createElement('div');
    this.aimIndicator.className = 'aim-indicator';
    this.root.appendChild(this.aimIndicator);

    // Center-top feedback toast
    this.feedbackToast = document.createElement('div');
    this.feedbackToast.className = 'feedback-toast';
    this.feedbackMain = document.createElement('div');
    this.feedbackMain.className = 'feedback-main';
    this.feedbackSub = document.createElement('div');
    this.feedbackSub.className = 'feedback-sub';
    this.feedbackToast.appendChild(this.feedbackMain);
    this.feedbackToast.appendChild(this.feedbackSub);
    this.root.appendChild(this.feedbackToast);

    // Compact post-shot 5-pillar biomechanical Form Breakdown Card (Webcam mode)
    this.formCard = document.createElement('div');
    this.formCard.className = 'form-card hud-glass';

    const formHeader = document.createElement('div');
    formHeader.className = 'form-card-header';
    const formEyebrow = document.createElement('span');
    formEyebrow.className = 'form-card-title';
    formEyebrow.textContent = 'ŞUT FORMU';
    this.formScorePill = document.createElement('span');
    this.formScorePill.className = 'form-score-pill';
    this.formScorePill.textContent = '0 / 100';
    formHeader.appendChild(formEyebrow);
    formHeader.appendChild(this.formScorePill);

    const chipsRow = document.createElement('div');
    chipsRow.className = 'form-chips-row';
    const makeChip = (label: string) => {
      const chip = document.createElement('span');
      chip.className = 'form-chip';
      chip.textContent = label;
      chipsRow.appendChild(chip);
      return chip;
    };
    this.formChips = {
      balance: makeChip('Denge'),
      guideHand: makeChip('Destek'),
      elbowAlign: makeChip('Dirsek'),
      extension: makeChip('Uzama'),
      wristSnap: makeChip('Bilek'),
      armSpeed: makeChip('Hız'),
    };

    this.formTip = document.createElement('div');
    this.formTip.className = 'form-card-tip';
    this.formTip.textContent = '';

    this.formCard.appendChild(formHeader);
    this.formCard.appendChild(chipsRow);
    this.formCard.appendChild(this.formTip);
    this.root.appendChild(this.formCard);

    // Bottom-left state pill
    this.statePill = document.createElement('div');
    this.statePill.className = 'state-pill hud-glass';
    this.statePill.textContent = 'READY';
    this.root.appendChild(this.statePill);

    // Compact clickable shooting spot selector above bottom controls hint
    const spotBar = document.createElement('div');
    spotBar.className = 'spot-bar hud-glass hud-interactive';
    for (const spot of SHOOTING_SPOTS) {
      const btn = document.createElement('button');
      btn.className = 'spot-btn';
      btn.innerHTML = `<span class="spot-key">${spot.key}</span>${spot.label}`;
      btn.addEventListener('click', () => {
        callbacks.onUiClick?.('spot');
        callbacks.onSelectSpot(spot.id);
      });
      spotBar.appendChild(btn);
      this.spotButtons.set(spot.id, btn);
    }
    this.root.appendChild(spotBar);

    // Bottom-center controls hint
    const hint = document.createElement('div');
    hint.className = 'controls-hint hud-glass';
    hint.innerHTML =
      '<span><kbd>WASD</kbd> / <kbd>Arrows</kbd> Move</span>' +
      '<span>•</span>' +
      '<span><kbd>1-6</kbd> Spots</span>' +
      '<span>•</span>' +
      '<span>Hold <kbd>Click</kbd> / <kbd>Space</kbd> to Shoot</span>';
    this.root.appendChild(hint);

    // Round Complete Modal
    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.className = 'modal-backdrop hud-interactive';

    const card = document.createElement('div');
    card.className = 'modal-card hud-glass';

    const eyebrow = document.createElement('div');
    eyebrow.className = 'modal-eyebrow';
    eyebrow.textContent = 'SERIES COMPLETE';

    this.modalScore = document.createElement('div');
    this.modalScore.className = 'modal-score';
    this.modalScore.textContent = '0 / 5';

    this.modalHeadline = document.createElement('div');
    this.modalHeadline.className = 'modal-headline';
    this.modalHeadline.textContent = 'Nice Run!';

    const stats = document.createElement('div');
    stats.className = 'modal-stats';
    this.modalSwishes = this.createStatBox(stats, 'SWISHES');
    this.modalAcc = this.createStatBox(stats, 'ACCURACY');
    this.modalStreak = this.createStatBox(stats, 'BEST STREAK');

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const playAgainBtn = document.createElement('button');
    playAgainBtn.className = 'primary-btn';
    playAgainBtn.textContent = 'Play Again';
    playAgainBtn.addEventListener('click', () => callbacks.onReset());

    const switchFreeBtn = document.createElement('button');
    switchFreeBtn.className = 'secondary-btn';
    switchFreeBtn.textContent = 'Free Shoot';
    switchFreeBtn.addEventListener('click', () => callbacks.onModeChange('FREE_SHOOT'));

    actions.appendChild(playAgainBtn);
    actions.appendChild(switchFreeBtn);

    card.appendChild(eyebrow);
    card.appendChild(this.modalScore);
    card.appendChild(this.modalHeadline);
    card.appendChild(stats);
    card.appendChild(actions);
    this.modalBackdrop.appendChild(card);
    this.root.appendChild(this.modalBackdrop);
  }

  private createStatBox(parent: HTMLElement, label: string): HTMLDivElement {
    const box = document.createElement('div');
    box.className = 'modal-stat';
    const val = document.createElement('div');
    val.className = 'modal-stat-val';
    val.textContent = '0';
    const lbl = document.createElement('div');
    lbl.className = 'modal-stat-lbl';
    lbl.textContent = label;
    box.appendChild(val);
    box.appendChild(lbl);
    parent.appendChild(box);
    return val;
  }

  public syncAudioMuted(muted: boolean): void {
    this.audioMuteBtn.textContent = muted ? '🔇' : '🔊';
    this.audioMuteBtn.classList.toggle('muted', muted);
    this.audioMuteBtn.title = muted ? 'Sesi Aç (M)' : 'Sesi Kapat (M)';
  }

  public setWebcamBusy(busy: boolean): void {
    this.inputBtn.disabled = busy;
    if (busy) {
      this.sourceLabel.textContent = 'KAMERA AÇILIYOR…';
    }
  }

  public showNotice(message: string, isError = false, durationMs = 4500): void {
    this.noticeBanner.textContent = message;
    this.noticeBanner.classList.toggle('error', isError);
    this.noticeBanner.classList.add('show');
    if (this.noticeTimer !== null) {
      window.clearTimeout(this.noticeTimer);
    }
    this.noticeTimer = window.setTimeout(() => {
      this.noticeBanner.classList.remove('show');
      this.noticeTimer = null;
    }, durationMs);
  }

  public update(snap: HudSnapshot): void {
    const isSeries = snap.mode === 'SERIES_5';
    this.btnSeries.classList.toggle('active', isSeries);
    this.btnFree.classList.toggle('active', !isSeries);

    const acc = snap.attempts > 0 ? Math.round((snap.made / snap.attempts) * 100) : 0;

    if (isSeries) {
      this.scoreValue.innerHTML = `${snap.made} <span>/ ${SERIES_LENGTH}</span>`;
      this.pillsRow.style.display = 'flex';
      for (let i = 0; i < SERIES_LENGTH; i++) {
        const pill = this.pillElements[i];
        const rec = snap.series[i];
        pill.className = 'shot-pill';
        if (rec?.outcome === 'SWISH') {
          pill.classList.add('swish');
        } else if (rec?.outcome === 'BANK_SHOT' || rec?.outcome === 'SCORED') {
          pill.classList.add('make');
        } else if (rec?.outcome === 'MISS' || rec?.outcome === 'AIRBALL') {
          pill.classList.add('miss');
        } else if (i === snap.attempts && snap.state !== 'ROUND_COMPLETE') {
          pill.classList.add('active');
        }
      }
    } else {
      this.scoreValue.innerHTML = `${snap.made} <span>/ ${snap.attempts}</span>`;
      this.pillsRow.style.display = 'none';
    }

    this.streakBadge.textContent = `STREAK ${snap.streak}`;
    this.subStats.textContent = `SWISHES ${snap.swishes}  •  ACC ${acc}%`;
    if (!this.inputBtn.disabled) {
      const isWebcam = snap.inputState.sourceName === 'WEBCAM';
      this.sourceLabel.textContent = isWebcam ? 'WEBCAM ON' : 'KAMERA AÇ';
      this.inputBtn.classList.toggle('webcam-active', isWebcam);
    }

    this.distBadge.textContent = `${snap.distanceToRimM.toFixed(1)}m`;
    this.zoneBadge.textContent = snap.isThreePointer ? '3PT' : '2PT';
    this.zoneBadge.classList.toggle('three', snap.isThreePointer);

    for (const [id, btn] of this.spotButtons.entries()) {
      btn.classList.toggle('active', id === snap.activeSpotId);
    }

    this.statusDot.className = 'status-dot';
    if (snap.state === 'AIMING') {
      this.statusDot.classList.add('aiming');
    } else if (snap.state === 'FLIGHT') {
      this.statusDot.classList.add('flight');
    }

    const stateLabel =
      snap.state === 'IDLE'
        ? 'READY'
        : snap.state === 'ROUND_COMPLETE'
          ? 'COMPLETE'
          : snap.state;
    this.statePill.textContent = stateLabel;

    // Power arc meter
    this.powerArc.update(snap.state, snap.inputState);

    // Subtle floating aim dot
    const showAim = snap.state === 'AIMING';
    this.aimIndicator.classList.toggle('visible', showAim);
    if (showAim) {
      const px = 50 + snap.inputState.aimHorizontalOffset * 14;
      this.aimIndicator.style.left = `${px.toFixed(2)}%`;
    }

    // Feedback toast
    if (snap.feedback) {
      if (snap.feedback.token !== this.lastFeedbackToken) {
        this.lastFeedbackToken = snap.feedback.token;
        this.feedbackMain.textContent = snap.feedback.label;
        this.feedbackSub.textContent = snap.feedback.sublabel;
        const cls =
          snap.feedback.outcome === 'SWISH'
            ? 'swish'
            : snap.feedback.outcome === 'BANK_SHOT'
              ? 'bank'
              : snap.feedback.outcome === 'SCORED'
                ? 'scored'
                : snap.feedback.outcome === 'AIRBALL'
                  ? 'airball'
                  : 'miss';
        this.feedbackToast.className = `feedback-toast ${cls} show`;
      }
    } else {
      this.feedbackToast.classList.remove('show');
    }

    // Post-shot 5-pillar Form Breakdown Card (shown during FLIGHT / RESET in Webcam mode)
    const fb = snap.lastFormBreakdown;
    const showFormCard =
      fb !== null && (snap.state === 'FLIGHT' || snap.state === 'RESET');
    this.formCard.classList.toggle('show', showFormCard);
    if (showFormCard && fb) {
      const status =
        fb.speedStatus ??
        (fb.armSpeedRatio > 2.15
          ? 'very_high'
          : fb.armSpeedRatio > 1.72
            ? 'high'
            : fb.armSpeedRatio < 0.28
              ? 'very_low'
              : fb.armSpeedRatio < 0.38
                ? 'low'
                : 'ok');
      const speedOk = status === 'ok';
      this.formScorePill.textContent = `${fb.overallScore} / 100 · Güç %${fb.powerPct}`;
      this.formScorePill.className =
        fb.overallScore >= 68 && speedOk
          ? 'form-score-pill good'
          : fb.overallScore >= 58
            ? 'form-score-pill mid'
            : 'form-score-pill bad';

      const setChip = (el: HTMLSpanElement, label: string, val: number) => {
        const ok = val >= 74;
        const mid = val >= 55;
        el.textContent = `${label} ${ok ? '✓' : '✕'}`;
        el.className = `form-chip ${ok ? 'ok' : mid ? 'mid' : 'low'}`;
      };
      setChip(this.formChips.balance, 'Denge', fb.balance);
      setChip(this.formChips.guideHand, 'Destek', fb.guideHand);
      setChip(this.formChips.elbowAlign, 'Dirsek', fb.elbowAlign);
      setChip(this.formChips.extension, 'Uzama', fb.extension);
      setChip(this.formChips.wristSnap, 'Bilek', fb.wristSnap);

      if (status === 'high' || status === 'very_high') {
        this.formChips.armSpeed.textContent = 'Hız ↑';
        this.formChips.armSpeed.className =
          status === 'very_high' ? 'form-chip low' : 'form-chip mid';
      } else if (status === 'low' || status === 'very_low') {
        this.formChips.armSpeed.textContent = 'Hız ↓';
        this.formChips.armSpeed.className =
          status === 'very_low' ? 'form-chip low' : 'form-chip mid';
      } else {
        this.formChips.armSpeed.textContent = 'Hız ✓';
        this.formChips.armSpeed.className = 'form-chip ok';
      }
      this.formTip.textContent = fb.tip;
    }

    // End-of-series modal
    const showModal = snap.state === 'ROUND_COMPLETE';
    this.modalBackdrop.classList.toggle('open', showModal);
    if (showModal) {
      this.modalScore.textContent = `${snap.made} / ${SERIES_LENGTH}`;
      this.modalHeadline.textContent =
        snap.made === 5
          ? 'PERFECT 5-FOR-5! ON FIRE!'
          : snap.made >= 4
            ? 'GREAT SHOOTING!'
            : snap.made >= 3
              ? 'SOLID RUN!'
              : snap.made >= 1
                ? 'WARMING UP!'
                : 'KEEP SHOOTING!';
      this.modalSwishes.textContent = String(snap.swishes);
      this.modalAcc.textContent = `${acc}%`;
      this.modalStreak.textContent = String(snap.bestStreak);
    }
  }
}
