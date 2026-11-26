import * as THREE from 'three';
import { PALETTE } from '../three/palette.js';

const TYPE_COLOR = {
  ULTRASONIC_SENSOR: 0x26a69a,
  IR_SENSOR: 0x26a69a,
  ANPR_CAMERA: 0x5e35b1,
  RFID_READER: 0xff7043,
  BARRIER: 0x1f1f1f,
  LED_SIGN: PALETTE.amber,
};

/** LOD3 – thiết bị IoT (cảm biến trần ô đỗ, camera, RFID, barrier) */
export class DeviceLayer {
  constructor(model, projection) {
    this.model = model;
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'iot';
    this.byLevel = new Map();
  }

  show(levelId, statuses = new Map()) {
    this.group.clear();
    const devices = this.model.devicesByLevel.get(levelId) ?? [];
    if (!devices.length) return;
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial(), devices.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    devices.forEach((d, i) => {
      m.makeTranslation(this.proj.toVec3(d.position[0], d.position[1], d.position[2]));
      mesh.setMatrixAt(i, m);
      const offline = (statuses.get(d.slotId)?.sensor_status ?? d.status) === 'OFFLINE';
      mesh.setColorAt(i, c.set(offline ? PALETTE.red : TYPE_COLOR[d.type] ?? 0x999999));
    });
    this.group.add(mesh);
  }
}
