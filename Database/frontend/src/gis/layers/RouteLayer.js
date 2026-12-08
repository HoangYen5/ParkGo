import * as THREE from 'three';
import { PALETTE } from '../three/palette.js';
import { createLabel, disposeObject } from '../three/labels.js';

const LIFT = 0.55; // nâng tuyến lên khỏi sàn (m)
const LEG_STYLE = {
  DRIVING: { color: PALETTE.amber, radius: 0.38, dot: PALETTE.amberDeep },
  WALKING: { color: PALETTE.walk, radius: 0.22, dot: 0xffffff },
  ACCESSIBLE: { color: PALETTE.accessible, radius: 0.24, dot: 0xffffff },
  EVACUATION: { color: PALETTE.evac, radius: 0.42, dot: 0xffffff },
};

/**
 * Tuyến đường 3D đa tầng: ống phát sáng theo từng chặng (lái xe / đi bộ),
 * "hạt" chạy dọc tuyến chỉ hướng, đoạn bước hiện tại được tô đậm,
 * nhãn tại điểm chuyển tầng (thang máy / thang bộ / ramp).
 */
export class RouteLayer {
  constructor(projection) {
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'route';
    this.flows = [];
    this.stepMesh = null;
  }

  clear() {
    this.doneKey = null;
    this.doneMesh = null;
    disposeObject(this.group);
    this.group.clear();
    this.flows = [];
    this.stepMesh = null;
    this.doneMesh = null;
    this.legPts = [];
    this.journey = null;
  }

  /** @param {object} journey  kết quả routingService (legs[].plan.points) */
  setJourney(journey) {
    this.clear();
    this.journey = journey;
    if (!journey) return;
    this.legPts = [];
    journey.legs.forEach((leg) => {
      const style = LEG_STYLE[leg.mode] ?? LEG_STYLE.WALKING;
      const pts = leg.plan.points.map((p) => this.proj.toVec3(p.x, p.y, p.z + LIFT));
      this.legPts.push({ pts, radius: style.radius });
      if (pts.length < 2) return;
      const curve = polylineCurve(pts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(16, pts.length * 6), style.radius, 8, false),
        new THREE.MeshStandardMaterial({ color: style.color, emissive: style.color, emissiveIntensity: 0.55, transparent: true, opacity: 0.92, depthTest: false }),
      );
      tube.renderOrder = 10;
      this.group.add(tube);

      // Hạt chuyển động dọc tuyến
      const len = curve.getLength();
      const count = Math.max(4, Math.floor(len / 7));
      const dots = new THREE.InstancedMesh(
        new THREE.SphereGeometry(style.radius * 1.35, 10, 8),
        new THREE.MeshBasicMaterial({ color: style.dot, depthTest: false }),
        count,
      );
      dots.renderOrder = 11;
      this.group.add(dots);
      this.flows.push({ curve, dots, count, speed: 9 / len });

      // Nhãn chuyển tầng
      leg.plan.steps.filter((s) => ['ELEVATOR', 'STAIR', 'RAMP'].includes(s.kind)).forEach((s) => {
        const p = leg.plan.points[s.from];
        const lbl = createLabel(s.kind === 'ELEVATOR' ? 'Thang máy' : s.kind === 'STAIR' ? 'Thang bộ' : 'Ramp', {
          bg: s.kind === 'ELEVATOR' ? '#1E88E5' : s.kind === 'STAIR' ? '#2E7D32' : '#1F1F1F',
          icon: s.icon, scale: 0.8,
        });
        lbl.position.copy(this.proj.toVec3(p.x, p.y, p.z + 3));
        this.group.add(lbl);
      });
    });
  }

  /** Tô đậm đoạn của bước đang dẫn */
  highlightStep(step) {
    if (this.stepMesh) {
      disposeObject(this.stepMesh);
      this.group.remove(this.stepMesh);
      this.stepMesh = null;
    }
    if (!step || !this.journey) return;
    const leg = this.journey.legs[step.leg];
    const pts = leg.plan.points.slice(step.from, step.to + 1).map((p) => this.proj.toVec3(p.x, p.y, p.z + LIFT));
    if (pts.length < 2) return;
    this.stepMesh = new THREE.Mesh(
      new THREE.TubeGeometry(polylineCurve(pts), pts.length * 6, (LEG_STYLE[leg.mode]?.radius ?? 0.3) * 1.9, 10, false),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthTest: false }),
    );
    this.stepMesh.renderOrder = 9;
    this.group.add(this.stepMesh);
  }

  /**
   * Phần tuyến đã đi (chặng < legIndex, và chặng hiện tại tới quãng s mét) tô xám, đè lên tuyến màu.
   * Dựng lại hình khi tiến thêm ≥ 0,6 m để không tốn tài nguyên mỗi khung hình.
   */
  setProgress(legIndex, s) {
    if (!this.journey) return;
    const key = legIndex * 1e5 + s;
    if (this.doneKey != null && Math.abs(key - this.doneKey) < 0.6) return;
    this.doneKey = key;
    if (this.doneMesh) { disposeObject(this.doneMesh); this.group.remove(this.doneMesh); this.doneMesh = null; }
    const done = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x9e9a91, depthTest: false });
    this.legPts.forEach(({ pts, radius }, li) => {
      if (li > legIndex) return;
      const part = li < legIndex ? pts : cutPolyline(pts, s);
      const curve = polylineCurve(part);
      if (!curve.curves.length) return; // chưa đi được đoạn nào đáng kể
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, part.length * 6), radius * 1.12, 8, false), mat);
      mesh.renderOrder = 10.5;
      done.add(mesh);
    });
    this.doneMesh = done;
    this.group.add(done);
  }

  tick(t) {
    const m = new THREE.Matrix4();
    for (const f of this.flows) {
      for (let i = 0; i < f.count; i += 1) {
        const u = (t * f.speed + i / f.count) % 1;
        m.makeTranslation(f.curve.getPointAt(u));
        f.dots.setMatrixAt(i, m);
      }
      f.dots.instanceMatrix.needsUpdate = true;
    }
  }

  /** Hộp bao (để camera bao trọn tuyến) */
  bounds() {
    return new THREE.Box3().setFromObject(this.group);
  }
}

/** Cắt polyline (Vector3) lấy phần đầu dài `len` mét (độ dài 3D) */
function cutPolyline(points, len) {
  const out = [points[0]];
  let acc = 0;
  for (let i = 1; i < points.length; i += 1) {
    const d = points[i - 1].distanceTo(points[i]);
    if (acc + d >= len) {
      if (d > 1e-6) out.push(points[i - 1].clone().lerp(points[i], (len - acc) / d));
      return out;
    }
    acc += d;
    out.push(points[i]);
  }
  return out;
}

function polylineCurve(points) {
  const path = new THREE.CurvePath();
  for (let i = 0; i < points.length - 1; i += 1) {
    if (points[i].distanceTo(points[i + 1]) > 1e-3) path.add(new THREE.LineCurve3(points[i], points[i + 1]));
  }
  return path;
}
