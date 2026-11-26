import * as THREE from 'three';
import { PALETTE } from '../three/palette.js';
import { CONFIG } from '../../config.js';

/**
 * Lớp tòa nhà — LOD0 (khối tháp + khối đế) và LOD1 (sàn từng tầng).
 * Có thể thay khối dựng thủ tục bằng GLB xuất từ Blender (VITE_USE_GLB=true).
 */
export class BuildingLayer {
  constructor(model, projection) {
    this.model = model;
    this.proj = projection;
    this.group = new THREE.Group();
    this.group.name = 'building';
    this.slabs = new Map();
    this.#buildMassing();
    this.#buildSlabs();
    if (CONFIG.useGlb) this.#tryLoadGlb();
  }

  #extrude(polygon, depth, baseZ) {
    const geo = new THREE.ExtrudeGeometry(this.proj.toShape(polygon), { depth, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, baseZ, 0);
    return geo;
  }

  #buildMassing() {
    const { building, levels } = this.model;
    const top = levels.at(-1);
    const towerH = top.elevation + top.height;

    this.massing = new THREE.Group();
    const towerGeo = this.#extrude(building.footprint, towerH, 0);
    this.towerMat = new THREE.MeshStandardMaterial({ color: PALETTE.glass, transparent: true, opacity: 0.85, roughness: 0.35, metalness: 0.1 });
    this.massing.add(new THREE.Mesh(towerGeo, this.towerMat));

    // Vạch tầng trên khối tháp (đọc được số tầng ở LOD0)
    const bands = new THREE.Group();
    const bandMat = new THREE.LineBasicMaterial({ color: PALETTE.wallEdge, transparent: true, opacity: 0.5 });
    for (const l of levels.filter((x) => x.elevation > 0)) {
      const pts = building.footprint.map(([x, y]) => this.proj.toVec3(x, y, l.elevation));
      pts.push(pts[0]);
      bands.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), bandMat));
    }
    this.massing.add(bands);

    const podiumBase = Math.min(...levels.map((l) => l.elevation));
    const podiumGeo = this.#extrude(building.podium, -podiumBase, podiumBase);
    this.podiumMat = new THREE.MeshStandardMaterial({ color: PALETTE.podium, transparent: true, opacity: 0.55, roughness: 0.9 });
    this.massing.add(new THREE.Mesh(podiumGeo, this.podiumMat));

    // Mặt đất xung quanh
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(260, 64),
      new THREE.MeshStandardMaterial({ color: PALETTE.ground, transparent: true, opacity: 0.6, roughness: 1 }),
    );
    ground.rotateX(-Math.PI / 2);
    ground.position.y = -0.05;
    this.ground = ground;
    this.group.add(ground);

    // Đường bao tháp (ngữ cảnh khi xem nội thất)
    this.outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(towerGeo, 30),
      new THREE.LineBasicMaterial({ color: PALETTE.wallEdge, transparent: true, opacity: 0.18 }),
    );
    this.group.add(this.massing, this.outline);
  }

  #buildSlabs() {
    const slabMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.95 });
    const edgeMat = new THREE.LineBasicMaterial({ color: PALETTE.wallEdge, transparent: true, opacity: 0.45 });
    for (const level of this.model.levels) {
      const poly = level.kind === 'PARKING' ? this.model.building.podium : this.model.building.footprint;
      const geo = this.#extrude(poly, 0.3, level.elevation - 0.3);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, slabMat.clone())); // material riêng: độ trong suốt khác nhau theo tầng
      g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
      g.userData.levelId = level.id;
      this.slabs.set(level.id, g);
      this.group.add(g);
    }
  }

  async #tryLoadGlb() {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync('/models/building_lod0.glb');
      this.massing.clear();
      this.massing.add(gltf.scene);
    } catch (e) {
      console.warn('Không nạp được GLB LOD0, dùng khối dựng thủ tục', e);
    }
  }

  /**
   * @param {number} lod           LOD hiện hành
   * @param {object} activeLevel   tầng đang xem
   * @param {Set<string>} ghosts   tầng cần hiện mờ (tầng mà tuyến đường đi qua)
   */
  update(lod, activeLevel, ghosts = new Set()) {
    this.massing.visible = lod === 0;
    this.outline.visible = lod > 0;
    for (const [id, slab] of this.slabs) {
      const level = this.model.levelById.get(id);
      const below = level.ordinal < activeLevel.ordinal;
      const isActive = id === activeLevel.id;
      slab.visible = lod > 0 && !isActive && (below || ghosts.has(id));
      const ghost = ghosts.has(id) && !below;
      const mat = slab.children[0].material;
      mat.transparent = ghost;
      mat.opacity = ghost ? 0.12 : 1;
      mat.depthWrite = !ghost; // sàn "ma" không che các tầng bên dưới
    }
  }
}
