import * as THREE from 'three';

/**
 * Vị trí người dùng khi dẫn đường (giống chấm xanh của ứng dụng bản đồ):
 * chấm tròn viền trắng, nón chỉ hướng thiết bị, vòng sóng nhấp nháy, vòng sai số (GPS).
 * Vẽ đè lên tường (depthTest = false) để luôn nhìn thấy.
 */
const BLUE = 0x1e88e5;

export class UserLayer {
  constructor(projection) {
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'user';
    this.group.visible = false;
    const top = (mat) => Object.assign(mat, { depthTest: false, transparent: true });

    this.root = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CircleGeometry(0.95, 40), top(new THREE.MeshBasicMaterial({ color: 0xffffff })));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.7, 40), top(new THREE.MeshBasicMaterial({ color: BLUE })));
    rim.rotation.x = dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.01;
    rim.renderOrder = 20;
    dot.renderOrder = 21;

    // Nón hướng (quạt 70°) — xoay theo hướng thiết bị
    const fan = new THREE.Shape();
    fan.moveTo(0, 0);
    fan.absarc(0, 0, 4.2, Math.PI / 2 - 0.61, Math.PI / 2 + 0.61, false);
    fan.lineTo(0, 0);
    this.cone = new THREE.Mesh(new THREE.ShapeGeometry(fan, 24), top(new THREE.MeshBasicMaterial({ color: BLUE, opacity: 0.28 })));
    this.cone.rotation.x = -Math.PI / 2;
    this.cone.renderOrder = 19;
    this.coneHolder = new THREE.Group();
    this.coneHolder.add(this.cone);

    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 40), top(new THREE.MeshBasicMaterial({ color: BLUE, side: THREE.DoubleSide })));
    this.pulse.rotation.x = -Math.PI / 2;
    this.pulse.renderOrder = 18;

    this.accuracy = new THREE.Mesh(new THREE.CircleGeometry(1, 48), top(new THREE.MeshBasicMaterial({ color: BLUE, opacity: 0.12 })));
    this.accuracy.rotation.x = -Math.PI / 2;
    this.accuracy.renderOrder = 17;
    this.accuracy.visible = false;

    this.root.add(this.accuracy, this.pulse, this.coneHolder, rim, dot);
    this.group.add(this.root);
    this.target = null;
  }

  /** @param {{x,y,z,heading?:number|null,accuracy?:number|null, offRoute?:boolean}|null} pose */
  set(pose) {
    this.group.visible = Boolean(pose);
    if (!pose) { this.target = null; return; }
    const p = this.proj.toVec3(pose.x, pose.y, pose.z + 0.25);
    if (!this.target) this.root.position.copy(p);
    this.target = p;
    this.coneHolder.visible = pose.heading != null;
    // hướng mặt bằng (0 = Bắc = −z của Three, theo chiều kim đồng hồ)
    if (pose.heading != null) this.headingRad = (-pose.heading * Math.PI) / 180;
    this.accuracy.visible = pose.accuracy != null;
    if (pose.accuracy != null) this.accuracy.scale.setScalar(Math.min(40, pose.accuracy));
    this.root.children[4].material.color.set(pose.offRoute ? 0xd32f2f : BLUE);
  }

  tick(t, dt) {
    if (!this.target) return;
    const k = 1 - Math.exp(-dt * 8); // trượt mượt tới vị trí mới
    this.root.position.lerp(this.target, k);
    if (this.headingRad != null) {
      const cur = this.coneHolder.rotation.y;
      const d = Math.atan2(Math.sin(this.headingRad - cur), Math.cos(this.headingRad - cur));
      this.coneHolder.rotation.y = cur + d * k;
    }
    const u = (t * 0.8) % 1;
    this.pulse.scale.setScalar(1 + u * 3);
    this.pulse.material.opacity = 0.7 * (1 - u);
  }

  get position() { return this.root.position; }
}
