import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { PALETTE } from '../three/palette.js';

/**
 * Lớp tòa nhà với 3 mức chi tiết tách bạch:
 *
 *   LOD1 – Khối hộp   : hộp bao của tháp và khối đế (dựng từ CSDL), mặt phẳng, một màu.
 *   LOD2 – Hình dáng  : vỏ từng tầng xuất từ Blender (building_lod2.glb) tô một màu
 *                       như mô hình sa bàn — thấy hình khối, ban công, mái, lối xuống hầm.
 *   LOD3 – Chi tiết   : cùng vỏ đó với vật liệu gốc của Blender + building_detail.glb
 *                       (nội thất, thiết bị mái, thiết bị an toàn, vạch sơn) và cắt mở
 *                       tại tầng đang xem để nhìn thấy bên trong.
 *
 * Mô hình GLB đã được khớp sẵn về hệ toạ độ CSDL bởi tools/blender/export_web.py;
 * ở đây chỉ dời gốc về tâm bản đồ (projection.center).
 */
const MODEL_URL = { lod2: '/models/building_lod2.glb', detail: '/models/building_detail.glb' };
const CLAY = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.92, metalness: 0 });
const CLAY_GLASS = new THREE.MeshStandardMaterial({ color: 0xc9d6dc, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.55 });
const CUT_ABOVE_FLOOR = 1.7; // m — mặt cắt ngang tầng đang xem (kiểu mặt bằng kiến trúc)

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
    this.lod1 = this.#buildBlocks();
    this.lod2 = new THREE.Group();
    this.lod2.name = 'lod2-shape';
    this.lod3 = new THREE.Group();
    this.lod3.name = 'lod3-detail';
    this.fallback = this.#buildExtrudedShape(); // khi chưa / không nạp được GLB
    this.lod2.add(this.fallback);
    this.#buildSlabs();
    this.group.add(this.lod1, this.lod2, this.lod3);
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

  get #towerTop() {
    const top = this.model.levels.at(-1);
    return top.elevation + top.height;
  }

  get #basementBottom() {
    return Math.min(...this.model.levels.map((l) => l.elevation));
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

  /** LOD1 — khối hộp: hộp bao (AABB) của tháp và khối đế */
  #buildBlocks() {
    const g = new THREE.Group();
    g.name = 'lod1-blocks';
    const box = (poly, z0, z1, color) => {
      const xs = poly.map((p) => p[0]);
      const ys = poly.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const geo = new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }));
      mesh.position.copy(this.proj.toVec3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
      mesh.castShadow = true;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x4a463f }));
      edges.position.copy(mesh.position);
      g.add(mesh, edges);
    };
    const { building } = this.model;
    box(building.footprint, 0, this.#towerTop, 0xd6d1c6);
    box(building.podium, this.#basementBottom, 0, 0x8e877a);
    return g;
  }

  /** Dự phòng LOD2 khi chưa có GLB: đùn footprint thật + vạch tầng */
  #buildExtrudedShape() {
    const g = new THREE.Group();
    const { building, levels } = this.model;
    g.add(new THREE.Mesh(this.#extrude(building.footprint, this.#towerTop, 0), CLAY));
    const bandMat = new THREE.LineBasicMaterial({ color: PALETTE.wallEdge, transparent: true, opacity: 0.45 });
    for (const l of levels.filter((x) => x.elevation > 0)) {
      const pts = building.footprint.map(([x, y]) => this.proj.toVec3(x, y, l.elevation));
      pts.push(pts[0]);
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), bandMat));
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
      // LOD2: bản "sa bàn" một màu (kính giữ trong mờ để đọc được hình khối)
      const clay = scene.clone(true);
      clay.traverse((o) => {
        if (!o.isMesh) return;
        const glassy = [].concat(o.material).some((m) => m.transparent || /kinh|glass/i.test(m.name));
        o.material = glassy ? CLAY_GLASS : CLAY;
        o.castShadow = true;
        o.receiveShadow = true;
      });
      // LOD3: vật liệu gốc + mặt cắt
      scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        for (const m of [].concat(o.material)) this.#prepareDetailMaterial(m);
      });
      this.fallback.removeFromParent();
      this.lod2.add(clay);
      this.lod3.add(scene);
      this.status.lod2 = 'ready';
    } catch (e) {
      console.warn('Không nạp được building_lod2.glb — dùng khối đùn từ CSDL', e);
      this.status.lod2 = 'fallback';
    }
    this.#changed();
    if (this.lod >= 3) this.#loadDetail();
  }

  /** Chi tiết LOD3 nạp lười: chỉ khi người dùng lần đầu tới LOD3 */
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
      this.lod3.add(scene);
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
  }

  /* ------------------------------ cập nhật hiển thị -------------------------- */
  /**
   * @param {number} lod           1 | 2 | 3
   * @param {object} activeLevel   tầng đang xem
   * @param {Set<string>} ghosts   tầng mà tuyến đường đi qua
   * @param {boolean} cutaway      cắt mở tầng đang xem (LOD3)
   */
  update(lod, activeLevel, ghosts = new Set(), cutaway = true) {
    this.lod = lod;
    this.activeLevel = activeLevel;
    this.lod1.visible = lod === 1;
    this.lod2.visible = lod === 2 || (lod === 3 && this.status.lod2 !== 'ready');
    this.lod3.visible = lod === 3;
    if (lod === 3) this.#loadDetail();

    // Mặt cắt ngang tầng đang xem: bỏ mọi thứ phía trên → thấy nội thất, ô đỗ, tuyến đường
    const clipY = lod === 3 && cutaway ? activeLevel.elevation + Math.min(CUT_ABOVE_FLOOR, activeLevel.height - 0.2) : 1e6;
    this.clipPlane.constant = clipY;

    for (const [id, slab] of this.slabs) {
      const level = this.model.levelById.get(id);
      slab.visible = lod === 3 && cutaway && ghosts.has(id) && level.ordinal > activeLevel.ordinal;
    }
  }

  /** Mô hình Blender (vỏ tầng) đã sẵn sàng — tầng trong CSDL bỏ ảnh mặt bằng / tường đùn trùng lặp */
  get hasBlenderShell() { return this.status.lod2 === 'ready'; }
}
