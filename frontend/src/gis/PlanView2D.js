import { FLOORPLAN_FRAME } from './three/projection.js';
import { STATUS_META } from '../domain/parking/slotStatus.js';
import { EDGE_TYPE_COLOR } from './layers/NetworkLayer.js';

const NS = 'http://www.w3.org/2000/svg';
const SPACE_FILL = {
  FLOOR: 'none', PARKING_FLOOR: 'none', ROOF: 'none', UNIT: '#fffdf7', COMMERCIAL: '#fff3e0', CORRIDOR: '#eceff1',
  CORE: '#e8e2d4', ELEVATOR: '#bbdefb', STAIR: '#d7ccc8', DRIVE_AISLE: 'rgba(255,193,7,0.10)', RAMP: 'rgba(109,76,65,0.18)', LOBBY: '#f5f5f5',
};

const el = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  return n;
};
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const pts = (poly) => poly.map(([x, y]) => `${x},${-y}`).join(' ');

/**
 * Trình xem/biên tập mặt bằng 2D (SVG, đơn vị mét, trục Y hướng Bắc).
 * Lớp: ảnh mặt bằng · không gian · ô đỗ · thiết bị · mạng · tuyến · vùng chọn.
 * Hỗ trợ kéo để di chuyển, cuộn để phóng to, chọn đối tượng, hiển thị toạ độ chuột.
 */
export class PlanView2D {
  constructor({ onSelect, onPointer } = {}) {
    this.onSelect = onSelect;
    this.onPointer = onPointer;
    this.svg = el('svg', { class: 'plan2d', role: 'img', 'aria-label': 'Mặt bằng 2D' });
    this.layers = {};
    for (const name of ['plan', 'spaces', 'slots', 'devices', 'network', 'route', 'selection']) {
      this.layers[name] = el('g', { class: `plan2d__${name}` });
      this.svg.append(this.layers[name]);
    }
    this.view = { x: -5, y: -72, w: 115, h: 76 };
    this.#applyView();
    this.#bindInteractions();
  }

