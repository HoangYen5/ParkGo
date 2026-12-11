import * as THREE from 'three';
import { PALETTE } from '../three/palette.js';
import { floorplanUv } from '../three/projection.js';
import { createLabel, disposeObject } from '../three/labels.js';
import { SlotInstances } from './SlotInstances.js';

const WALLED = new Set(['UNIT', 'COMMERCIAL', 'CORE', 'ELEVATOR', 'STAIR']);
const textureLoader = new THREE.TextureLoader();

/**
 * Nội dung trong nhà của một tầng:
 *   - LOD2: không gian (phòng, lõi thang) để chọn / tô sáng, nhãn thang máy / cổng / lối thoát
 *   - LOD3: thêm ô đỗ + xe theo trạng thái thời gian thực
 *   - sàn phủ ảnh mặt bằng + tường đùn: chỉ dùng khi KHÔNG có vỏ tầng Blender
 *     (có vỏ Blender thì tường/sàn thật đã nằm trong mô hình, chỉ giữ vùng chọn vô hình)
 */
export class FloorLayer {
  constructor(model, level, projection) {
    this.model = model;
    this.level = level;
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = `floor-${level.id}`;
    this.spaceMeshes = new Map();
    this.wallEdges = [];
    this.blenderShell = false;
    this.highlightedSpace = null;

    this.#buildFloor();
    this.detail = new THREE.Group();
    this.#buildWalls();
    this.#buildLabels();
    const slots = model.slotsByLevel.get(level.id) ?? [];
    this.slots = slots.length ? new SlotInstances(slots, level, projection) : null;
    if (this.slots) this.detail.add(this.slots.group);
    this.group.add(this.detail);
  }

  #buildFloor() {
    const { level, model } = this;
    const poly = level.kind === 'PARKING' ? model.building.podium : model.building.footprint;
    const geo = new THREE.ShapeGeometry(this.proj.toShape(poly));
    // UV theo toạ độ thực → ảnh mặt bằng khớp đúng vị trí
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) {
      const [u, v] = floorplanUv(pos.getX(i) + this.proj.center.x, pos.getY(i) + this.proj.center.y);
      uv.setXY(i, u, v);
    }
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, level.elevation + 0.02, 0);

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    if (level.floorplan) {
      textureLoader.load(level.floorplan, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        mat.map = tex;
        mat.needsUpdate = true;
      });
    }
    this.floorMesh = new THREE.Mesh(geo, mat);
    this.floorMesh.userData = { kind: 'floor', levelId: level.id };

    const slab = new THREE.ExtrudeGeometry(this.proj.toShape(poly), { depth: 0.3, bevelEnabled: false });
    slab.rotateX(-Math.PI / 2);
    slab.translate(0, level.elevation - 0.3, 0);
    this.slabMesh = new THREE.Mesh(slab, new THREE.MeshStandardMaterial({ color: 0xd9d2c3 }));
    this.group.add(this.floorMesh, this.slabMesh);
  }

  #buildWalls() {
    const spaces = (this.model.spacesByLevel.get(this.level.id) ?? []).filter((s) => WALLED.has(s.class));
    const edgeMat = new THREE.LineBasicMaterial({ color: PALETTE.wallEdge, transparent: true, opacity: 0.7 });
    for (const s of spaces) {
      const h = Math.min(this.level.height * 0.82, 2.9);
      const geo = new THREE.ExtrudeGeometry(this.proj.toShape(s.polygon), { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, this.level.elevation + 0.03, 0);
      const color = s.class === 'CORE' ? 0xe8e2d4 : s.class === 'ELEVATOR' ? 0xbfd7ea : s.class === 'STAIR' ? 0xd7ccc8 : PALETTE.wall;
      const mat = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: s.class === 'UNIT' || s.class === 'COMMERCIAL' ? 0.28 : 0.55, roughness: 0.8, depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData = { kind: 'space', spaceId: s.id, baseColor: color, baseOpacity: mat.opacity };
      mesh.renderOrder = 2;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      this.spaceMeshes.set(s.id, mesh);
      this.wallEdges.push(edges);
      this.detail.add(mesh, edges);
    }
  }

  #buildLabels() {
    this.labels = new THREE.Group();
    const nodes = this.model.nodesByLevel.get(this.level.id) ?? [];
    for (const n of nodes.filter((x) => x.type === 'ELEVATOR')) {
      const lbl = createLabel(n.label.replace('Thang máy', 'TM'), { bg: '#1E88E5', icon: 'elevator', scale: 0.8 });
      lbl.position.copy(this.proj.toVec3(n.x, n.y, this.level.elevation + 3.2));
      this.labels.add(lbl);
    }
    for (const n of nodes.filter((x) => x.type === 'GATE' || x.type === 'EXIT')) {
      const lbl = createLabel(n.label, { bg: n.type === 'EXIT' ? '#2E7D32' : '#1F1F1F', icon: n.type === 'EXIT' ? 'exit_to_app' : 'login', scale: 0.9 });
      lbl.position.copy(this.proj.toVec3(n.x, n.y, this.level.elevation + 2.5));
      this.labels.add(lbl);
    }
    this.detail.add(this.labels);
  }

  /** @param {number} lod  LOD hiện hành; @param {{blenderShell:boolean}} opts */
  setDetail(lod, { blenderShell = false } = {}) {
    this.blenderShell = blenderShell;
    this.detail.visible = lod >= 2; // LOD2: mặt bằng tầng (không gian, nhãn cổng / thang / lối thoát)
    if (this.slots) this.slots.group.visible = lod >= 3; // LOD3: ô đỗ + xe
    this.floorMesh.visible = !blenderShell;
    this.slabMesh.visible = !blenderShell;
    this.wallEdges.forEach((e) => { e.visible = !blenderShell; });
    for (const [id, mesh] of this.spaceMeshes) mesh.material.visible = !blenderShell || id === this.highlightedSpace;
  }

  applySlotStates(states) {
    this.slots?.applyStates(states);
  }

  highlightSlot(slotId, states) {
    this.slots?.setHighlight(slotId, states);
  }

  highlightSpace(spaceId) {
    if (this.highlightedSpace) {
      const prev = this.spaceMeshes.get(this.highlightedSpace);
      prev?.material.color.set(prev.userData.baseColor);
      if (prev) prev.material.opacity = prev.userData.baseOpacity;
    }
    this.highlightedSpace = spaceId;
    for (const [id, m] of this.spaceMeshes) m.material.visible = !this.blenderShell || id === spaceId;
    const mesh = spaceId && this.spaceMeshes.get(spaceId);
    if (mesh) {
      mesh.material.color.set(PALETTE.amber);
      mesh.material.opacity = 0.65;
    }
  }

  pickables() {
    return [this.slots?.group.visible && this.slots.pads, ...this.spaceMeshes.values()].filter(Boolean);
  }

  dispose() {
    this.slots?.dispose();
    disposeObject(this.group);
  }
}
