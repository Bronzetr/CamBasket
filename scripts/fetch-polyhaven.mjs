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
  fs.writeFileSync(destPath, buf);
  console.log(`  saved ${path.relative(process.cwd(), destPath)} (${(buf.length / 1024).toFixed(0)} KB)`);
}

async function downloadHdri(candidates, destPath) {
  for (const id of candidates) {
    try {
      console.log(`\nTrying HDRI: ${id}`);
      const files = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const hdr = files.hdri?.['2k']?.hdr || files.hdri?.['4k']?.hdr || files.hdri?.['1k']?.hdr;
      if (!hdr?.url) {
        console.log(`  no hdr url for ${id}`);
        continue;
      }
      await downloadFile(hdr.url, destPath);
      return id;
    } catch (err) {
      console.log(`  failed ${id}: ${err.message}`);
    }
  }
  throw new Error('Could not download any candidate HDRI');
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
      return id;
    } catch (err) {
      console.log(`  failed ${id}: ${err.message}`);
    }
  }
  throw new Error(`Could not download any candidate PBR set for ${label}`);
}

const used = {};
used.hdri = await downloadHdri(
  ['belfast_sunset_puresky', 'industrial_sunset_02_puresky', 'venice_sunset'],
  path.join(OUT_ROOT, 'hdri', 'sunset_2k.hdr'),
);
used.asphalt = await downloadPbr(
  'Asphalt',
  ['asphalt_02', 'asphalt_04', 'asphalt_pit_lane'],
  ['2k', '1k'],
  'asphalt',
);
used.concrete = await downloadPbr(
  'Concrete',
  ['concrete_floor_02', 'concrete_layers_02', 'worn_concrete'],
  ['1k', '2k'],
  'concrete',
);
used.leather = await downloadPbr(
  'Leather',
  ['leather_red_02', 'brown_leather', 'leather_white'],
  ['2k', '1k'],
  'leather',
);
used.metal = await downloadPbr(
  'Metal',
  ['metal_plate', 'painted_metal_shutter', 'rusty_metal_02'],
  ['1k', '2k'],
  'metal',
);
used.wood = await downloadPbr(
  'Wood',
  ['wood_planks', 'dark_wood', 'bark_brown_02'],
  ['1k', '2k'],
  'wood',
);

fs.writeFileSync(path.join(OUT_ROOT, 'manifest.json'), JSON.stringify(used, null, 2));
console.log('\nDONE! Downloaded Poly Haven CC0 manifest:', used);