  #applyView() {
    const { x, y, w, h } = this.view;
    this.svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  }

  #toLocal(evt) {
    const p = this.svg.createSVGPoint();
    p.x = evt.clientX;
    p.y = evt.clientY;
    const m = this.svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const q = p.matrixTransform(m.inverse());
    return { x: q.x, y: -q.y };
  }

  #bindInteractions() {
    let drag = null;
    this.svg.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false };
      this.svg.setPointerCapture(e.pointerId);
    });
    this.svg.addEventListener('pointermove', (e) => {
      const local = this.#toLocal(e);
      this.onPointer?.(local);
      if (!drag) return;
      const scale = this.view.w / this.svg.clientWidth;
      const dx = (e.clientX - drag.x) * scale;
      const dy = (e.clientY - drag.y) * scale;
      if (Math.abs(dx) + Math.abs(dy) > 0.3) drag.moved = true;
      this.view.x = drag.view.x - dx;
      this.view.y = drag.view.y - dy;
      this.#applyView();
    });
    this.svg.addEventListener('pointerup', (e) => {
      const wasDrag = drag?.moved;
      drag = null;
      if (wasDrag) return;
      // pointer capture khiến e.target luôn là <svg> → tra phần tử thật dưới con trỏ
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const target = hit?.closest?.('[data-kind]');
      this.onSelect?.(target ? { kind: target.dataset.kind, id: target.dataset.id } : null);
    });
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const p = this.#toLocal(e);
      const sy = -p.y;
      this.view.x = p.x - (p.x - this.view.x) * k;
      this.view.y = sy - (sy - this.view.y) * k;
      this.view.w *= k;
      this.view.h *= k;
      this.#applyView();
    }, { passive: false });
  }

  get scaleDenominator() {
    // 1 px màn hình ≈ 0.26 mm → tỉ lệ bản đồ 1:N
    const metersPerPx = this.view.w / (this.svg.clientWidth || 1);
    return Math.round((metersPerPx * 1000) / 0.26 / 50) * 50;
  }

  fit(polygon) {
    const xs = polygon.map((p) => p[0]);
    const ys = polygon.map((p) => p[1]);
    const pad = 4;
    const w = Math.max(...xs) - Math.min(...xs) + pad * 2;
    const hgt = Math.max(...ys) - Math.min(...ys) + pad * 2;
    const ar = (this.svg.clientWidth || 4) / (this.svg.clientHeight || 3);
    const vw = Math.max(w, hgt * ar);
    const vh = vw / ar;
    this.view = { x: (Math.min(...xs) + Math.max(...xs)) / 2 - vw / 2, y: -(Math.min(...ys) + Math.max(...ys)) / 2 - vh / 2, w: vw, h: vh };
    this.#applyView();
  }

  /**
   * Vẽ một tầng theo LOD.
   * @param {object} opts { model, levelId, lod, slotStates, showNetwork, hidden:Set }
   */
  draw({ model, levelId, lod = 2, slotStates = new Map(), showNetwork = false, hidden = new Set() }) {
    Object.values(this.layers).forEach((g) => g.replaceChildren());
    const level = model.levelById.get(levelId);
    const outline = level.kind === 'PARKING' ? model.building.podium : model.building.footprint;

    // LOD0: chỉ footprint tòa nhà
    this.layers.plan.append(el('polygon', { points: pts(outline), fill: 'var(--c-surface)', stroke: 'var(--c-text)', 'stroke-width': 0.35, 'data-kind': 'level', 'data-id': levelId }));
    if (lod === 0) {
      this.layers.plan.append(el('polygon', { points: pts(model.building.footprint), fill: 'rgba(255,193,7,0.25)', stroke: 'var(--c-primary-700)', 'stroke-width': 0.4, 'data-kind': 'building', 'data-id': model.building.id }));
      return;
    }

    // LOD1: ảnh mặt bằng của tầng
    if (level.floorplan) {
      const f = FLOORPLAN_FRAME;
      this.layers.plan.append(el('image', {
        href: level.floorplan, x: -f.originX / f.scale, y: -f.originY / f.scale,
        width: f.width / f.scale, height: f.height / f.scale, opacity: lod === 1 ? 0.95 : 0.45, preserveAspectRatio: 'none',
      }));
    }
    if (lod === 1) return;

    // LOD2: không gian + ô đỗ
    for (const s of model.spacesByLevel.get(levelId) ?? []) {
      if (s.class === 'PARKING_SLOT' || s.class === 'FLOOR' || s.class === 'PARKING_FLOOR' || hidden.has(s.id)) continue;
      this.layers.spaces.append(el('polygon', {
        points: pts(s.polygon), fill: SPACE_FILL[s.class] ?? 'none', stroke: '#8d877c', 'stroke-width': 0.12,
        'data-kind': 'space', 'data-id': s.id, class: 'plan2d__space',
      }));
    }
    for (const s of model.slotsByLevel.get(levelId) ?? []) {
      if (hidden.has(s.id)) continue;
      const st = slotStates.get(s.id)?.status ?? s.status;
      this.layers.slots.append(el('polygon', {
        points: pts(s.polygon), fill: STATUS_META[st].color, 'fill-opacity': 0.55, stroke: STATUS_META[st].color, 'stroke-width': 0.08,
        'data-kind': 'slot', 'data-id': s.id, class: 'plan2d__slot',
      }));
    }

    // LOD3: thiết bị IoT
    if (lod >= 3) {
      for (const d of model.devicesByLevel.get(levelId) ?? []) {
        this.layers.devices.append(el('circle', { cx: d.position[0], cy: -d.position[1], r: 0.35, fill: d.status === 'OFFLINE' ? '#d32f2f' : '#26a69a', 'data-kind': 'device', 'data-id': d.id }));
      }
    }

    if (showNetwork) this.#drawNetwork(model, levelId);
  }

  #drawNetwork(model, levelId) {
    for (const e of model.edges) {
      const a = model.nodeById.get(e.from);
      const b = model.nodeById.get(e.to);
      if (a.level !== levelId || b.level !== levelId) continue;
      this.layers.network.append(el('line', {
        x1: a.x, y1: -a.y, x2: b.x, y2: -b.y,
        stroke: e.closed ? '#d32f2f' : hex(EDGE_TYPE_COLOR[e.type] ?? 0x888888), 'stroke-width': e.type === 'SLOT_ACCESS' ? 0.08 : 0.22,
        'data-kind': 'edge', 'data-id': e.id,
      }));
    }
    for (const n of model.nodesByLevel.get(levelId) ?? []) {
      if (n.type === 'SLOT') continue;
      const big = ['ELEVATOR', 'STAIR', 'GATE', 'EXIT', 'LOBBY', 'RAMP_END'].includes(n.type);
      this.layers.network.append(el('circle', {
        cx: n.x, cy: -n.y, r: big ? 0.6 : 0.28, fill: big ? '#1f1f1f' : '#fff', stroke: '#1f1f1f', 'stroke-width': 0.1,
        'data-kind': 'node', 'data-id': n.id,
      }));
    }
  }

  /** Tô đậm đối tượng được chọn */
  select(sel, model) {
    this.layers.selection.replaceChildren();
    if (!sel) return;
    let poly = null;
    if (sel.kind === 'slot') poly = model.slotById.get(sel.id)?.polygon;
    if (sel.kind === 'space') poly = model.spaceById.get(sel.id)?.polygon;
    if (poly) {
      this.layers.selection.append(el('polygon', { points: pts(poly), fill: 'none', stroke: '#ff8f00', 'stroke-width': 0.4, 'stroke-dasharray': '0.8 0.4' }));
      for (const [x, y] of poly) this.layers.selection.append(el('rect', { x: x - 0.3, y: -y - 0.3, width: 0.6, height: 0.6, fill: '#fff', stroke: '#ff8f00', 'stroke-width': 0.12 }));
    }
    if (sel.kind === 'node') {
      const n = model.nodeById.get(Number(sel.id));
      if (n) this.layers.selection.append(el('circle', { cx: n.x, cy: -n.y, r: 1.1, fill: 'none', stroke: '#ff8f00', 'stroke-width': 0.3 }));
    }
  }

  /** Vẽ tuyến (các điểm thuộc tầng đang xem) */
  drawRoute(points, levelId, color = '#ff8f00') {
    this.layers.route.replaceChildren();
    const onLevel = points.filter((p) => p.level === levelId);
    if (onLevel.length < 2) return;
    this.layers.route.append(el('polyline', { points: onLevel.map((p) => `${p.x},${-p.y}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 0.7, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
}
