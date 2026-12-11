import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { PALETTE } from '../three/palette.js';
import { bakeByMaterial } from '../three/bake.js';

/**
 * Lớp tòa nhà theo các mức LOD của CityGML:
 *
 *   LOD0 – Dấu chân   : footprint tháp + khối đế (CSDL) vẽ phẳng trên mặt đất.
 *   LOD1 – Khối       : đùn footprint thật của tháp (CSDL) theo chiều cao, mái phẳng.
 *   LOD2 – Có mái     : vỏ từng tầng xuất từ Blender (building_lod2.glb) tô một màu
 *                       như sa bàn — hình khối thật, mái, sân, lối xuống hầm.
 *   LOD3 – Kiến trúc  : cùng vỏ đó với vật liệu gốc + building_detail.glb (ban công,
 *                       chi tiết mặt ngoài, thiết bị mái) — nhìn từ ngoài, không cắt.
 *   LOD4 – Nội thất   : như LOD3 nhưng cắt mở tại tầng đang xem để thấy không gian trong nhà
 *                       (ô đỗ, phòng, tuyến đường do FloorLayer vẽ từ CSDL).
 *
 * Thiếu GLB → LOD2–4 dùng khối LOD1 làm vỏ (vẫn chạy được, chỉ kém chi tiết).
 *
 * Mô hình GLB đã được khớp sẵn về hệ toạ độ CSDL bởi tools/blender/export_web.py;
 * ở đây chỉ dời gốc về tâm bản đồ (projection.center). Mesh được gộp theo vật liệu khi nạp (bakeByMaterial).
 */
const MODEL_URL = { lod2: '/models/building_lod2.glb', detail: '/models/building_detail.glb' };
// Lambert: rẻ hơn PBR nhiều (không lấy mẫu env map) — đủ cho bản sa bàn một màu
const CLAY = new THREE.MeshLambertMaterial({ color: 0xf4f1ea, emissive: 0x4a4740 }); // emissive bù phần sáng của env map
const CLAY_GLASS = new THREE.MeshLambertMaterial({ color: 0xc9d6dc, transparent: true, opacity: 0.55 });
const CUT_ABOVE_FLOOR = 1.7; // m — mặt cắt ngang tầng đang xem (kiểu mặt bằng kiến trúc)

/**
 * Lớp phủ cố ý nằm sát / trùng mặt phẳng với lớp dưới trong mô hình Blender (đo được 0–3 cm):
 * hoàn thiện sàn trên sàn bê tông, sàn gỗ trên hoàn thiện, kính trong mặt tường; ngoài sân:
 * cỏ < gạch lát < đường nhựa < lối đi bộ, sơn trắng < vạch làn, sơn thoát hiểm, vùng điểm tập kết.
 * Đẩy lớp trên về phía camera bằng polygonOffset để hết nhấp nháy (z-fighting). Hạng cao hơn = nằm trên.
 */
const LAYER_ON_TOP = [
  [/^(Diem_TapKet|Tuyen_Xe|ThoatHiem_XanhLa)/i, 4],
  [/^(Loi_DiBo|Son_Trang)/i, 3],
  [/^(Kinh|CT_San|Duong_Nhua)/i, 2],
  [/^(Can_|HanhLang|Sanh_|Shop_San|San_Lat_Gach)/i, 1],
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
    this.lod0 = this.#buildFootprint();
    this.lod1 = this.#buildBlock();
    this.lod2 = new THREE.Group();
    this.lod2.name = 'lod2-shape';
    this.lod3 = new THREE.Group();
    this.lod3.name = 'lod3-detail';
    this.#buildSlabs();
    this.group.add(this.lod0, this.lod1, this.lod2, this.lod3);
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
      new THREE.MeshLambertMaterial({ color: PALETTE.ground, clippingPlanes: [this.clipPlane] }), // phủ cả màn hình ở mọi LOD → giữ rẻ
    );
    ground.rotateX(-Math.PI / 2);
    ground.position.y = -0.35;
    ground.receiveShadow = true;
    this.ground = ground;
    this.group.add(ground);
  }

  /** LOD0 — dấu chân (CityGML): footprint tháp (tô đặc) + khối đế (phạm vi khu đất), phẳng trên mặt đất */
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

  /** LOD1 — khối (CityGML): đùn footprint thật của tháp tới đỉnh mái, mái phẳng, viền cạnh */
  #buildBlock() {
    const g = new THREE.Group();
    g.name = 'lod1-block';
    const geo = this.#extrude(this.model.building.footprint, this.#towerTop, 0);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd6d1c6, roughness: 0.85, flatShading: true }));
    mesh.castShadow = true;
    g.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: 0x4a463f })));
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
      this.lod2.add(bakeByMaterial(clay));
      this.lod3.add(bakeByMaterial(scene));
      this.status.lod2 = 'ready';
    } catch (e) {
      console.warn('Không nạp được building_lod2.glb — dùng khối đùn từ CSDL', e);
      this.status.lod2 = 'fallback';
    }
    this.#changed();
    if (this.lod >= 3) this.#loadDetail();
  }

  /** Chi tiết (ban công, thiết bị, nội thất) nạp lười: chỉ khi người dùng lần đầu tới LOD3 */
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
      this.lod3.add(bakeByMaterial(scene));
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
   * @param {number} lod           0 | 1 | 2 | 3 | 4
   * @param {object} activeLevel   tầng đang xem
   * @param {Set<string>} ghosts   tầng mà tuyến đường đi qua
   * @param {boolean} cutaway      cắt mở tầng đang xem (LOD4)
   */
  update(lod, activeLevel, ghosts = new Set(), cutaway = true) {
    this.lod = lod;
    this.activeLevel = activeLevel;
    const shell = this.status.lod2 === 'ready';
    this.lod0.visible = lod === 0;
    this.lod1.visible = lod === 1 || (!shell && lod >= 1); // thiếu GLB: khối LOD1 làm vỏ cho LOD2–4
    this.lod2.visible = shell && lod === 2;
    this.lod3.visible = shell && lod >= 3;
    if (lod >= 3) this.#loadDetail();

    // LOD4: mặt cắt ngang tầng đang xem, bỏ mọi thứ phía trên → thấy nội thất, ô đỗ, tuyến đường
    const interior = lod === 4 && cutaway;
    this.clipPlane.constant = interior ? activeLevel.elevation + Math.min(CUT_ABOVE_FLOOR, activeLevel.height - 0.2) : 1e6;

    for (const [id, slab] of this.slabs) {
      const level = this.model.levelById.get(id);
      slab.visible = interior && ghosts.has(id) && level.ordinal > activeLevel.ordinal;
    }
  }

  /** Mô hình Blender (vỏ tầng) đã sẵn sàng — tầng trong CSDL bỏ ảnh mặt bằng / tường đùn trùng lặp */
  get hasBlenderShell() { return this.status.lod2 === 'ready'; }
}
