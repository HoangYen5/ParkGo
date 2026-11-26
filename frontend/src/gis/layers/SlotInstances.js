import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STATUS_COLOR, CAR_COLORS, PALETTE } from '../three/palette.js';

/**
 * Ô đỗ của một tầng hầm dưới dạng InstancedMesh (hiệu năng: 1 draw call / loại):
 *   - pads : mặt ô tô màu theo trạng thái FREE/RESERVED/OCCUPIED/BLOCKED
 *   - cars : khối xe đặt lên ô OCCUPIED
 *   - tags : cột nhỏ đánh dấu ô sạc EV / ô ưu tiên
 */
export class SlotInstances {
  constructor(slots, level, projection) {
    this.slots = slots;
    this.level = level;
    this.proj = projection;
    this.group = new THREE.Group();
    this.indexById = new Map(slots.map((s, i) => [s.id, i]));
    this.highlightId = null;

    const n = slots.length;
    const padGeo = new THREE.BoxGeometry(1, 1, 1);
    this.pads = new THREE.InstancedMesh(padGeo, new THREE.MeshStandardMaterial({ roughness: 0.7, transparent: true, opacity: 0.92 }), n);
    this.pads.name = `slots-${level.id}`;
    this.pads.userData.kind = 'slots';
    this.pads.userData.slotIds = slots.map((s) => s.id);

    this.cars = new THREE.InstancedMesh(carGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }), n);
    this.cars.userData.kind = 'cars';
    this.cars.userData.slotIds = this.pads.userData.slotIds;

    const tagged = slots.filter((s) => s.type === 'EV' || s.type === 'ACCESSIBLE');
    this.tags = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.18, 1.2, 10), new THREE.MeshStandardMaterial({ emissiveIntensity: 0.4 }), tagged.length);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const color = new THREE.Color();
    slots.forEach((s, i) => {
      const p = this.proj.toVec3(s.center[0], s.center[1], level.elevation + 0.05);
      m.compose(p, q, new THREE.Vector3(s.width * 0.9, 0.08, s.depth * 0.9));
      this.pads.setMatrixAt(i, m);
      this.pads.setColorAt(i, color.set(STATUS_COLOR.FREE));
      this.cars.setColorAt(i, color.set(CAR_COLORS[i % CAR_COLORS.length]));
    });
    tagged.forEach((s, i) => {
      const headY = s.heading === 90 ? s.depth * 0.42 : -s.depth * 0.42;
      m.compose(this.proj.toVec3(s.center[0] + s.width * 0.32, s.center[1] + headY, level.elevation + 0.6), q, new THREE.Vector3(1, 1, 1));
      this.tags.setMatrixAt(i, m);
      this.tags.setColorAt(i, color.set(s.type === 'EV' ? PALETTE.ev : PALETTE.accessible));
    });
    this.group.add(this.pads, this.cars, this.tags);
  }

  /** @param {Map<string,{status:string}>} states */
  applyStates(states) {
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    this.slots.forEach((s, i) => {
      const st = states.get(s.id)?.status ?? s.status;
      const isHi = s.id === this.highlightId;
      this.pads.setColorAt(i, color.set(isHi ? PALETTE.amber : STATUS_COLOR[st]));

      if (st === 'OCCUPIED') {
        const p = this.proj.toVec3(s.center[0], s.center[1], this.level.elevation + 0.1);
        const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.heading === 90 ? 0 : Math.PI);
        m.compose(p, rot, new THREE.Vector3(1, 1, 1));
        this.cars.setMatrixAt(i, m);
      } else {
        this.cars.setMatrixAt(i, hidden);
      }
    });
    this.pads.instanceColor.needsUpdate = true;
    this.cars.instanceMatrix.needsUpdate = true;
  }

  setHighlight(slotId, states) {
    this.highlightId = slotId;
    this.applyStates(states);
  }

  dispose() {
    for (const mesh of [this.pads, this.cars, this.tags]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}

/** Xe con đơn giản: thân + cabin (gộp 1 geometry), dài theo trục Z */
function carGeometry() {
  const body = new THREE.BoxGeometry(1.8, 0.62, 4.3);
  body.translate(0, 0.45, 0);
  const cabin = new THREE.BoxGeometry(1.55, 0.5, 2.2);
  cabin.translate(0, 1.0, -0.2);
  return mergeGeometries([body, cabin]);
}
