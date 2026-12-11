import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { PALETTE } from '../three/palette.js';
import { bakeByMaterial } from '../three/bake.js';

/**
 * Lớp tòa nhà theo 4 mức LOD của nhóm (giống CSDL / trang Quản trị):
 *
 *   LOD0 – Dấu chân   : footprint tháp + ranh khu đất (khối đế), vẽ phẳng trên mặt đất.
 *   LOD1 – Khối       : khối công trình + khối tầng — vỏ từng tầng xuất từ Blender
 *                       (building_lod2.glb) tô một màu như sa bàn; thiếu GLB thì xếp khối tầng từ CSDL.
 *   LOD2 – Mặt bằng   : cắt mở tại tầng đang xem; vỏ Blender (vật liệu gốc) làm bối cảnh,
 *                       FloorLayer vẽ vùng / hành lang / lối dốc từ CSDL.
 *   LOD3 – Chi tiết   : thêm cột, cửa, barie (tách khỏi vỏ) + building_detail.glb (nội thất, thiết bị, vạch sơn);
 *                       ô đỗ và thiết bị IoT do FloorLayer / DeviceLayer vẽ từ CSDL.
 *
 * Mesh GLB được gộp theo vật liệu khi nạp (bakeByMaterial) để giảm draw call.
 *
 * Mô hình GLB đã được khớp sẵn về hệ toạ độ CSDL bởi tools/blender/export_web.py;
 * ở đây chỉ dời gốc về tâm bản đồ (projection.center).
 */
const MODEL_URL = { lod2: '/models/building_lod2.glb', detail: '/models/building_detail.glb' };
const CLAY = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.92, metalness: 0 });
const CLAY_GLASS = new THREE.MeshStandardMaterial({ color: 0xc9d6dc, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.55 });
const CUT_ABOVE_FLOOR = 1.7; // m — mặt cắt ngang tầng đang xem (kiểu mặt bằng kiến trúc)
// Cột, cửa, barie nằm trong vỏ Blender nhưng theo bảng LOD của nhóm thuộc LOD3 → tách sang lớp chi tiết
const LOD3_PARTS = /^(Cot|Cua_|Barie)/i;

/**
 * Lớp phủ cố ý nằm sát / trùng mặt phẳng với lớp dưới trong mô hình Blender (đo được 0–3 cm):
 * hoàn thiện sàn trên sàn bê tông, sàn gỗ trên hoàn thiện, đường nhựa > gạch lát > cỏ, kính trong mặt tường.
 * Đẩy lớp trên về phía camera bằng polygonOffset để hết nhấp nháy (z-fighting).
 */
const LAYER_ON_TOP = [
  [/^(Kinh|CT_San|Duong_Nhua)/i, 2],
  [/^(Can_|HanhLang|Sanh_|San_Lat_Gach)/i, 1],
];
function setLayerOffset(m, rank = LAYER_ON_TOP.find(([re]) => re.test(m.name))?.[1] ?? 0) {
  if (!rank) return;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -rank;
  m.polygonOffsetUnits = -4 * rank;
}
setLayerOffset(CLAY_GLASS, 2);

let loader = null;
function gltfLoader() {
  if (!loader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
  }
  return loader;
}

export class BuildingLayer {
  constructor(model, projection) {
    this.model = model;
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'building';
    this.slabs = new Map();
    this.lod = 0;
    this.activeLevel = null;
    this.status = { lod2: 'loading', detail: 'idle' };
    this.listeners = new Set();

    // Mặt cắt: giữ phần nằm dưới y = clipY
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);

