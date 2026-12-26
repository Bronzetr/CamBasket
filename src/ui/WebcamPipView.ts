import type { GestureFrameOutput, Handedness } from '../vision/ShotGestureDetector';
import {
  POSE_LANDMARKS,
  toMirroredCanvasPoint,
  type NormalizedLandmark,
} from '../vision/VisionCoordinateMapper';

export interface WebcamPipCallbacks {
  onStartTraining: () => void;
  onOpenCalibration: () => void;
  onStopWebcam: () => void;
}

const PIP_W = 240;
const PIP_H = 180;

/**
 * Compact dark-glass bottom-left Webcam PIP overlay showing the mirrored
 * live feed, MediaPipe pose skeleton, status tag, and framing warnings.
 */
export class WebcamPipView {
  public readonly element: HTMLDivElement;
  public readonly showChip: HTMLButtonElement;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly statusTag: HTMLSpanElement;
  private readonly warningBar: HTMLDivElement;
  private readonly metricsTag: HTMLSpanElement;
  private readonly postureBar: HTMLDivElement;
  private readonly chipBalance: HTMLSpanElement;
  private readonly chipGuide: HTMLSpanElement;
  private readonly chipElbow: HTMLSpanElement;

  private active = false;
  private visible = true;

  constructor(callbacks: WebcamPipCallbacks) {
    this.element = document.createElement('div');
    this.element.className = 'webcam-pip hud-glass hud-interactive';
    this.element.style.display = 'none';

    // Header bar
    const header = document.createElement('div');
    header.className = 'webcam-pip-header';

    this.statusTag = document.createElement('span');
    this.statusTag.className = 'pip-status no-pose';
    this.statusTag.textContent = 'NO POSE';

    const actions = document.createElement('div');
    actions.className = 'pip-actions';

    const trainBtn = document.createElement('button');
    trainBtn.className = 'pip-icon-btn accent';
    trainBtn.title = 'Kişisel Şut Profilini Eğit (8 FT + 8 3PT)';
    trainBtn.textContent = 'Eğit';
    trainBtn.addEventListener('click', () => callbacks.onStartTraining());

    const calBtn = document.createElement('button');
    calBtn.className = 'pip-icon-btn';
    calBtn.title = 'Kalibrasyon & Ayarlar';
    calBtn.textContent = 'Kalibre';
    calBtn.addEventListener('click', () => callbacks.onOpenCalibration());

    const hideBtn = document.createElement('button');
    hideBtn.className = 'pip-icon-btn';
    hideBtn.title = 'Gizle (Tab)';
    hideBtn.textContent = '—';
    hideBtn.addEventListener('click', () => this.setVisible(false));

    const stopBtn = document.createElement('button');
    stopBtn.className = 'pip-icon-btn danger';
    stopBtn.title = 'Kamerayı Kapat';
    stopBtn.textContent = '✕';
    stopBtn.addEventListener('click', () => callbacks.onStopWebcam());

    actions.appendChild(trainBtn);
    actions.appendChild(calBtn);
    actions.appendChild(hideBtn);
    actions.appendChild(stopBtn);
    header.appendChild(this.statusTag);
    header.appendChild(actions);

    // Canvas container
    const body = document.createElement('div');
    body.className = 'webcam-pip-body';

    this.canvas = document.createElement('canvas');
    this.canvas.width = PIP_W;
    this.canvas.height = PIP_H;
    this.canvas.className = 'webcam-pip-canvas';
    this.ctx = this.canvas.getContext('2d')!;

    this.warningBar = document.createElement('div');
    this.warningBar.className = 'pip-warning';
    this.warningBar.style.display = 'none';

    this.metricsTag = document.createElement('span');
    this.metricsTag.className = 'pip-metrics';
    this.metricsTag.textContent = '';

    this.postureBar = document.createElement('div');
    this.postureBar.className = 'pip-posture-bar';
    const mk = (lbl: string) => {
      const s = document.createElement('span');
      s.className = 'pip-posture-chip';
      s.textContent = lbl;
      this.postureBar.appendChild(s);
      return s;
    };
    this.chipBalance = mk('Denge');
    this.chipGuide = mk('Destek');
    this.chipElbow = mk('Dirsek');

    body.appendChild(this.canvas);
    body.appendChild(this.metricsTag);
    body.appendChild(this.postureBar);
    body.appendChild(this.warningBar);

    this.element.appendChild(header);
    this.element.appendChild(body);

    // Tiny restore chip shown when PIP is collapsed via Tab while webcam stays live
    this.showChip = document.createElement('button');
    this.showChip.className = 'pip-show-chip hud-glass hud-interactive';
    this.showChip.textContent = 'Kamerayı Göster (Tab)';
    this.showChip.style.display = 'none';
    this.showChip.addEventListener('click', () => this.setVisible(true));
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.visible = true;
    }
    this.syncVisibility();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.syncVisibility();
  }

  public toggleVisible(): void {
    if (!this.active) return;
    this.visible = !this.visible;
    this.syncVisibility();
  }

  private syncVisibility(): void {
    this.element.style.display = this.active && this.visible ? 'flex' : 'none';
    this.showChip.style.display = this.active && !this.visible ? 'inline-flex' : 'none';
  }

  public render(
    video: HTMLVideoElement,
    landmarks: NormalizedLandmark[] | null,
    gesture: GestureFrameOutput,
    handedness: Handedness,
  ): void {
    if (!this.active || !this.visible) return;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, PIP_W, PIP_H);

    // Draw mirrored webcam feed
    if (video.readyState >= 2) {
      ctx.save();
      ctx.translate(PIP_W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, PIP_W, PIP_H);
      ctx.restore();

      // Subtle dark scrim so skeleton overlay pops cleanly
      ctx.fillStyle = 'rgba(12, 8, 22, 0.22)';
      ctx.fillRect(0, 0, PIP_W, PIP_H);
    } else {
      ctx.fillStyle = '#140f20';
      ctx.fillRect(0, 0, PIP_W, PIP_H);
    }

    // Draw skeleton overlay
    if (landmarks && landmarks.length >= 21) {
      const pt = (idx: number) => toMirroredCanvasPoint(landmarks[idx], PIP_W, PIP_H);
      const lSh = pt(POSE_LANDMARKS.L_SHOULDER);
      const rSh = pt(POSE_LANDMARKS.R_SHOULDER);
      const lEl = pt(POSE_LANDMARKS.L_ELBOW);
      const rEl = pt(POSE_LANDMARKS.R_ELBOW);
      const lWr = pt(POSE_LANDMARKS.L_WRIST);
      const rWr = pt(POSE_LANDMARKS.R_WRIST);
      const lIn = pt(POSE_LANDMARKS.L_INDEX);
      const rIn = pt(POSE_LANDMARKS.R_INDEX);

      const drawSeg = (a: { x: number; y: number }, b: { x: number; y: number }, color: string, w: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      };

      const drawJoint = (p: { x: number; y: number }, r: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      };

      const shootColor =
        gesture.status === 'RELEASE'
          ? '#4effa0'
          : gesture.status === 'AIMING'
            ? '#ffd25a'
            : '#ff8a42';
      const guideColor = 'rgba(148, 224, 255, 0.72)';

      // Torso shoulder line
      drawSeg(lSh, rSh, 'rgba(255, 240, 220, 0.55)', 2);

      // Left arm
      const lc = handedness === 'left' ? shootColor : guideColor;
      const lw = handedness === 'left' ? 3.5 : 2;
      drawSeg(lSh, lEl, lc, lw);
      drawSeg(lEl, lWr, lc, lw);
      drawSeg(lWr, lIn, lc, lw * 0.85);
      drawJoint(lSh, 3.5, lc);
      drawJoint(lEl, handedness === 'left' ? 4.5 : 3, lc);
      drawJoint(lWr, handedness === 'left' ? 5 : 3.5, lc);
      drawJoint(lIn, handedness === 'left' ? 4 : 2.5, lc);

      // Right arm
      const rc = handedness === 'right' ? shootColor : guideColor;
      const rw = handedness === 'right' ? 3.5 : 2;
      drawSeg(rSh, rEl, rc, rw);
      drawSeg(rEl, rWr, rc, rw);
      drawSeg(rWr, rIn, rc, rw * 0.85);
      drawJoint(rSh, 3.5, rc);
      drawJoint(rEl, handedness === 'right' ? 4.5 : 3, rc);
      drawJoint(rWr, handedness === 'right' ? 5 : 3.5, rc);
      drawJoint(rIn, handedness === 'right' ? 4 : 2.5, rc);
    }

    // Status label
    this.statusTag.className = 'pip-status';
    if (gesture.status === 'RELEASE') {
      this.statusTag.classList.add('release');
      this.statusTag.textContent = 'RELEASE!';
    } else if (gesture.status === 'AIMING') {
      this.statusTag.classList.add('aiming');
      this.statusTag.textContent = 'AIMING';
    } else if (gesture.status === 'READY') {
      this.statusTag.classList.add('ready');
      this.statusTag.textContent = 'HAND TRACKING';
    } else {
      this.statusTag.classList.add('no-pose');
      this.statusTag.textContent = 'NO POSE';
    }

    // Live elbow / elevation micro telemetry & posture chips
    if (gesture.status !== 'NO_POSE') {
      this.metricsTag.textContent = `${Math.round(gesture.elbowAngleDeg)}° • ${Math.round(gesture.formReadiness01 * 100)}%`;
      this.postureBar.style.display = gesture.framingWarning ? 'none' : 'flex';
      const setPosture = (el: HTMLSpanElement, label: string, score: number) => {
        const ok = score >= 74;
        const mid = score >= 52;
        el.textContent = `${label} ${ok ? '✓' : '·'}`;
        el.className = `pip-posture-chip ${ok ? 'ok' : mid ? 'mid' : 'low'}`;
      };
      setPosture(this.chipBalance, 'Denge', gesture.livePillars.balance);
      setPosture(this.chipGuide, 'Destek', gesture.livePillars.guideHand);
      setPosture(this.chipElbow, 'Dirsek', gesture.livePillars.elbowAlign);
    } else {
      this.metricsTag.textContent = '';
      this.postureBar.style.display = 'none';
    }

    if (gesture.framingWarning) {
      this.warningBar.style.display = 'block';
      this.warningBar.textContent = gesture.framingWarning;
    } else {
      this.warningBar.style.display = 'none';
    }
  }
}
