import * as THREE from 'three';
import { PALETTE } from '../three/palette.js';
import { createLabel, disposeObject } from '../three/labels.js';

const KIND_STYLE = {
  slot: { color: PALETTE.amber, label: '#FFC107', fg: '#1A1A1A', icon: 'local_parking' },
  car: { color: PALETTE.amber, label: '#FFC107', fg: '#1A1A1A', icon: 'directions_car' },
  dest: { color: PALETTE.dark, label: '#1F1F1F', fg: '#FFFFFF', icon: 'flag' },
  user: { color: PALETTE.accessible, label: '#1E88E5', fg: '#FFFFFF', icon: 'person_pin_circle' },
  exit: { color: PALETTE.evac, label: '#2E7D32', fg: '#FFFFFF', icon: 'exit_to_app' },
  danger: { color: PALETTE.red, label: '#D32F2F', fg: '#FFFFFF', icon: 'block' },
};

/** Điểm đánh dấu có vòng sóng nhấp nháy (pulsing marker) + nhãn */
export class MarkerLayer {
  constructor(projection) {
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'markers';
    this.rings = [];
  }

  /** markers: [{ kind, x, y, z, label }] */
  set(markers = []) {
    disposeObject(this.group);
    this.group.clear();
    this.rings = [];
    for (const mk of markers) {
      const st = KIND_STYLE[mk.kind] ?? KIND_STYLE.slot;
      const base = this.proj.toVec3(mk.x, mk.y, mk.z + 0.12);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1.25, 40),
        new THREE.MeshBasicMaterial({ color: st.color, transparent: true, side: THREE.DoubleSide, depthTest: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(base);
      ring.renderOrder = 12;
      this.rings.push(ring);

      const pin = new THREE.Mesh(
        new THREE.ConeGeometry(0.6, 1.6, 16),
        new THREE.MeshStandardMaterial({ color: st.color, emissive: st.color, emissiveIntensity: 0.4 }),
      );
      pin.rotation.x = Math.PI;
      pin.position.copy(base).add(new THREE.Vector3(0, 1.3, 0));
      this.group.add(ring, pin);

      if (mk.label) {
        const lbl = createLabel(mk.label, { bg: st.label, fg: st.fg, icon: st.icon });
        lbl.position.copy(base).add(new THREE.Vector3(0, 2.4, 0));
        this.group.add(lbl);
      }
    }
  }

  tick(t) {
    this.rings.forEach((r, i) => {
      const k = ((t * 0.9 + i * 0.3) % 1);
      r.scale.setScalar(1 + k * 3.2);
      r.material.opacity = 0.9 * (1 - k);
    });
  }
}
