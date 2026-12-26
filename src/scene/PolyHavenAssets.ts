import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export interface PbrTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface PolyHavenAssetBundle {
  hdri: THREE.DataTexture;
  asphalt: PbrTextureSet;
  concrete: PbrTextureSet;
  leather: PbrTextureSet;
  metal: PbrTextureSet;
  wood: PbrTextureSet;
  sand: PbrTextureSet;
  paintedWood: PbrTextureSet;
  corrugated: PbrTextureSet;
  palmBark: PbrTextureSet;
}

function configureTexture(
  tex: THREE.Texture,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function loadPbrSet(
  loader: THREE.TextureLoader,
  folder: string,
  repeatX: number,
  repeatY: number,
): Promise<PbrTextureSet> {
  return Promise.all([
    loader.loadAsync(`./assets/polyhaven/${folder}/diff.jpg`),
    loader.loadAsync(`./assets/polyhaven/${folder}/nor_gl.jpg`),
    loader.loadAsync(`./assets/polyhaven/${folder}/rough.jpg`),
  ]).then(([diff, nor, rough]) => ({
    map: configureTexture(diff, true, repeatX, repeatY),
    normalMap: configureTexture(nor, false, repeatX, repeatY),
    roughnessMap: configureTexture(rough, false, repeatX, repeatY),
  }));
}

export async function loadPolyHavenAssets(): Promise<PolyHavenAssetBundle> {
  const rgbeLoader = new RGBELoader();
  const texLoader = new THREE.TextureLoader();

  const [
    hdri,
    asphalt,
    concrete,
    leather,
    metal,
    wood,
    sand,
    paintedWood,
    corrugated,
    palmBark,
  ] = await Promise.all([
    rgbeLoader.loadAsync('./assets/polyhaven/hdri/sunset_2k.hdr'),
    loadPbrSet(texLoader, 'asphalt', 6, 6),
    loadPbrSet(texLoader, 'concrete', 4, 2),
    loadPbrSet(texLoader, 'leather', 2, 1),
    loadPbrSet(texLoader, 'metal', 2, 2),
    loadPbrSet(texLoader, 'wood', 2, 1),
    loadPbrSet(texLoader, 'sand', 18, 4),
    loadPbrSet(texLoader, 'painted_wood', 2, 2),
    loadPbrSet(texLoader, 'corrugated', 2, 2),
    loadPbrSet(texLoader, 'palm_bark', 1, 3),
  ]);

  hdri.mapping = THREE.EquirectangularReflectionMapping;

  return {
    hdri,
    asphalt,
    concrete,
    leather,
    metal,
    wood,
    sand,
    paintedWood,
    corrugated,
    palmBark,
  };
}

/**
 * Generates a hybrid photoreal basketball texture set combining the real
 * photoscanned Poly Haven leather grain (`brown_leather`) tinted to regulation
 * burnt-orange with crisp recessed matte black NBA rubber seams and subtle
 * gold embossing.
 */
export function createPhotorealBasketballTextures(leather: PbrTextureSet): PbrTextureSet {
  const w = 1024;
  const h = 512;

  const drawSeams = (ctx: CanvasRenderingContext2D, color: string, lineW: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    for (const xPos of [w * 0.25, w * 0.75]) {
      ctx.beginPath();
      ctx.moveTo(xPos, 0);
      ctx.lineTo(xPos, h);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.5, w * 0.14, h * 0.455, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, h * 0.5, w * 0.14, h * 0.455, 0, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(w, h * 0.5, w * 0.14, h * 0.455, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
  };

  // --- Albedo map (real leather grain tinted warm basketball orange) ---
  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const ctx = cCanvas.getContext('2d')!;

  const diffImg = leather.map.image as HTMLImageElement | undefined;
  if (diffImg && diffImg.width > 0) {
    // Tile 2x1 so grain density feels realistic on a Size 7 basketball
    ctx.drawImage(diffImg, 0, 0, w / 2, h);
    ctx.drawImage(diffImg, w / 2, 0, w / 2, h);
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = '#d45a1a';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(255, 195, 145, 0.92)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(135, 52, 12, 0.42)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.fillStyle = '#c8551b';
    ctx.fillRect(0, 0, w, h);
  }

  // Deep recessed seam shading + crisp matte black rubber channels
  drawSeams(ctx, 'rgba(42, 14, 4, 0.65)', 14);
  drawSeams(ctx, '#141213', 8.5);

  // Subtle gold embossed brand stamp
  ctx.save();
  ctx.fillStyle = 'rgba(244, 200, 118, 0.72)';
  ctx.font = 'bold 18px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SUNSET PRO', w * 0.5, h * 0.34);
  ctx.font = '600 10px "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(244, 200, 118, 0.56)';
  ctx.fillText('OFFICIAL SIZE 7', w * 0.5, h * 0.382);
  ctx.restore();

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  // --- Normal map (real Poly Haven leather normal + recessed seam groove) ---
  const nCanvas = document.createElement('canvas');
  nCanvas.width = w;
  nCanvas.height = h;
  const nCtx = nCanvas.getContext('2d')!;
  const norImg = leather.normalMap.image as HTMLImageElement | undefined;
  if (norImg && norImg.width > 0) {
    nCtx.drawImage(norImg, 0, 0, w / 2, h);
    nCtx.drawImage(norImg, w / 2, 0, w / 2, h);
  } else {
    nCtx.fillStyle = '#8080ff';
    nCtx.fillRect(0, 0, w, h);
  }
  // Flatten seam interior normals slightly so rubber channel looks molded in
  drawSeams(nCtx, 'rgba(128, 128, 255, 0.78)', 9);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = 8;

  // --- Roughness map (real Poly Haven leather roughness + matte rubber seams) ---
  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;
  const roughImg = leather.roughnessMap.image as HTMLImageElement | undefined;
  if (roughImg && roughImg.width > 0) {
    rCtx.drawImage(roughImg, 0, 0, w / 2, h);
    rCtx.drawImage(roughImg, w / 2, 0, w / 2, h);
  } else {
    rCtx.fillStyle = '#8e8e8e';
    rCtx.fillRect(0, 0, w, h);
  }
  drawSeams(rCtx, '#e8e8e8', 11);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = 4;

  return { map, normalMap, roughnessMap };
}
