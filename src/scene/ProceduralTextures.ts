import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a tangent-space normal map from a grayscale height canvas using a 3x3 Sobel filter.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  wrap = false,
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const outImg = oCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const cx = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const cy = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  oCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.anisotropy = 8;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

export interface BasketballTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createBasketballTextures(): BasketballTextureSet {
  const w = 1024;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  // Rich burnt-orange / terracotta leather base with subtle panel warmth
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#b94816');
  grad.addColorStop(0.28, '#cf591d');
  grad.addColorStop(0.5, '#d66221');
  grad.addColorStop(0.75, '#c8531b');
  grad.addColorStop(1, '#aa4012');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  hCtx.fillStyle = '#5a5a5a';
  hCtx.fillRect(0, 0, w, h);

  // Satin-worn leather roughness (~0.48)
  rCtx.fillStyle = '#7a7a7a';
  rCtx.fillRect(0, 0, w, h);

  const rand = mulberry32(2026);

  // Subtle tonal panel variation & micro scuffs
  for (let i = 0; i < 45; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const rad = 28 + rand() * 75;
    const lighter = rand() > 0.48;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, lighter ? 'rgba(255, 165, 92, 0.09)' : 'rgba(72, 22, 6, 0.11)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();

    const rg = rCtx.createRadialGradient(x, y, 2, x, y, rad);
    rg.addColorStop(0, lighter ? 'rgba(90,90,90,0.22)' : 'rgba(155,155,155,0.22)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Dense uniform pebbled leather bumps (for authentic rim/key specular sparkle!)
  for (let py = 0; py < h; py += 5) {
    const offset = ((py / 5) % 2) * 2.5;
    for (let px = 0; px < w; px += 5) {
      const jx = px + offset + (rand() - 0.5) * 1.4;
      const jy = py + (rand() - 0.5) * 1.4;
      const r = 1.65 + rand() * 0.55;

      const hg = hCtx.createRadialGradient(jx, jy, 0.2, jx, jy, r);
      hg.addColorStop(0, '#eaeaea');
      hg.addColorStop(0.65, '#a8a8a8');
      hg.addColorStop(1, '#4e4e4e');
      hCtx.fillStyle = hg;
      hCtx.beginPath();
      hCtx.arc(jx, jy, r, 0, Math.PI * 2);
      hCtx.fill();

      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 178, 108, 0.08)' : 'rgba(70, 20, 4, 0.1)';
      ctx.beginPath();
      ctx.arc(jx, jy, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Deep molded black rubber NBA seams + embossed bevel
  const drawSeams = (c: CanvasRenderingContext2D, stroke: string, lineW: number) => {
    c.strokeStyle = stroke;
    c.lineWidth = lineW;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w, h / 2);
    c.stroke();

    for (const xPos of [w * 0.25, w * 0.75]) {
      c.beginPath();
      c.moveTo(xPos, 0);
      c.lineTo(xPos, h);
      c.stroke();
    }

    c.beginPath();
    c.ellipse(w * 0.5, h * 0.5, w * 0.14, h * 0.455, 0, 0, Math.PI * 2);
    c.stroke();

    c.beginPath();
    c.ellipse(0, h * 0.5, w * 0.14, h * 0.455, 0, -Math.PI / 2, Math.PI / 2);
    c.stroke();

    c.beginPath();
    c.ellipse(w, h * 0.5, w * 0.14, h * 0.455, 0, Math.PI / 2, Math.PI * 1.5);
    c.stroke();
  };

  // Recessed groove shadow in albedo + deep trench in height map + matte rubber roughness (~0.88)
  drawSeams(ctx, 'rgba(54, 16, 4, 0.6)', 15);
  drawSeams(ctx, '#161314', 9);

  drawSeams(hCtx, '#0c0c0c', 13);
  drawSeams(rCtx, '#e2e2e2', 12);

  // Subtle gold embossed emblem on one panel
  ctx.save();
  ctx.fillStyle = 'rgba(245, 200, 118, 0.72)';
  ctx.font = 'bold 20px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SUNSET PRO', w * 0.5, h * 0.34);
  ctx.font = '600 11px "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(245, 200, 118, 0.55)';
  ctx.fillText('OFFICIAL SIZE 7', w * 0.5, h * 0.385);
  ctx.restore();

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 2.6, true);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  return { map, normalMap, roughnessMap };
}

export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

export function createAsphaltTextures(): AsphaltTextureSet {
  const size = 1024;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const ctx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  // Rich coastal charcoal-slate asphalt base
  ctx.fillStyle = '#33313a';
  ctx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#bebebe';
  rCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(4242);

  // Broad worn glossy traffic patches catching golden sunset sheen
  for (let i = 0; i < 95; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 35 + rand() * 115;
    const lighter = rand() > 0.45;
    const g = ctx.createRadialGradient(x, y, 4, x, y, rad);
    g.addColorStop(0, lighter ? 'rgba(84, 78, 92, 0.16)' : 'rgba(24, 21, 29, 0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();

    const rg = rCtx.createRadialGradient(x, y, 4, x, y, rad);
    rg.addColorStop(0, lighter ? 'rgba(88, 88, 88, 0.34)' : 'rgba(218, 218, 218, 0.28)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Fine mineral aggregate grains
  for (let i = 0; i < 65000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = rand() < 0.8 ? 1 : 2;
    const v = Math.floor(34 + rand() * 62);
    const warm = Math.floor(rand() * 10);
    ctx.fillStyle = `rgba(${v + warm}, ${v + 2}, ${v + 7}, 0.6)`;
    ctx.fillRect(x, y, s, s);

    const hv = Math.floor(65 + rand() * 125);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, s, s);
  }

  // Subtle concrete/asphalt expansion joint seams
  ctx.strokeStyle = 'rgba(18, 16, 22, 0.42)';
  ctx.lineWidth = 2;
  hCtx.strokeStyle = '#383838';
  hCtx.lineWidth = 3;
  for (const pos of [size * 0.5]) {
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();

    hCtx.beginPath();
    hCtx.moveTo(pos, 0);
    hCtx.lineTo(pos, size);
    hCtx.moveTo(0, pos);
    hCtx.lineTo(size, pos);
    hCtx.stroke();
  }

  const setupRepeat = (tex: THREE.CanvasTexture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7, 7);
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: setupRepeat(new THREE.CanvasTexture(cCanvas), true),
    roughnessMap: setupRepeat(new THREE.CanvasTexture(rCanvas), false),
    normalMap: setupRepeat(heightCanvasToNormalTexture(hCanvas, 1.3, true), false),
  };
}

/**
 * Two-tone Venice/Rucker inspired streetball court markings with muted terracotta key,
 * coastal teal-slate free-throw circle, and weathered off-white lines.
 */
export function createCourtLinesTexture(): THREE.CanvasTexture {
  const size = 2048;
  const worldSpan = 18; // meters covered by the overlay plane
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  const planeCenterZ = -3.8;
  const toU = (wx: number) => ((wx + worldSpan / 2) / worldSpan) * size;
  const toV = (wz: number) => ((wz - planeCenterZ + worldSpan / 2) / worldSpan) * size;
  const m2px = (m: number) => (m / worldSpan) * size;

  const rimZ = -4.6;
  const baselineZ = rimZ - 1.575;
  const ftLineZ = rimZ + 4.6; // 0.0 (player stands right at free-throw line)
  const courtHalfW = 7.6;
  const keyHalfW = 2.15;

  // Outer painted playing surface tint (deep coastal teal-slate)
  ctx.fillStyle = 'rgba(42, 72, 92, 0.56)';
  ctx.fillRect(toU(-courtHalfW), toV(baselineZ), m2px(courtHalfW * 2), m2px(10.8));

  // Rich muted sunset-terracotta apron outside the 3pt arc feel via key + arc fill
  ctx.fillStyle = 'rgba(186, 74, 46, 0.72)';
  ctx.fillRect(
    toU(-keyHalfW),
    toV(baselineZ),
    m2px(keyHalfW * 2),
    m2px(ftLineZ - baselineZ),
  );

  // Subtle terracotta center restriction circle
  ctx.fillStyle = 'rgba(202, 92, 54, 0.42)';
  ctx.beginPath();
  ctx.arc(toU(0), toV(rimZ), m2px(1.22), 0, Math.PI, false);
  ctx.fill();

  // Deep coastal teal-slate free-throw circle fill
  ctx.fillStyle = 'rgba(44, 78, 102, 0.62)';
  ctx.beginPath();
  ctx.arc(toU(0), toV(ftLineZ), m2px(1.8), 0, Math.PI * 2, false);
  ctx.fill();

  // Crisp weathered off-white markings
  ctx.strokeStyle = 'rgba(255, 245, 232, 0.9)';
  ctx.lineWidth = Math.max(5, m2px(0.068));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Outer boundary
  ctx.strokeRect(toU(-courtHalfW), toV(baselineZ), m2px(courtHalfW * 2), m2px(10.8));

  // Key box
  ctx.strokeRect(
    toU(-keyHalfW),
    toV(baselineZ),
    m2px(keyHalfW * 2),
    m2px(ftLineZ - baselineZ),
  );

  // Lane hash marks
  for (const d of [1.5, 2.5, 3.4, 4.15]) {
    const z = baselineZ + d;
    ctx.beginPath();
    ctx.moveTo(toU(-keyHalfW - 0.28), toV(z));
    ctx.lineTo(toU(-keyHalfW), toV(z));
    ctx.moveTo(toU(keyHalfW), toV(z));
    ctx.lineTo(toU(keyHalfW + 0.28), toV(z));
    ctx.stroke();
  }

  // Free-throw top semicircle (solid facing player)
  ctx.beginPath();
  ctx.arc(toU(0), toV(ftLineZ), m2px(1.8), 0, Math.PI, false);
  ctx.stroke();

  // Free-throw inner semicircle (dashed inside key)
  ctx.save();
  ctx.setLineDash([m2px(0.24), m2px(0.24)]);
  ctx.beginPath();
  ctx.arc(toU(0), toV(ftLineZ), m2px(1.8), Math.PI, Math.PI * 2, false);
  ctx.stroke();
  ctx.restore();

  // Restricted area arc
  ctx.beginPath();
  ctx.arc(toU(0), toV(rimZ), m2px(1.22), 0, Math.PI, false);
  ctx.stroke();

  // Three-point arc
  const threeR = 6.65;
  const cornerX = 6.18;
  const cornerAngle = Math.asin(cornerX / threeR);
  ctx.beginPath();
  ctx.moveTo(toU(-cornerX), toV(baselineZ));
  ctx.lineTo(toU(-cornerX), toV(rimZ + Math.cos(cornerAngle) * threeR));
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(toU(cornerX), toV(baselineZ));
  ctx.lineTo(toU(cornerX), toV(rimZ + Math.cos(cornerAngle) * threeR));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(
    toU(0),
    toV(rimZ),
    m2px(threeR),
    Math.PI / 2 - cornerAngle,
    Math.PI / 2 + cornerAngle,
    false,
  );
  ctx.stroke();

  // Subtle asphalt wear speckles punched out so paint feels genuinely weathered onto court
  const rand = mulberry32(9911);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 0.8 + rand() * 3.8;
    ctx.fillStyle = `rgba(0,0,0,${(0.06 + rand() * 0.14).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createBackboardDecalTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 600;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Diagonal subtle tempered-glass sheen streak
  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255, 224, 186, 0.12)');
  sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.02)');
  sheen.addColorStop(0.55, 'rgba(255, 240, 225, 0.09)');
  sheen.addColorStop(0.62, 'rgba(255, 255, 255, 0.01)');
  sheen.addColorStop(1, 'rgba(130, 165, 225, 0.10)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Outer crisp white regulation border
  ctx.strokeStyle = 'rgba(255, 252, 248, 0.94)';
  ctx.lineWidth = 24;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  // Subtle corner hardware bolts
  ctx.fillStyle = 'rgba(220, 225, 232, 0.85)';
  for (const [bx, by] of [
    [48, 48],
    [w - 48, 48],
    [48, h - 48],
    [w - 48, h - 48],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Official shooter's inner square aligned above rim center
  const sqW = (0.61 / 1.83) * w;
  const sqH = (0.45 / 1.07) * h;
  const sqX = (w - sqW) / 2;
  const sqY = h - 78 - sqH;

  ctx.strokeStyle = 'rgba(255, 252, 248, 0.95)';
  ctx.lineWidth = 18;
  ctx.strokeRect(sqX, sqY, sqW, sqH);

  // Thin crisp orange hairline accent around bottom outer edge
  ctx.strokeStyle = 'rgba(255, 118, 52, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(32, 32, w - 64, h - 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Delicate galvanized steel diamond chain-link fence texture.
 */
export function createChainLinkTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(195, 188, 198, 0.26)';
  ctx.lineWidth = 1.4;
  const step = 16;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 2.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export interface PBRMapPair {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

/**
 * High-detail botanical feathered palm frond texture with central rachis,
 * ~44 pairs of curved tapered leaflets (pinnae), natural alpha cutouts, and Sobel normal map.
 */
export function createPalmFrondTextures(): PBRMapPair {
  const w = 512;
  const h = 1024;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const ctx = cCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const hCanvas = document.createElement('canvas');
  hCanvas.width = w;
  hCanvas.height = h;
  const hCtx = hCanvas.getContext('2d')!;
  hCtx.fillStyle = '#000000';
  hCtx.fillRect(0, 0, w, h);

  const rand = mulberry32(7331);
  const cx = w * 0.5;

  // Draw tapered central rachis stem (bottom y=h -> tip y=28)
  const rachisGrad = ctx.createLinearGradient(0, h, 0, 28);
  rachisGrad.addColorStop(0, '#5a4d2c');
  rachisGrad.addColorStop(0.28, '#4e6334');
  rachisGrad.addColorStop(1, '#68823c');
  ctx.fillStyle = rachisGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 10, h);
  ctx.lineTo(cx - 2.2, 24);
  ctx.lineTo(cx + 2.2, 24);
  ctx.lineTo(cx + 10, h);
  ctx.closePath();
  ctx.fill();

  hCtx.fillStyle = '#f2f2f2';
  hCtx.beginPath();
  hCtx.moveTo(cx - 10, h);
  hCtx.lineTo(cx - 2.2, 24);
  hCtx.lineTo(cx + 2.2, 24);
  hCtx.lineTo(cx + 10, h);
  hCtx.closePath();
  hCtx.fill();

  // ~44 pairs of tapering curved feather leaflets (pinnae)
  const pairs = 44;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1); // 0 = base, 1 = tip
    const yBase = h * (0.94 - t * 0.90);
    const envelope = Math.sin(Math.pow(t, 0.58) * Math.PI);
    const bladeLen = (0.14 + 0.86 * envelope) * (w * 0.48);
    const bladeW = (0.35 + 0.65 * envelope) * 14.5;

    for (const side of [-1, 1]) {
      const jitterLen = 0.88 + rand() * 0.2;
      const jitterPitch = (rand() - 0.5) * 10;
      const len = bladeLen * jitterLen;
      const tipX = cx + side * len;
      const sweepUp = -len * (0.28 + t * 0.42) + jitterPitch;
      const tipY = yBase + sweepUp;
      const midX = cx + side * len * 0.54;
      const midY = yBase + sweepUp * 0.34 - 5;

      // Subtle sunset backlit color shift from deeper base olive to sunlit warm green tips
      const lg = ctx.createLinearGradient(cx, yBase, tipX, tipY);
      const r0 = Math.round(38 + rand() * 14);
      const g0 = Math.round(64 + rand() * 18);
      const b0 = Math.round(28 + rand() * 10);
      lg.addColorStop(0, `rgb(${r0},${g0},${b0})`);
      lg.addColorStop(0.55, `rgb(${r0 + 26},${g0 + 34},${b0 + 8})`);
      lg.addColorStop(1, `rgb(${r0 + 58},${g0 + 52},${b0 + 10})`);

      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(cx, yBase - bladeW * 0.42);
      ctx.quadraticCurveTo(midX, midY - bladeW * 0.58, tipX, tipY);
      ctx.quadraticCurveTo(midX, midY + bladeW * 0.48, cx, yBase + bladeW * 0.42);
      ctx.closePath();
      ctx.fill();

      // Central leaflet vein highlight
      ctx.strokeStyle = 'rgba(138, 162, 74, 0.36)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, yBase);
      ctx.quadraticCurveTo(midX, midY, tipX, tipY);
      ctx.stroke();

      // Height ridge for crisp sunlight specular sheen along each leaflet
      const hg = hCtx.createLinearGradient(cx, yBase - bladeW * 0.4, cx, yBase + bladeW * 0.4);
      hg.addColorStop(0, '#555555');
      hg.addColorStop(0.5, '#d8d8d8');
      hg.addColorStop(1, '#555555');
      hCtx.fillStyle = hg;
      hCtx.beginPath();
      hCtx.moveTo(cx, yBase - bladeW * 0.42);
      hCtx.quadraticCurveTo(midX, midY - bladeW * 0.58, tipX, tipY);
      hCtx.quadraticCurveTo(midX, midY + bladeW * 0.48, cx, yBase + bladeW * 0.42);
      hCtx.closePath();
      hCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 2.2, false);
  return { map, normalMap };
}

/**
 * Repeating ringed California fan/queen palm bark with fibrous bands and dark ring scars.
 */
export function createPalmBarkTextures(): PBRMapPair {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const ctx = cCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  ctx.fillStyle = '#584237';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(8117);

  // Horizontal growth rings
  const ringCount = 14;
  const ringH = size / ringCount;
  for (let i = 0; i < ringCount; i++) {
    const y = i * ringH;
    const rg = ctx.createLinearGradient(0, y, 0, y + ringH);
    rg.addColorStop(0, '#33231d');
    rg.addColorStop(0.18, '#6a5042');
    rg.addColorStop(0.65, '#594235');
    rg.addColorStop(1, '#3b2922');
    ctx.fillStyle = rg;
    ctx.fillRect(0, y, size, ringH + 1);

    const hg = hCtx.createLinearGradient(0, y, 0, y + ringH);
    hg.addColorStop(0, '#2c2c2c');
    hg.addColorStop(0.24, '#c8c8c8');
    hg.addColorStop(0.75, '#7c7c7c');
    hg.addColorStop(1, '#343434');
    hCtx.fillStyle = hg;
    hCtx.fillRect(0, y, size, ringH + 1);
  }

  // Vertical fibrous streaks
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 18 + rand() * 75;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(130, 102, 82, 0.22)' : 'rgba(28, 18, 14, 0.26)';
    ctx.lineWidth = 1 + rand() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 6, y + len);
    ctx.stroke();

    hCtx.strokeStyle = rand() > 0.5 ? 'rgba(210,210,210,0.22)' : 'rgba(40,40,40,0.22)';
    hCtx.lineWidth = 1 + rand() * 1.5;
    hCtx.beginPath();
    hCtx.moveTo(x, y);
    hCtx.lineTo(x + (rand() - 0.5) * 6, y + len);
    hCtx.stroke();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 3);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 2.4, true);
  normalMap.repeat.set(1, 3);
  return { map, normalMap };
}

/**
 * Warm golden-coral Venice Beach sand with wind-blown ripples & mineral grains.
 */
export function createBeachSandTextures(): PBRMapPair {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const ctx = cCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const cImg = ctx.createImageData(size, size);
  const hImg = hCtx.createImageData(size, size);
  const cData = cImg.data;
  const hData = hImg.data;
  const rand = mulberry32(9045);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const ripple =
        Math.sin(v * 6 + Math.sin(u * 2) * 0.65) * 0.5 +
        Math.sin(v * 11 - Math.cos(u * 3) * 0.4) * 0.25;
      const grain = (rand() - 0.5) * 0.36;
      const hVal = Math.max(0, Math.min(1, 0.5 + ripple * 0.22 + grain * 0.28));

      const idx = (y * size + x) * 4;
      const tint = (hVal - 0.5) * 42;
      cData[idx] = Math.max(0, Math.min(255, Math.round(218 + tint + (rand() - 0.5) * 14)));
      cData[idx + 1] = Math.max(0, Math.min(255, Math.round(180 + tint * 0.85 + (rand() - 0.5) * 12)));
      cData[idx + 2] = Math.max(0, Math.min(255, Math.round(136 + tint * 0.65 + (rand() - 0.5) * 10)));
      cData[idx + 3] = 255;

      const hv = Math.round(hVal * 255);
      hData[idx] = hv;
      hData[idx + 1] = hv;
      hData[idx + 2] = hv;
      hData[idx + 3] = 255;
    }
  }

  ctx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(16, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 2.0, true);
  normalMap.repeat.set(16, 4);
  return { map, normalMap };
}

/**
 * Crisp radial soft glow sprite shared by VFX sparks, fire embers, and golden-hour dust motes.
 */
export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 244, 214, 0.85)');
  g.addColorStop(0.62, 'rgba(255, 198, 128, 0.25)');
  g.addColorStop(1, 'rgba(255, 160, 80, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