    this.#buildGround();
    this.footprint = this.#buildFootprint(); // LOD0
    this.blocks = this.#buildLevelBlocks(); // LOD1 dự phòng khi thiếu GLB
    this.clay = new THREE.Group(); // LOD1
    this.shell = new THREE.Group(); // LOD2–3: vỏ vật liệu gốc
    this.details = new THREE.Group(); // LOD3: building_detail.glb
    this.#buildSlabs();
    this.group.add(this.footprint, this.blocks, this.clay, this.shell, this.details);
    this.#loadShape();
  }

  /** Báo khi mô hình nạp xong (SceneView vẽ lại / cập nhật LOD) */
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #changed() { this.listeners.forEach((fn) => fn(this.status)); }

  /* ------------------------------ hình học CSDL ------------------------------ */
  #extrude(polygon, depth, baseZ) {
    const geo = new THREE.ExtrudeGeometry(this.proj.toShape(polygon), { depth, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, baseZ, 0);
    return geo;
  }

  #buildGround() {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(900, 96),
      new THREE.MeshStandardMaterial({ color: PALETTE.ground, roughness: 1, clippingPlanes: [this.clipPlane] }),
    );
    ground.rotateX(-Math.PI / 2);
    ground.position.y = -0.35;
    ground.receiveShadow = true;
    this.ground = ground;
    this.group.add(ground);
  }

  /** LOD0 — dấu chân công trình (tháp, tô đặc) + phạm vi khu đất (khối đế, viền), phẳng trên mặt đất */
  #buildFootprint() {
    const g = new THREE.Group();
    g.name = 'lod0-footprint';
    const { footprint, podium } = this.model.building;
    const flat = (poly, y, color) => {
      const geo = new THREE.ShapeGeometry(this.proj.toShape(poly));
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, y, 0);
      const pts = poly.map(([x, n]) => this.proj.toVec3(x, n, y + 0.02));
      g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 1 })),
        new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x4a463f })));
    };
    if (podium) flat(podium, 0.05, 0xe4ddcf);
    flat(footprint, 0.15, 0xb9ae9a);
    return g;
  }

  /** LOD1 dự phòng (thiếu GLB) — khối tầng đơn giản xếp chồng theo cao độ từng tầng trong CSDL */
  #buildLevelBlocks() {
    const g = new THREE.Group();
    g.name = 'lod1-level-blocks';
    const mat = new THREE.MeshStandardMaterial({ color: 0xd6d1c6, roughness: 0.85, flatShading: true, clippingPlanes: [this.clipPlane] });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x4a463f, clippingPlanes: [this.clipPlane] });
    for (const level of this.model.levels) {
      const poly = level.kind === 'PARKING' ? this.model.building.podium : this.model.building.footprint;
      const geo = this.#extrude(poly, level.height - 0.12, level.elevation);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      g.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edgeMat));
    }
    return g;
  }

  /** Sàn mờ của các tầng mà tuyến đường đi qua (hiện xuyên qua mặt cắt) */
  #buildSlabs() {
    const slabMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.95, transparent: true, opacity: 0.14, depthWrite: false });
    const edgeMat = new THREE.LineBasicMaterial({ color: PALETTE.wallEdge, transparent: true, opacity: 0.35 });
    for (const level of this.model.levels) {
      const poly = level.kind === 'PARKING' ? this.model.building.podium : this.model.building.footprint;
      const geo = this.#extrude(poly, 0.3, level.elevation - 0.3);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, slabMat), new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
      g.visible = false;
      this.slabs.set(level.id, g);
      this.group.add(g);
    }
  }

  /* ------------------------------ mô hình Blender ---------------------------- */
  async #loadShape() {
    try {
      const gltf = await gltfLoader().loadAsync(MODEL_URL.lod2);
      const scene = this.#place(gltf.scene);
      // LOD1: bản "sa bàn" một màu (kính giữ trong mờ để đọc được hình khối)
      const clay = scene.clone(true);
      clay.traverse((o) => {
        if (!o.isMesh) return;
        const glassy = [].concat(o.material).some((m) => m.transparent || /kinh|glass/i.test(m.name));
        o.material = glassy ? CLAY_GLASS : CLAY;
        o.castShadow = true;
        o.receiveShadow = true;
      });
      // LOD2–3: vật liệu gốc + mặt cắt
      scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        for (const m of [].concat(o.material)) this.#prepareDetailMaterial(m);
      });
      this.clay.add(bakeByMaterial(clay));
      const baked = bakeByMaterial(scene);
      const lod3Parts = baked.clone(false); // cùng phép dời gốc, chưa có con
      for (const mesh of [...baked.children]) if (LOD3_PARTS.test(mesh.name)) lod3Parts.add(mesh);
      this.shell.add(baked);
      this.details.add(lod3Parts);
      this.status.lod2 = 'ready';
    } catch (e) {
      console.warn('Không nạp được building_lod2.glb — dùng khối đùn từ CSDL', e);
      this.status.lod2 = 'fallback';
    }
    this.#changed();
    if (this.lod >= 3) this.#loadDetail();
  }

  /** Chi tiết LOD3 (cửa, nội thất, thiết bị) nạp lười: chỉ khi người dùng lần đầu tới LOD3 */
  async #loadDetail() {
    if (this.status.detail !== 'idle') return;
    this.status.detail = 'loading';
    this.#changed();
    try {
      const gltf = await gltfLoader().loadAsync(MODEL_URL.detail);
      const scene = this.#place(gltf.scene);
      scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        for (const m of [].concat(o.material)) this.#prepareDetailMaterial(m);
      });
      this.details.add(bakeByMaterial(scene));
      this.status.detail = 'ready';
    } catch (e) {
      console.warn('Không nạp được building_detail.glb', e);
      this.status.detail = 'error';
    }
    this.#changed();
  }

  #place(scene) {
    // GLB đã ở hệ CSDL (X Đông, Y Bắc → glTF x, -z); dời gốc về tâm bản đồ
    scene.position.set(-this.proj.center.x, 0, this.proj.center.y);
    scene.updateMatrixWorld(true);
    return scene;
  }

  #prepareDetailMaterial(m) {
    m.clippingPlanes = [this.clipPlane];
    m.clipShadows = true;
    m.side = THREE.DoubleSide; // nhìn được mặt trong tường sau khi cắt
    if (m.map) m.map.anisotropy = 8;
    setLayerOffset(m);
  }

  /* ------------------------------ cập nhật hiển thị -------------------------- */
  /**
   * @param {number} lod           0 | 1 | 2 | 3
   * @param {object} activeLevel   tầng đang xem
   * @param {Set<string>} ghosts   tầng mà tuyến đường đi qua
   * @param {boolean} cutaway      cắt mở tầng đang xem (LOD2–3)
   */
  update(lod, activeLevel, ghosts = new Set(), cutaway = true) {
    this.lod = lod;
    this.activeLevel = activeLevel;
    const glb = this.status.lod2 === 'ready';
    this.footprint.visible = lod === 0;
    this.blocks.visible = lod >= 1 && !glb; // thiếu GLB: khối tầng từ CSDL làm vỏ cho LOD1–3
    this.clay.visible = glb && lod === 1;
    this.shell.visible = glb && lod >= 2;
    this.details.visible = glb && lod >= 3;
    if (lod >= 3) this.#loadDetail();

    // LOD2–3: mặt cắt ngang tầng đang xem, bỏ mọi thứ phía trên → thấy mặt bằng, ô đỗ, tuyến đường
    const interior = lod >= 2 && cutaway;
    this.clipPlane.constant = interior ? activeLevel.elevation + Math.min(CUT_ABOVE_FLOOR, activeLevel.height - 0.2) : 1e6;

    for (const [id, slab] of this.slabs) {
      const level = this.model.levelById.get(id);
      slab.visible = interior && ghosts.has(id) && level.ordinal > activeLevel.ordinal;
    }
  }

  /** Mô hình Blender (vỏ tầng) đã sẵn sàng — tầng trong CSDL bỏ ảnh mặt bằng / tường đùn trùng lặp */
  get hasBlenderShell() { return this.status.lod2 === 'ready'; }
}
