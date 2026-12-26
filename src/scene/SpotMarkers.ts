import * as THREE from 'three';
import { SHOOTING_SPOTS } from '../core/constants';

interface MarkerEntry {
  id: string;
  isThree: boolean;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  dot: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
}

/**
 * Sleek glowing court-floor ring markers at all 6 preset shooting spots.
 */
export class SpotMarkers {
  public readonly group = new THREE.Group();
  private readonly entries: MarkerEntry[] = [];
  private time = 0;

  constructor() {
    this.group.name = 'SpotMarkers';

    const ringGeo = new THREE.RingGeometry(0.32, 0.4, 36);
    const dotGeo = new THREE.CircleGeometry(0.08, 20);

    for (const spot of SHOOTING_SPOTS) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: spot.isThree ? '#ffe3b3' : '#9ce8ff',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });

      const dotMat = new THREE.MeshBasicMaterial({
        color: spot.isThree ? '#ffb85c' : '#7fe0ff',
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(spot.x, 0.008, spot.z);

      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(spot.x, 0.009, spot.z);

      this.group.add(ring);
      this.group.add(dot);
      this.entries.push({ id: spot.id, isThree: spot.isThree, ring, dot });
    }
  }

  public update(dt: number, activeSpotId: string | null): void {
    this.time += dt;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);

    for (const e of this.entries) {
      const active = e.id === activeSpotId;
      if (active) {
        const s = 1 + pulse * 0.09;
        e.ring.scale.set(s, s, 1);
        e.ring.material.color.set('#ffd26a');
        e.ring.material.opacity = 0.72 + pulse * 0.22;
        e.dot.material.color.set('#ffe49e');
        e.dot.material.opacity = 0.58 + pulse * 0.24;
      } else {
        e.ring.scale.set(1, 1, 1);
        e.ring.material.color.set(e.isThree ? '#ffe3b3' : '#a6e9ff');
        e.ring.material.opacity = 0.32;
        e.dot.material.color.set(e.isThree ? '#ffb85c' : '#7fe0ff');
        e.dot.material.opacity = 0.22;
      }
    }
  }
}
