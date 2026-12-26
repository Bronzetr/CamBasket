import fs from 'node:fs';
import path from 'node:path';

const OUT_ROOT = path.resolve('public/assets/polyhaven');

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'WebcamBasketball-Dev/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function downloadFile(url, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': 'WebcamBasketball-Dev/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const arr = await res.arrayBuffer();
  const buf = Buffer.from(arr);
  if (buf.length === 0) throw new Error(`Empty download for ${url}`);
  fs.writeFileSync(destPath, buf);
  console.log(`  saved ${path.relative(process.cwd(), destPath)} (${(buf.length / 1024).toFixed(0)} KB)`);
}

async function downloadPbr(label, candidates, resOrder, folderName) {
  const dir = path.join(OUT_ROOT, folderName);
  for (const id of candidates) {
    try {
      console.log(`\nTrying ${label}: ${id}`);
      const files = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const pick = (key) => {
        const entry = files[key];
        if (!entry) return null;
        for (const r of resOrder) {
          if (entry[r]?.jpg?.url) return { url: entry[r].jpg.url, ext: 'jpg' };
          if (entry[r]?.png?.url) return { url: entry[r].png.url, ext: 'png' };
        }
        return null;
      };

      const diff = pick('Diffuse') || pick('albedo') || pick('col');
      const nor = pick('nor_gl') || pick('Normal');
      const rough = pick('Rough') || pick('roughness') || pick('arm');

      if (!diff || !nor || !rough) {
        console.log(`  incomplete maps for ${id} (diff=${!!diff}, nor=${!!nor}, rough=${!!rough})`);
        continue;
      }

      await downloadFile(diff.url, path.join(dir, `diff.${diff.ext}`));
      await downloadFile(nor.url, path.join(dir, `nor_gl.${nor.ext}`));
      await downloadFile(rough.url, path.join(dir, `rough.${rough.ext}`));
      return { id, ext: { diff: diff.ext, nor: nor.ext, rough: rough.ext } };
    } catch (err) {
      console.log(`  failed ${id}: ${err.message}`);
    }
  }
  throw new Error(`Could not download any candidate PBR set for ${label}`);
}

async function downloadGltfModel(label, candidates, folderName) {
  const dir = path.join(OUT_ROOT, 'models', folderName);
  for (const id of candidates) {
    try {
      console.log(`\nTrying glTF Model ${label}: ${id}`);
      const files = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const gltfEntry = files.gltf?.['1k']?.gltf || files.gltf?.['2k']?.gltf;
      if (!gltfEntry?.url) {
        console.log(`  no gltf 1k/2k url for ${id}`);
        continue;
      }
      // Clean folder before saving
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });

      const gltfDest = path.join(dir, 'lamp.gltf');
      await downloadFile(gltfEntry.url, gltfDest);

      const includes = gltfEntry.include || {};
      for (const [relPath, meta] of Object.entries(includes)) {
        if (!meta?.url) continue;
        await downloadFile(meta.url, path.join(dir, relPath));
      }

      return { id, includeCount: Object.keys(includes).length };
    } catch (err) {
      console.log(`  failed ${id}: ${err.message}`);
    }
  }
  throw new Error(`Could not download any glTF model for ${label}`);
}

const manifest = {};

manifest.street_lamp = await downloadGltfModel(
  'Street Lamp',
  ['street_lamp_01', 'street_lamp_02'],
  'street_lamp',
);

manifest.sand = await downloadPbr(
  'Sand',
  ['coast_sand_01', 'beach_sand', 'aerial_beach_01', 'sand_01', 'dry_ground_01'],
  ['1k', '2k'],
  'sand',
);

manifest.painted_wood = await downloadPbr(
  'Painted Wood',
  ['blue_painted_planks', 'painted_wooden_siding', 'painted_planks_01', 'weathered_brown_planks', 'wood_planks_grey'],
  ['1k', '2k'],
  'painted_wood',
);

manifest.corrugated = await downloadPbr(
  'Corrugated Metal',
  ['corrugated_iron', 'corrugated_iron_02', 'corrugated_iron_03', 'roof_07', 'rusty_metal_02'],
  ['1k', '2k'],
  'corrugated',
);

manifest.palm_bark = await downloadPbr(
  'Palm Bark',
  ['palm_tree_bark', 'bark_brown_02', 'bark_brown_01', 'tree_bark_01'],
  ['1k', '2k'],
  'palm_bark',
);

fs.writeFileSync(path.join(OUT_ROOT, 'coastal-manifest.json'), JSON.stringify(manifest, null, 2));
console.log('\nDONE! Downloaded coastal Poly Haven CC0 manifest:', JSON.stringify(manifest, null, 2));
