export interface CameraDeviceInfo {
  deviceId: string;
  label: string;
}

/**
 * Manages browser WebRTC webcam streaming onto an offscreen <video> element
 * with clean Turkish error translations for permission/device failures.
 */
export class WebcamFeedService {
  private readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private activeDeviceId: string | null = null;
  private active = false;
  private onLostCallback: ((reason: string) => void) | null = null;

  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
  }

  public setOnStreamLost(cb: (reason: string) => void): void {
    this.onLostCallback = cb;
  }

  public async listCameras(): Promise<CameraDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({
        deviceId: d.deviceId,
        label: d.label || `Kamera ${i + 1}`,
      }));
  }

  public async start(deviceId?: string): Promise<void> {
    this.stop();

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Bu tarayıcıda kamera desteği bulunamadı. Fare / Space ile oynayabilirsin.');
    }

    const constraints: MediaStreamConstraints = {
      audio: false,
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30, max: 60 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
      },
    };

    try {
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      throw new Error(this.translateError(err));
    }

    const track = this.stream.getVideoTracks()[0];
    if (track) {
      this.activeDeviceId = track.getSettings().deviceId ?? deviceId ?? null;
      track.addEventListener('ended', () => {
        if (this.active) {
          this.stop();
          this.onLostCallback?.('Kamera bağlantısı kesildi. Fare / Space kontrolüne geçildi.');
        }
      });
    }

    this.video.srcObject = this.stream;
    await this.video.play();
    this.active = true;
  }

  public stop(): void {
    this.active = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }

  public getVideoElement(): HTMLVideoElement {
    return this.video;
  }

  public isActive(): boolean {
    return this.active && this.video.readyState >= 2;
  }

  public getActiveDeviceId(): string | null {
    return this.activeDeviceId;
  }

  private translateError(err: unknown): string {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Kamera izni reddedildi. Fare / Space ile devam ediliyor.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Kullanılabilir bir webcam bulunamadı. Fare / Space ile devam ediliyor.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Kamera başka bir uygulama tarafından kullanılıyor. Fare / Space ile devam ediliyor.';
    }
    if (name === 'OverconstrainedError') {
      return 'Seçilen kamera başlatılamadı. Farklı bir kamera seç veya Fare / Space kullan.';
    }
    return `Kamera açılamadı (${err instanceof Error ? err.message : String(err)}). Fare / Space ile devam ediliyor.`;
  }
}
