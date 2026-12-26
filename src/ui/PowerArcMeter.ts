import {
  MAX_CHARGE_POWER,
  MIN_CHARGE_POWER,
  SWEET_SPOT_HALF_WIDTH,
  SWEET_SPOT_POWER,
} from '../core/constants';
import type { GameState, ShotInputState } from '../core/types';

const SVG_NS = 'http://www.w3.org/2000/svg';

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) <= 180 ? '0' : '1';
  const sweep = endDeg > startDeg ? '1' : '0';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Curved SVG shot power arc meter with marked sweet-spot zone (~68%)
 * and horizontal aim indicator pip.
 */
export class PowerArcMeter {
  public readonly element: HTMLDivElement;

  private readonly fillPath: SVGPathElement;
  private readonly sweetBand: SVGPathElement;
  private readonly formBand: SVGPathElement;
  private readonly sweetTick: SVGLineElement;
  private readonly marker: SVGCircleElement;
  private readonly aimPip: SVGCircleElement;
  private readonly pctLabel: HTMLDivElement;
  private readonly modeLabel: HTMLDivElement;

  // Arc curves gently along the right side of the viewport
  private readonly cx = 180;
  private readonly cy = 145;
  private readonly r = 132;
  private readonly startDeg = 128; // bottom of arc
  private readonly endDeg = 232; // top of arc

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'power-arc-wrap';

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 118 290');
    svg.classList.add('power-arc-svg');

    // Gradient definition
    const defs = document.createElementNS(SVG_NS, 'defs');
    const grad = document.createElementNS(SVG_NS, 'linearGradient');
    grad.setAttribute('id', 'powerArcGrad');
    grad.setAttribute('x1', '0%');
    grad.setAttribute('y1', '100%');
    grad.setAttribute('x2', '0%');
    grad.setAttribute('y2', '0%');

    const stops: Array<[string, string]> = [
      ['0%', '#ff9848'],
      ['58%', '#ffd45f'],
      ['72%', '#58ef9d'],
      ['100%', '#ff5c5c'],
    ];
    for (const [offset, color] of stops) {
      const s = document.createElementNS(SVG_NS, 'stop');
      s.setAttribute('offset', offset);
      s.setAttribute('stop-color', color);
      grad.appendChild(s);
    }
    defs.appendChild(grad);
    svg.appendChild(defs);

    // Track background
    const track = document.createElementNS(SVG_NS, 'path');
    track.setAttribute('d', describeArc(this.cx, this.cy, this.r, this.startDeg, this.endDeg));
    track.setAttribute('fill', 'none');
    track.setAttribute('stroke', 'rgba(18, 12, 26, 0.58)');
    track.setAttribute('stroke-width', '16');
    track.setAttribute('stroke-linecap', 'round');
    svg.appendChild(track);

    const innerBorder = document.createElementNS(SVG_NS, 'path');
    innerBorder.setAttribute('d', describeArc(this.cx, this.cy, this.r, this.startDeg, this.endDeg));
    innerBorder.setAttribute('fill', 'none');
    innerBorder.setAttribute('stroke', 'rgba(255, 224, 185, 0.22)');
    innerBorder.setAttribute('stroke-width', '10');
    innerBorder.setAttribute('stroke-linecap', 'round');
    svg.appendChild(innerBorder);

    // Sweet spot band highlight (Mouse / Space power mode)
    const sLow = this.powerToDeg(SWEET_SPOT_POWER - SWEET_SPOT_HALF_WIDTH);
    const sHigh = this.powerToDeg(SWEET_SPOT_POWER + SWEET_SPOT_HALF_WIDTH);
    this.sweetBand = document.createElementNS(SVG_NS, 'path');
    this.sweetBand.setAttribute('d', describeArc(this.cx, this.cy, this.r, sLow, sHigh));
    this.sweetBand.setAttribute('fill', 'none');
    this.sweetBand.setAttribute('stroke', 'rgba(92, 244, 160, 0.85)');
    this.sweetBand.setAttribute('stroke-width', '14');
    this.sweetBand.setAttribute('stroke-linecap', 'butt');
    svg.appendChild(this.sweetBand);

    // Top target band (Webcam Form Readiness mode: 78%..100%)
    const fLow = this.normToDeg(0.78);
    const fHigh = this.normToDeg(1.0);
    this.formBand = document.createElementNS(SVG_NS, 'path');
    this.formBand.setAttribute('d', describeArc(this.cx, this.cy, this.r, fLow, fHigh));
    this.formBand.setAttribute('fill', 'none');
    this.formBand.setAttribute('stroke', 'rgba(92, 244, 160, 0.88)');
    this.formBand.setAttribute('stroke-width', '14');
    this.formBand.setAttribute('stroke-linecap', 'round');
    this.formBand.style.display = 'none';
    svg.appendChild(this.formBand);

    // Active fill arc
    this.fillPath = document.createElementNS(SVG_NS, 'path');
    this.fillPath.setAttribute('fill', 'none');
    this.fillPath.setAttribute('stroke', 'url(#powerArcGrad)');
    this.fillPath.setAttribute('stroke-width', '8');
    this.fillPath.setAttribute('stroke-linecap', 'round');
    svg.appendChild(this.fillPath);

