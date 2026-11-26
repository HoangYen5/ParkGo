import * as THREE from 'three';

export const EDGE_TYPE_COLOR = {
  AISLE: 0xff8f00, LANE: 0xffb300, RAMP: 0x6d4c41, GATE_LINK: 0x1f1f1f, SLOT_ACCESS: 0x9e9e9e,
  CROSSWALK: 0x43a047, CORRIDOR: 0x1e88e5, DOOR: 0x90caf9, ROOM_LINK: 0xbbdefb,
  ELEVATOR: 0x3949ab, ELEVATOR_LINK: 0x7986cb, STAIR: 0x2e7d32, STAIR_LINK: 0x81c784, EXIT_LINK: 0x00c853,
};

/** Hiển thị mô hình mạng (node/edge) — minh họa Network Model trên bản đồ 3D */
export class NetworkLayer {
  constructor(model, projection) {
    this.model = model;
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'network';
    this.group.visible = false;
  }

  show(levelId, { includeVertical = true } = {}) {
    this.group.clear();
    const pos = [];
    const col = [];
    const c = new THREE.Color();
    for (const e of this.model.edges) {
      const a = this.model.nodeById.get(e.from);
      const b = this.model.nodeById.get(e.to);
      const onLevel = a.level === levelId || b.level === levelId;
      const vertical = a.level !== b.level;
      if (!onLevel || (vertical && !includeVertical)) continue;
      const pa = this.proj.toVec3(a.x, a.y, a.z + 0.25);
      const pb = this.proj.toVec3(b.x, b.y, b.z + 0.25);
      pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      c.set(e.closed ? 0xd32f2f : EDGE_TYPE_COLOR[e.type] ?? 0x888888);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
    lines.renderOrder = 8;

    const nodes = (this.model.nodesByLevel.get(levelId) ?? []).filter((n) => n.type !== 'SLOT');
    const pts = new THREE.BufferGeometry().setFromPoints(nodes.map((n) => this.proj.toVec3(n.x, n.y, n.z + 0.3)));
    const points = new THREE.Points(pts, new THREE.PointsMaterial({ color: 0x1f1f1f, size: 0.7, depthTest: false }));
    points.renderOrder = 8;
    this.group.add(lines, points);
  }
}
