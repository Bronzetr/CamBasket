import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CAMERA_EYE_Y, CAMERA_FOV, CAMERA_LOOK_AT, RIM_CENTER } from '../core/constants';

export class SunsetEnvironment {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly sunDirection: THREE.Vector3;

  private readonly gtaoPass: GTAOPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly smaaPass: SMAAPass;
  private readonly resizeObserver: ResizeObserver;
  private readonly baseLookAt = new THREE.Vector3(
    CAMERA_LOOK_AT.x,
    CAMERA_LOOK_AT.y,
    CAMERA_LOOK_AT.z,
  );
  private readonly currentLookAt = this.baseLookAt.clone();

  constructor(canvas: HTMLCanvasElement, hdrTexture: THREE.DataTexture) {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // SMAA handles crisp anti-aliasing cleanly after postprocessing
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    // Subtle warm sunset horizon fog so distant ocean edge blends gently into the photographed HDRI
    this.scene.fog = new THREE.FogExp2('#63434a', 0.0046);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height, 0.05, 280);
    this.camera.position.set(0, CAMERA_EYE_Y, 0);
    this.camera.lookAt(this.baseLookAt);

    // Real photographed 360° Poly Haven Sunset HDRI (belfast_sunset_puresky)
    hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(hdrTexture);
    this.scene.environment = envRT.texture;
    this.scene.environmentIntensity = 1.15;
    this.scene.background = hdrTexture;
    this.scene.backgroundBlurriness = 0.008;
    this.scene.backgroundIntensity = 0.78;
    // Rotate sky so blazing solar core stays off Spot 2 (L-Corner) sightline while rich sunset clouds fill view
    const skyYaw = -0.78;
    this.scene.backgroundRotation.set(0, skyYaw, 0);
    this.scene.environmentRotation.set(0, skyYaw, 0);
    pmrem.dispose();

    // Primary warm directional sunlight aligned with rotated golden-hour sunset (softened to eliminate glare)
    const sunDir = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 15.0);
    const theta = THREE.MathUtils.degToRad(-24);
    sunDir.setFromSphericalCoords(1, phi, theta).normalize();
    this.sunDirection = sunDir.clone();

    this.sunLight = new THREE.DirectionalLight('#ffaa64', 2.4);
    this.sunLight.position.copy(sunDir).multiplyScalar(32);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 65;
    this.sunLight.shadow.camera.left = -15;
    this.sunLight.shadow.camera.right = 15;
    this.sunLight.shadow.camera.top = 15;
    this.sunLight.shadow.camera.bottom = -15;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.022;
    this.scene.add(this.sunLight);

    // Subtle soft front-right bounce fill so skin & leather details stay crisp and readable
    const fillLight = new THREE.DirectionalLight('#ffd7b5', 0.85);
    fillLight.position.set(5.5, 4.6, 6.4);
    this.scene.add(fillLight);

    // Post-processing pipeline: Render -> GTAO contact shadows -> Bloom -> ACES Output -> SMAA
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.gtaoPass = new GTAOPass(this.scene, this.camera, width, height);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.62;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.28,
      distanceExponent: 1.6,
      thickness: 0.8,
      scale: 1.0,
      samples: 12,
    });
    this.composer.addPass(this.gtaoPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.14,
      0.4,
      1.12,
    );
    this.composer.addPass(this.bloomPass);

    this.composer.addPass(new OutputPass());

    this.smaaPass = new SMAAPass(
      width * Math.min(window.devicePixelRatio || 1, 2),
      height * Math.min(window.devicePixelRatio || 1, 2),
    );
    this.composer.addPass(this.smaaPass);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    window.addEventListener('resize', this.handleResize);
  }

  public update(_dt: number): void {
    // HDRI background is photographic; reserved for subtle future sun/exposure hooks
  }

  public setPlayerPose(x: number, z: number, eyeBobY: number, distanceToRim: number): void {
    this.camera.position.set(x, CAMERA_EYE_Y + eyeBobY, z);
    const lookY = THREE.MathUtils.clamp(2.72 - (distanceToRim - 1.5) * 0.12, 2.2, 2.75);
    this.baseLookAt.set(RIM_CENTER.x, lookY, RIM_CENTER.z);
  }

  public updateCameraFollow(ballPos: THREE.Vector3 | null, dt: number): void {
    const target = this.baseLookAt.clone();
    if (ballPos) {
      target.y = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(this.baseLookAt.y, ballPos.y * 0.68 + 0.72, 0.4),
        2.15,
        4.05,
      );
      target.x = THREE.MathUtils.clamp(ballPos.x * 0.24, -0.75, 0.75);
    }

    const k = 1 - Math.exp(-5.0 * dt);
    this.currentLookAt.lerp(target, k);
    this.camera.lookAt(this.currentLookAt);
    this.camera.updateMatrixWorld(true);
  }

  public resetCameraLook(): void {
    this.currentLookAt.copy(this.baseLookAt);
    this.camera.lookAt(this.baseLookAt);
    this.camera.updateMatrixWorld(true);
  }

  public render(): void {
    this.composer.render();
  }

  private readonly handleResize = (): void => {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.gtaoPass.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.smaaPass.setSize(w * dpr, h * dpr);
  };

  public dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);
    this.composer.dispose();
    this.renderer.dispose();
  }
}