    // Sweet spot target tick
    const tickDeg = this.powerToDeg(SWEET_SPOT_POWER);
    const tickIn = polarToCartesian(this.cx, this.cy, this.r - 11, tickDeg);
    const tickOut = polarToCartesian(this.cx, this.cy, this.r + 11, tickDeg);
    this.sweetTick = document.createElementNS(SVG_NS, 'line');
    this.sweetTick.setAttribute('x1', tickIn.x.toFixed(2));
    this.sweetTick.setAttribute('y1', tickIn.y.toFixed(2));
    this.sweetTick.setAttribute('x2', tickOut.x.toFixed(2));
    this.sweetTick.setAttribute('y2', tickOut.y.toFixed(2));
    this.sweetTick.setAttribute('stroke', '#eafff3');
    this.sweetTick.setAttribute('stroke-width', '2.5');
    this.sweetTick.setAttribute('stroke-linecap', 'round');
    svg.appendChild(this.sweetTick);

    // Live power knob
    this.marker = document.createElementNS(SVG_NS, 'circle');
    this.marker.setAttribute('r', '7');
    this.marker.setAttribute('fill', '#fff8ee');
    this.marker.setAttribute('stroke', '#1c1224');
    this.marker.setAttribute('stroke-width', '2');
    svg.appendChild(this.marker);

    // Mini horizontal aim bar right beneath top of arc
    const aimTrack = document.createElementNS(SVG_NS, 'line');
    aimTrack.setAttribute('x1', '36');
    aimTrack.setAttribute('y1', '14');
    aimTrack.setAttribute('x2', '104');
    aimTrack.setAttribute('y2', '14');
    aimTrack.setAttribute('stroke', 'rgba(255, 224, 185, 0.28)');
    aimTrack.setAttribute('stroke-width', '4');
    aimTrack.setAttribute('stroke-linecap', 'round');
    svg.appendChild(aimTrack);

    const aimCenter = document.createElementNS(SVG_NS, 'line');
    aimCenter.setAttribute('x1', '70');
    aimCenter.setAttribute('y1', '9');
    aimCenter.setAttribute('x2', '70');
    aimCenter.setAttribute('y2', '19');
    aimCenter.setAttribute('stroke', 'rgba(92, 244, 160, 0.85)');
    aimCenter.setAttribute('stroke-width', '2');
    svg.appendChild(aimCenter);

    this.aimPip = document.createElementNS(SVG_NS, 'circle');
    this.aimPip.setAttribute('cx', '70');
    this.aimPip.setAttribute('cy', '14');
    this.aimPip.setAttribute('r', '4.5');
    this.aimPip.setAttribute('fill', '#ffd470');
    svg.appendChild(this.aimPip);

    this.modeLabel = document.createElement('div');
    this.modeLabel.className = 'power-arc-readout';
    this.modeLabel.textContent = 'ARC POWER';

    this.pctLabel = document.createElement('div');
    this.pctLabel.className = 'power-arc-pct';
    this.pctLabel.textContent = '18%';

    this.element.appendChild(svg);
    this.element.appendChild(this.pctLabel);
    this.element.appendChild(this.modeLabel);
  }

  private normToDeg(tRaw: number): number {
    const t = Math.max(0, Math.min(1, tRaw));
    return this.startDeg + (this.endDeg - this.startDeg) * t;
  }

  private powerToDeg(power: number): number {
    const t = (power - MIN_CHARGE_POWER) / (MAX_CHARGE_POWER - MIN_CHARGE_POWER);
    return this.normToDeg(t);
  }

  public update(state: GameState, input: ShotInputState): void {
    const isAiming = state === 'AIMING';
    const isFormMode =
      input.sourceName === 'WEBCAM' && typeof input.formReadiness01 === 'number';
    this.element.classList.toggle('aiming', isAiming);

    this.sweetBand.style.display = isFormMode ? 'none' : '';
    this.sweetTick.style.display = isFormMode ? 'none' : '';
    this.formBand.style.display = isFormMode ? '' : 'none';
    this.modeLabel.textContent = isFormMode ? 'FORM' : 'ARC POWER';

    const value01 = isFormMode ? input.formReadiness01! : input.chargePower01;
    const deg = isFormMode ? this.normToDeg(value01) : this.powerToDeg(value01);
    this.fillPath.setAttribute('d', describeArc(this.cx, this.cy, this.r, this.startDeg, deg));

    const knob = polarToCartesian(this.cx, this.cy, this.r, deg);
    this.marker.setAttribute('cx', knob.x.toFixed(2));
    this.marker.setAttribute('cy', knob.y.toFixed(2));

    const inSweet = isFormMode
      ? value01 >= 0.78
      : Math.abs(value01 - SWEET_SPOT_POWER) <= SWEET_SPOT_HALF_WIDTH;
    this.marker.setAttribute('fill', inSweet ? '#7effb2' : '#fff8ee');
    this.pctLabel.classList.toggle('sweet', inSweet && (isAiming || isFormMode));
    this.pctLabel.textContent = `${Math.round(value01 * 100)}%`;

    const aimX = 70 + input.aimHorizontalOffset * 32;
    this.aimPip.setAttribute('cx', aimX.toFixed(2));
    this.aimPip.setAttribute(
      'fill',
      Math.abs(input.aimHorizontalOffset) < 0.09 ? '#7effb2' : '#ffd470',
    );
  }
}
