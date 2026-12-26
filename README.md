# Sunset Court — Webcam Basketball

Birinci şahıs (FPS) bakış açısıyla Venice Beach gün batımı atmosferinde geçen, gerçek zamanlı **webcam poz takibi** (MediaPipe PoseLandmarker) veya **fare/klavye** ile oynanabilen açık kaynak 3D basketbol demosu.

> Tamamen çevrimdışı (offline-first) paketlenmiş 0 TL açık kaynak ve CC0 varlıklarla çalışır — harici Python, CUDA veya ücretli API gerektirmez.

---

## Öne Çıkan Özellikler

- **Gerçekçi 3D Sahne (Three.js + Poly Haven CC0):** 2K gün batımı HDRI, PBR asfalt/beton/deri/metal/ahşap/kum/palmiye dokuları, animasyonlu GLSL okyanus ve kıyı köpüğü, cankurtaran kulesi, plaj voleybolu sahası, sörf alanı, modern çift kollu LED saha aydınlatmaları, sallanan palmiyeler ve martılar.
- **Gerçek Fizik (Rapier3D WASM):** 16 segmentli içi boş çember halkası, CCD, iki aşamalı skor algılama (`TopTrigger → BottomTrigger`), pota/panya/çember/direk/zemin çarpışma olayları ve yaylı file tepkisi.
- **Webcam Şut Takibi (MediaPipe PoseLandmarker — Offline):**
  - `One-Euro Filter` ile düşük gecikmeli yumuşatma, kol hızı ölçümü, dirsek hizası (`chicken-wing` engeli) ve destek eli kontrolü.
  - **Kişisel Şut Profili Eğitimi:** 8 serbest atış (`FT`) + 8 üçlük (`3PT`) atışı kameradan öğrenip kişisel ortalamana göre `±%22` (ayarlanabilir `±%10..±%40`) tolerans uygular; `localStorage`'a kaydedilir.
- **Birinci Şahıs 3D Eller:** MIT lisanslı WebXR rigged el modelleri üzerinde Forward Kinematics (FK) tutuş ve bırakışta sağ bilek düşüşü (gooseneck).
- **Fiziksel Ses Motoru (Web Audio API):** Hıza duyarlı tok çelik çember darbesi, 3 katmanlı file şaklaması (`SWISH`), cam panya vuruşu, asfalt top sekmesi, direk çınlaması, adım sesleri, Venice Beach dalga/esinti/martı ambiyansı ve sağ üstte açılır ses mikseri (`Swish Test` + `Çember Test`).

---

## Hızlı Başlangıç

### Gereksinimler
- **Node.js 18+** (önerilen: Node 20 LTS) ve `npm`
- Webcam testi için modern bir tarayıcı (Chrome / Edge / Firefox) ve isteğe bağlı kamera

### Kurulum ve Çalıştırma

```bash
git clone <REPO_URL>
cd Basketball
npm install
npm run dev
```

Tarayıcıda **`http://localhost:5173/`** adresini aç.

### Üretim Derlemesi

```bash
npm run build
npm run preview
```

Çıktı `dist/` klasörüne üretilir (`base: './'`).

---

## Kontroller

| Tuş / Eylem | İşlev |
| --- | --- |
| `WASD` / Ok Tuşları | Saha içinde hareket |
| `1` – `6` | Şut pozisyonlarına yumuşak geçiş (`1 FT`, `2 L-Corner`, `3 L-Wing`, `4 Top 3PT`, `5 R-Wing`, `6 R-Corner`) |
| Sol Tık / `Space` (basılı tut + bırak) | Fare/klavye yedek şut kontrolü |
| `KAMERA AÇ` | Webcam şut takibini aç / kapat |
| `Eğit` (PIP üzerinde) | `8 FT + 8 3PT` kişisel şut profili eğitimi |
| `Kalibre` (PIP üzerinde) | Sağ/sol el, hassasiyet, kamera seçimi ve tolerans ayarı |
| `Tab` | Webcam PIP penceresini gizle / göster |
| `R` | Seriyi / pozisyonu sıfırla |
| `M` | Sesi kapat / aç |

---

## Proje Mimarisi

```text
├── .github/workflows/
│   └── deploy-pages.yml      # GitHub Pages otomatik HTTPS yayın akışı
├── public/
│   ├── assets/polyhaven/     # Yerel CC0 HDRI ve PBR dokular
│   ├── mediapipe/            # Offline MediaPipe WASM + PoseLandmarker modeli
│   └── models/hands/         # MIT WebXR 25-kemikli el GLB modelleri
├── scripts/
│   ├── fetch-polyhaven.mjs        # Poly Haven temel varlık indirme betiği
│   ├── fetch-coastal-assets.mjs   # Sahil/kum/palmiye varlık indirme betiği
│   ├── verify-physics.mjs         # Rapier3D çember & skor doğrulama
│   ├── verify-gesture.mjs         # Şut formu & kişisel profil testleri (24 test)
│   └── verify-glb-fk.mjs          # 3D el tutuş mesafesi (FK) denetimi
├── src/
│   ├── audio/                # Web Audio API fiziksel SFX + sahil ambiyansı
│   ├── core/                 # Sabitler (saha/pota ölçüleri) ve ortak tipler
│   ├── gameplay/             # GameManager ve oyuncu hareket kontrolü
│   ├── input/                # HybridInputSource, MouseFallback, MediaPipeShotInput
│   ├── physics/              # PhysicsWorld (Rapier3D), BallisticShotMapper, HoopScoreDetector
│   ├── scene/                # Saha, pota, plaj/okyanus, yan dekorlar, VFX, eller, HDRI
│   ├── ui/                   # HUD, PowerArcMeter, WebcamPIP, Kalibrasyon ve Eğitim arayüzü
│   └── vision/               # PoseTracker, OneEuroFilter, ShotGestureDetector, PersonalShotProfile
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## Doğrulama Scriptleri

Değişiklik yaptıktan sonra çekirdek sistemleri hızlıca doğrulamak için:

```bash
npm run typecheck        # TypeScript tip kontrolü
npm run verify:physics   # Tüm noktalardan Rapier3D SWISH / false-positive testleri
npm run verify:gesture   # 24 şut formu, kişisel profil ve uçtan uca fizik kanıtı
npm run verify:hands     # GLB el kemiklerinin top yüzeyiyle mesafe (FK) denetimi
npm run build            # Tip kontrolü + üretim Vite derlemesi
```

---

## GitHub Pages ile Canlı HTTPS Yayın (2 Tık)

Canlı tarayıcıda **Webcam erişimi için HTTPS zorunludur**. Bu repoda hazır GitHub Pages akışı (`.github/workflows/deploy-pages.yml`) bulunur:

1. Repoda **Settings → Pages → Build and deployment → Source** kısmından **`GitHub Actions`** seç.
2. `main` veya `master` dalına `push` yaptığında (veya **Actions** sekmesinden elle çalıştırdığında) oyun otomatik derlenir ve `https://<kullanici>.github.io/<repo>/` adresinde yayınlanır.

---

## Lisans ve Teşekkürler

- **Three.js** (MIT)
- **Rapier3D** (`@dimforge/rapier3d-compat`, Apache-2.0)
- **MediaPipe Tasks Vision** (`@mediapipe/tasks-vision`, Apache-2.0)
- **WebXR Input Profiles Hand Models** (MIT)
- **Poly Haven** — Gün batımı HDRI ve PBR dokular (CC0)
