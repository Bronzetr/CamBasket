import './style.css';
import { CourtAudioManager } from './audio/CourtAudioManager';
import { GameManager } from './gameplay/GameManager';
import { PlayerMovementController } from './gameplay/PlayerMovementController';
import { HybridInputSource } from './input/HybridInputSource';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { BasketballVisual } from './scene/BasketballVisual';
import { buildCourtEnvironment } from './scene/CourtBuilder';
import { CourtVFX } from './scene/CourtVFX';
import { FirstPersonHands } from './scene/FirstPersonHands';
import { HoopAssembly } from './scene/HoopBuilder';
import { loadPolyHavenAssets } from './scene/PolyHavenAssets';
import { SpotMarkers } from './scene/SpotMarkers';
import { SunsetEnvironment } from './scene/SunsetEnvironment';
import { CalibrationPanel } from './ui/CalibrationPanel';
import { HUDController } from './ui/HUDController';
import { ShotTrainingOverlay } from './ui/ShotTrainingOverlay';
import { WebcamPipView } from './ui/WebcamPipView';
import {
  clearPersonalProfile,
  loadPersonalProfile,
  savePersonalProfile,
} from './vision/PersonalShotProfile';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLDivElement;

  const loading = document.createElement('div');
  loading.className = 'loading-screen';
  loading.innerHTML =
    '<div class="loading-title">Sunset Court</div>' +
    '<div class="loading-sub">Loading 2K Poly Haven sunset HDRI &amp; PBR textures…</div>' +
    '<div class="loading-bar"><div class="loading-bar-fill"></div></div>';
  document.body.appendChild(loading);

  const [physics, hands, assets] = await Promise.all([
    PhysicsWorld.create(),
    FirstPersonHands.create(),
    loadPolyHavenAssets(),
  ]);
  const env = new SunsetEnvironment(canvas, assets.hdri);

  const court = buildCourtEnvironment(assets, env.sunDirection);
  env.scene.add(court.group);

  const hoop = new HoopAssembly(assets);
  env.scene.add(hoop.group);

  const spotMarkers = new SpotMarkers();
  env.scene.add(spotMarkers.group);

  const ballVisual = new BasketballVisual(assets);
  env.scene.add(ballVisual.mesh);
  env.scene.add(ballVisual.trail);

  const vfx = new CourtVFX();
  env.scene.add(vfx.group);

  env.camera.add(hands.group);
  env.scene.add(env.camera);

  const input = new HybridInputSource(canvas);
  const movement = new PlayerMovementController();
  const audio = new CourtAudioManager();

  let gameManager: GameManager | null = null;
  let hud: HUDController | null = null;
  let pipView: WebcamPipView | null = null;
  let calPanel: CalibrationPanel | null = null;
  let trainingOverlay: ShotTrainingOverlay | null = null;
  let hasPromptedCal = false;
  let tolerancePctDraft = 0.22;

  // Restore saved personal shot profile (if any) on startup
  const savedProfile = loadPersonalProfile();
  if (savedProfile) {
    tolerancePctDraft = savedProfile.tolerancePct;
    input.webcam.setPersonalProfile(savedProfile);
  }

  const stopWebcam = async () => {
    input.webcam.setRecordingMode(false);
    trainingOverlay?.close();
    await input.setInputMode('mouse');
    pipView?.setActive(false);
    calPanel?.close();
    hud?.showNotice('Fare / Space kontrolüne geçildi.', false, 2400);
  };

  const startTraining = async () => {
    if (input.getMode() !== 'webcam') {
      hud?.setWebcamBusy(true);
      const res = await input.setInputMode('webcam');
      hud?.setWebcamBusy(false);
      if (!res.ok) {
        pipView?.setActive(false);
        hud?.showNotice(res.error ?? 'Webcam açılamadı.', true, 5200);
        return;
      }
      pipView?.setActive(true);
    }
    calPanel?.close();
    input.webcam.setRecordingMode(true);
    trainingOverlay?.start();
  };

  const toggleWebcam = async () => {
    if (input.getMode() === 'webcam') {
      await stopWebcam();
      return;
    }

    hud?.setWebcamBusy(true);
    const res = await input.setInputMode('webcam');
    hud?.setWebcamBusy(false);

    if (!res.ok) {
      pipView?.setActive(false);
      hud?.showNotice(res.error ?? 'Webcam açılamadı.', true, 5200);
      return;
    }

    pipView?.setActive(true);
    hud?.showNotice('Webcam aktif! Kolunu kaldır ve bileğini kırp.', false, 3400);
    if (!hasPromptedCal) {
      hasPromptedCal = true;
      void calPanel?.open();
    }
  };

  input.setOnAutoFallback((reason) => {
    input.webcam.setRecordingMode(false);
    trainingOverlay?.close();
    pipView?.setActive(false);
    calPanel?.close();
    hud?.showNotice(reason, true, 5200);
  });

  input.webcam.setOnTrainingSample((sample) => {
    audio.playUiClick('record');
    trainingOverlay?.recordSample(sample);
  });

  hud = new HUDController(hudRoot, {
    onModeChange: (mode) => gameManager?.setMode(mode),
    onReset: () => gameManager?.restart(),
    onSelectSpot: (spotId) => gameManager?.selectSpot(spotId),
    onToggleWebcam: () => void toggleWebcam(),
    initialAudio: audio.getSettings(),
    onToggleMute: () => audio.toggleMute(),
    onSfxVolumeChange: (v) => audio.setSfxVolume(v),
    onAmbientVolumeChange: (v) => audio.setAmbientVolume(v),
    onPreviewSound: () => {
      audio.unlock();
      audio.playSwish(true);
    },
    onPreviewRim: () => {
      audio.unlock();
      audio.playRimHit(6.5, 0);
    },
    onUiClick: (variant) => audio.playUiClick(variant ?? 'soft'),
  });

  trainingOverlay = new ShotTrainingOverlay({
    getHandedness: () => input.webcam.getSettings().handedness,
    getTolerancePct: () => tolerancePctDraft,
    onSelectSpot: (spotId) => gameManager?.selectSpot(spotId),
    onComplete: (profile) => {
      savePersonalProfile(profile);
      input.webcam.setPersonalProfile(profile);
      input.webcam.setRecordingMode(false);
      const tolPct = Math.round(profile.tolerancePct * 100);
      hud?.showNotice(`Kişisel şut profilin aktif! (±%${tolPct} tolerans)`, false, 4200);
    },
    onCancel: () => {
      input.webcam.setRecordingMode(false);
      hud?.showNotice('Şut eğitimi iptal edildi.', false, 2400);
    },
  });
  hudRoot.appendChild(trainingOverlay.element);

  pipView = new WebcamPipView({
    onStartTraining: () => void startTraining(),
    onOpenCalibration: () => void calPanel?.open(),
    onStopWebcam: () => void stopWebcam(),
  });
  hudRoot.appendChild(pipView.element);
  hudRoot.appendChild(pipView.showChip);

  calPanel = new CalibrationPanel({
    getSettings: () => input.webcam.getSettings(),
    onUpdateSettings: (partial) => input.webcam.updateSettings(partial),
    onSampleWristRelY: () => input.webcam.sampleWristRelY(),
    listCameras: () => input.webcam.listCameras(),
    getActiveDeviceId: () => input.webcam.getActiveDeviceId(),
    onSelectCamera: async (deviceId) => {
      if (input.getMode() !== 'webcam') return;
      hud?.setWebcamBusy(true);
      const res = await input.setInputMode('webcam', deviceId);
      hud?.setWebcamBusy(false);
      if (!res.ok) {
        pipView?.setActive(false);
        hud?.showNotice(res.error ?? 'Kamera değiştirilemedi.', true, 5000);
      }
    },
    getPersonalProfile: () => input.webcam.getPersonalProfile(),
    onStartTraining: () => void startTraining(),
    onClearPersonalProfile: () => {
      clearPersonalProfile();
      input.webcam.setPersonalProfile(null);
      hud?.showNotice('Kişisel profil silindi — varsayılan moda dönüldü.', false, 3000);
    },
    onUpdateTolerancePct: (tol) => {
      tolerancePctDraft = tol;
      input.webcam.setTolerancePct(tol);
      const updated = input.webcam.getPersonalProfile();
      if (updated) {
        savePersonalProfile(updated);
      }
    },
  });
  hudRoot.appendChild(calPanel.element);

  gameManager = new GameManager(
    env,
    physics,
    hoop,
    ballVisual,
    hands,
    input,
    movement,
    spotMarkers,
    vfx,
    (snap) => {
      hud?.update(snap);
    },
    audio,
  );

  (window as unknown as Record<string, unknown>).__BASKETBALL_DEBUG__ = {
    getState: () => gameManager?.getState(),
    getInputMode: () => input.getMode(),
    getAudioState: () => audio.getDebugState(),
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' && !e.repeat && !calPanel?.openState && !trainingOverlay?.isActive) {
      gameManager?.restart();
    } else if (e.code === 'KeyM' && !e.repeat) {
      const muted = audio.toggleMute();
      hud?.syncAudioMuted(muted);
    } else if (e.code === 'Tab' && input.getMode() === 'webcam') {
      e.preventDefault();
      pipView?.toggleVisible();
    }
  });

  env.render();
  requestAnimationFrame(() => {
    loading.classList.add('fade-out');
    setTimeout(() => loading.remove(), 500);
  });

  let prevTime = performance.now();
  let elapsedS = 0;
  const animate = (now: number) => {
    const dt = Math.min((now - prevTime) / 1000, 0.05);
    prevTime = now;
    elapsedS += dt;

    env.update(dt);
    court.update(dt, elapsedS);
    gameManager?.update(dt);

    if (input.getMode() === 'webcam') {
      pipView?.render(
        input.webcam.getVideoElement(),
        input.webcam.getLatestLandmarks(),
        input.webcam.getLatestGesture(),
        input.webcam.getSettings().handedness,
      );
      calPanel?.tick();
    }

    env.render();
    requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Failed to initialize Sunset Court:', err);
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#1a0f18;color:#ffb4a2;font-family:sans-serif;padding:24px;text-align:center;';
  el.textContent = `Initialization error: ${err instanceof Error ? err.message : String(err)}`;
  document.body.appendChild(el);
});
