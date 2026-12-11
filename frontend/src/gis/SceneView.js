import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PALETTE } from './three/palette.js';
import { createProjection } from './three/projection.js';
import { BuildingLayer } from './layers/BuildingLayer.js';
import { FloorLayer } from './layers/FloorLayer.js';
import { RouteLayer } from './layers/RouteLayer.js';
import { MarkerLayer } from './layers/MarkerLayer.js';
import { DeviceLayer } from './layers/DeviceLayer.js';
import { NetworkLayer } from './layers/NetworkLayer.js';
import { UserLayer } from './layers/UserLayer.js';
import { CONFIG } from '../config.js';

/** Hệ số quy đổi khoảng cách camera ↔ zoom của camera trực giao (2D) */
const ORTHO_K = 200;

/**
 * SceneView — bản đồ GIS 3D trong nhà.
 * Quản lý camera (3D phối cảnh / 2D trực giao), chọn LOD theo khoảng cách,
 * cắt lớp tầng (cutaway), các lớp dữ liệu và thao tác chọn đối tượng.
 */
export class SceneView {
  constructor(model) {
    this.model = model;
    this.proj = createProjection(model.center);
    this.listeners = new Map();
    this.floorLayers = new Map();
    this.activeLevelId = model.parkingLevels[0]?.id ?? model.levels[0].id;
    this.viewMode = '3D';
    this.lodMode = 'AUTO';
    this.currentLod = 4;
    this.lodKey = '';
    this.cutaway = true;
    this.ghostLevels = new Set();
    this.slotStates = new Map();
    this.clock = new THREE.Clock();
    this.tween = null;

    this.#initRenderer();
    this.#initScene();
    this.#initCameras();
    this.#initLayers();
    this.#initPicking();
    this.setActiveLevel(this.activeLevelId, { focus: true, instant: true });
    this.#loop();
  }

  /* ---------------------------- khởi tạo ------------------------------ */
  #initRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(window.devicePixelRatio, 1.5); // GPU tích hợp: tô điểm ảnh là nút cổ chai
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // AgX = tone mapping mặc định của Blender → màu vật liệu gần với khung nhìn Blender
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.localClippingEnabled = true; // mặt cắt tầng (LOD4)
    this.isMobile = window.matchMedia('(pointer: coarse)').matches;
    this.renderer.shadowMap.enabled = !this.isMobile;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Tòa nhà và mặt trời đứng yên → chỉ vẽ lại shadow map khi đổi LOD / tầng / mặt cắt (#applyLod)
    this.renderer.shadowMap.autoUpdate = false;
    this.dom = this.renderer.domElement;
    this.dom.className = 'scene-canvas';
    this.resizeObserver = new ResizeObserver(() => this.#resize());
  }

  #initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.background);
    this.scene.fog = new THREE.Fog(PALETTE.background, 700, 1800); // xa đủ để LOD0–1 (camera > 300 m) vẫn rõ
    // Ánh sáng môi trường (IBL) cho vật liệu PBR xuất từ Blender (Principled BSDF → glTF)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfbf, 0.9));
    const sun = new THREE.DirectionalLight(0xfff6e8, 2.2);
    sun.position.set(110, 180, 70);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 10, far: 450 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun, sun.target);
  }

  #initCameras() {
    this.perspective = new THREE.PerspectiveCamera(45, 1, 0.5, 2500);
    this.perspective.position.set(70, 95, 110);
    this.ortho = new THREE.OrthographicCamera(-60, 60, 40, -40, 0.5, 2500);
    this.camera = this.perspective;
    this.controls = this.#makeControls(this.perspective);
  }

  #makeControls(camera) {
    const c = new OrbitControls(camera, this.dom);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.screenSpacePanning = true;
    c.maxPolarAngle = Math.PI * 0.47;
    c.minDistance = 12;
    c.maxDistance = 900;
    c.addEventListener('end', () => this.#setLowRes(false));
    c.addEventListener('start', () => {
      this.#setLowRes(true);
      this.tween = null;
      // Người dùng tự kéo bản đồ khi đang dẫn đường → tạm thôi bám theo
      if (this.follow && !this.follow.paused) { this.follow.paused = true; this.emit('followchange', false); }
    });
    return c;
  }

  /** Người dùng kéo / cuộn → vẽ ở ~70% độ phân giải cho mượt; thả tay 0,3 s thì nét lại (đuôi quán tính đã chậm) */
  #setLowRes(on) {
    clearTimeout(this.settleTimer);
    if (on) {
      if (!this.lowRes) this.renderer.setPixelRatio(this.pixelRatio * 0.7);
      this.lowRes = true;
      return;
    }
    this.settleTimer = setTimeout(() => {
      this.lowRes = false;
      this.renderer.setPixelRatio(this.pixelRatio);
    }, 300);
  }

  #initLayers() {
    this.building = new BuildingLayer(this.model, this.proj);
    this.building.onChange(() => this.#applyLod(true));
    this.route = new RouteLayer(this.proj);
    this.markers = new MarkerLayer(this.proj);
    this.devices = new DeviceLayer(this.model, this.proj);
    this.network = new NetworkLayer(this.model, this.proj);
    this.user = new UserLayer(this.proj);
    this.floorsGroup = new THREE.Group();
    this.scene.add(this.building.group, this.floorsGroup, this.route.group, this.markers.group, this.devices.group, this.network.group, this.user.group);
  }

  #initPicking() {
    this.raycaster = new THREE.Raycaster();
    let down = null;
    this.dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.dom.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      this.#pick(e);
    });
  }

  #pick(e) {
    const rect = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const floor = this.floorLayers.get(this.activeLevelId);
    if (!floor || this.currentLod < 4) return;
    const hit = this.raycaster.intersectObjects(floor.pickables(), false)[0];
    if (!hit) { this.emit('emptyclick'); return; }
    if (hit.object.userData.kind === 'slots') this.emit('slotclick', hit.object.userData.slotIds[hit.instanceId]);
    else if (hit.object.userData.kind === 'space') this.emit('spaceclick', hit.object.userData.spaceId);
  }

  /* ---------------------------- sự kiện ------------------------------- */
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit(event, payload) {
    this.listeners.get(event)?.forEach((fn) => fn(payload));
  }

  /* ---------------------------- gắn vào DOM --------------------------- */
  mount(container) {
    container.appendChild(this.dom);
    this.resizeObserver.disconnect();
    this.resizeObserver.observe(container);
    this.#resize();
  }

  #resize() {
    const parent = this.dom.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || 1;
    const h = parent.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.perspective.aspect = w / h;
    this.#applyViewOffset(w, h);
    this.perspective.updateProjectionMatrix();
    const half = 70;
    this.ortho.left = -half * (w / h);
    this.ortho.right = half * (w / h);
    this.ortho.top = half;
    this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
  }

  /**
   * Vùng bị giao diện che (px): bảng điều khiển, banner… Tâm khung nhìn dời vào phần bản đồ còn trống
   * để vị trí người dùng / điểm được căn giữa không nằm dưới bảng.
   */
  setViewInsets(insets = null) {
    this.viewInsets = insets;
    this.#resize();
  }

  #applyViewOffset(w, h) {
    const i = this.viewInsets;
    if (!i) { this.perspective.clearViewOffset(); return; }
    const dx = ((i.right ?? 0) - (i.left ?? 0)) / 2;
    const dy = ((i.bottom ?? 0) - (i.top ?? 0)) / 2;
    this.perspective.setViewOffset(w, h, dx, dy, w, h);
  }

  /* ---------------------------- tầng & LOD ---------------------------- */
  get activeLevel() { return this.model.levelById.get(this.activeLevelId); }

  #floor(levelId) {
    if (!this.floorLayers.has(levelId)) {
      const layer = new FloorLayer(this.model, this.model.levelById.get(levelId), this.proj);
      layer.applySlotStates(this.slotStates);
      this.floorLayers.set(levelId, layer);
      this.floorsGroup.add(layer.group);
    }
    return this.floorLayers.get(levelId);
  }

  setActiveLevel(levelId, { focus = true, instant = false } = {}) {
    if (!this.model.levelById.has(levelId)) return;
    this.activeLevelId = levelId;
    const active = this.#floor(levelId);
    for (const [id, layer] of this.floorLayers) layer.group.visible = id === levelId;
    active.highlightSlot(this.highlightSlotId, this.slotStates);
    if (this.highlightSpaceId) active.highlightSpace(this.highlightSpaceId);
    this.devices.show(levelId, this.slotStates);
    if (this.network.group.visible) this.network.show(levelId);
    if (focus) this.focusLevel(levelId, { instant });
    this.#applyLod(true);
    this.emit('levelchange', levelId);
  }

  focusLevel(levelId, { instant = false, distance = 120 } = {}) {
    if (this.following) return; // đang dẫn đường: camera bám theo người dùng
    const level = this.model.levelById.get(levelId);
    const poly = level.kind === 'PARKING' ? this.model.building.podium : this.model.building.footprint;
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    this.focusOn({ x: c.x, y: c.y, z: level.elevation }, { distance, instant });
  }

  /** Đưa camera tới một điểm (toạ độ CSDL) */
  focusOn({ x, y, z }, { distance = 60, instant = false } = {}) {
    const target = this.proj.toVec3(x, y, z);
    const dir = this.viewMode === '2D'
      ? new THREE.Vector3(0, 1, 0.0001)
      : this.camera.position.clone().sub(this.controls.target).normalize();
    if (this.viewMode === '3D' && dir.y < 0.35) dir.set(0.45, 0.7, 0.55).normalize();
    const pos = target.clone().add(dir.multiplyScalar(distance));
    if (this.viewMode === '2D') this.#setOrthoZoomForDistance(distance);
    if (instant) {
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.controls.update();
    } else {
      this.tween = { fromT: this.controls.target.clone(), toT: target, fromP: this.camera.position.clone(), toP: pos, t: 0 };
    }
  }

  #setOrthoZoomForDistance(distance) {
    this.ortho.zoom = ORTHO_K / Math.max(distance, 20);
    this.ortho.updateProjectionMatrix();
  }

  setViewMode(mode) {
    if (mode === this.viewMode) return;
    this.viewMode = mode;
    const target = this.controls.target.clone();
    const dist = this.#cameraDistance();
    this.controls.dispose();
    if (mode === '2D') {
      this.camera = this.ortho;
      this.ortho.position.copy(target).add(new THREE.Vector3(0, 400, 0.001));
      this.#setOrthoZoomForDistance(dist);
      this.controls = this.#makeControls(this.ortho);
      this.controls.enableRotate = false;
    } else {
      this.camera = this.perspective;
      this.perspective.position.copy(target).add(new THREE.Vector3(0.45, 0.7, 0.55).normalize().multiplyScalar(dist));
      this.controls = this.#makeControls(this.perspective);
    }
    this.controls.target.copy(target);
    this.controls.update();
    this.#applyLod(true);
  }

  setLodMode(mode) {
    this.lodMode = mode;
    this.#applyLod(true);
  }

  #cameraDistance() {
    if (this.camera.isOrthographicCamera) return ORTHO_K / this.ortho.zoom;
    return this.camera.position.distanceTo(this.controls.target);
  }

  /** Độ cao camera so với mặt đất (m, cao độ 0 = sàn tầng 1) */
  get cameraAltitude() {
    return this.camera.position.y;
  }

  /**
   * LOD theo độ cao camera so với mặt đất (CONFIG.lod):
   *   ≤ interiorBelow (100 m) → LOD4 nội thất   (cắt mở tầng đang xem: ô đỗ, phòng, tuyến đường)
   *   ≤ detailBelow   (180 m) → LOD3 kiến trúc  (vật liệu Blender, ban công, chi tiết mặt ngoài)
   *   ≤ shapeBelow    (300 m) → LOD2 có mái     (hình khối Blender, một màu)
   *   ≤ blockBelow    (450 m) → LOD1 khối       (đùn footprint, mái phẳng)
   *   cao hơn                 → LOD0 dấu chân   (footprint + khối đế, phẳng)
   * Có vùng đệm (hysteresis) quanh mỗi ngưỡng để không nhấp nháy khi camera đứng sát ngưỡng.
   * Chế độ 2D luôn là LOD4 (mặt bằng tầng).
   */
  #computeLod() {
    if (this.lodMode !== 'AUTO') return Number(this.lodMode);
    if (this.viewMode === '2D') return 4;
    const { interiorBelow, detailBelow, shapeBelow, blockBelow, hysteresis } = CONFIG.lod;
    const alt = this.cameraAltitude;
    const cur = this.currentLod;
    const pad = (edge, finerNow) => edge + (finerNow ? hysteresis : -hysteresis);
    if (alt <= pad(interiorBelow, cur === 4)) return 4;
    if (alt <= pad(detailBelow, cur >= 3)) return 3;
    if (alt <= pad(shapeBelow, cur >= 2)) return 2;
    if (alt <= pad(blockBelow, cur >= 1)) return 1;
    return 0;
  }

  #applyLod(force = false) {
    const lod = this.#computeLod();
    const near = lod === 4 && this.#cameraDistance() < CONFIG.lod.devicesBelow;
    const key = `${lod}:${near}`;
    if (!force && key === this.lodKey) return;
    const lodChanged = lod !== this.currentLod;
    this.lodKey = key;
    this.currentLod = lod;
    this.building.update(lod, this.activeLevel, this.ghostLevels, this.cutaway);
    this.renderer.shadowMap.needsUpdate = true;
    const floor = this.floorLayers.get(this.activeLevelId);
    if (floor) {
      floor.group.visible = lod === 4;
      floor.setDetail(lod, { blenderShell: this.building.hasBlenderShell });
    }
    this.devices.group.visible = near;
    if (lodChanged || force) this.emit('lod', lod);
  }

  /** Bật / tắt mặt cắt tầng đang xem ở LOD4 (tắt = thấy toàn bộ tòa nhà chi tiết) */
  setCutaway(on) {
    this.cutaway = on;
    this.#applyLod(true);
  }

  /* ---------------------------- dữ liệu động -------------------------- */
  applySlotStates(states) {
    this.slotStates = states;
    for (const layer of this.floorLayers.values()) layer.applySlotStates(states);
    this.floorLayers.get(this.activeLevelId)?.highlightSlot(this.highlightSlotId, states);
    if (this.currentLod >= 4) this.devices.show(this.activeLevelId, states);
  }

  highlightSlot(slotId) {
    this.highlightSlotId = slotId;
    for (const layer of this.floorLayers.values()) layer.highlightSlot(slotId, this.slotStates);
  }

  highlightSpace(spaceId) {
    this.highlightSpaceId = spaceId;
    for (const layer of this.floorLayers.values()) layer.highlightSpace(spaceId);
  }

  setMarkers(markers) { this.markers.set(markers); }

  setJourney(journey) {
    this.route.setJourney(journey);
    this.ghostLevels = new Set(journey ? journey.legs.flatMap((l) => l.plan.points.map((p) => p.level)) : []);
    this.#applyLod(true);
  }

  highlightStep(step) { this.route.highlightStep(step); }

  showNetwork(visible) {
    this.network.group.visible = visible;
    if (visible) this.network.show(this.activeLevelId);
  }

  /** Bao trọn tuyến đường trong khung nhìn */
  fitJourney() {
    const box = this.route.bounds();
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const p = this.proj.fromVec3(center);
    this.focusOn(p, { distance: Math.max(60, size * 1.1) });
  }

  resetNorth() {
    const t = this.controls.target;
    const d = this.#cameraDistance();
    const h = this.viewMode === '2D' ? new THREE.Vector3(0, 1, 0.0001) : new THREE.Vector3(0, 0.75, 0.66).normalize();
    this.tween = { fromT: t.clone(), toT: t.clone(), fromP: this.camera.position.clone(), toP: t.clone().add(h.multiplyScalar(d)), t: 0 };
  }

  /** Góc phương vị camera (độ) — dùng cho la bàn */
  heading() {
    const v = this.camera.position.clone().sub(this.controls.target);
    return (Math.atan2(v.x, v.z) * 180) / Math.PI;
  }

  /* ---------------------------- dẫn đường trực tiếp ------------------ */
  /**
   * Vị trí người dùng (chấm xanh). pose = { x, y, z, level, heading, course, accuracy, offRoute } | null
   * Khi đang bám theo: camera đặt phía sau, hướng tuyến (course) quay lên trên màn hình.
   */
  setUserPose(pose) {
    this.user.set(pose);
    if (!pose) return;
    if (this.follow) {
      this.follow.pose = pose;
      if (pose.course != null) this.follow.heading = pose.course;
    }
  }

  /** Bật/tắt camera bám theo người dùng */
  setFollow(on, { distance = 34, pitchDeg = 52 } = {}) {
    this.follow = on ? { paused: false, pose: this.follow?.pose ?? null, heading: this.follow?.heading ?? 0, distance, pitch: (pitchDeg * Math.PI) / 180, yaw: null } : null;
    if (on) this.tween = null;
    this.emit('followchange', Boolean(on));
  }

  /** Quay lại bám theo sau khi người dùng kéo bản đồ */
  resumeFollow() {
    if (!this.follow) return;
    this.follow.paused = false;
    this.emit('followchange', true);
  }

  get following() { return Boolean(this.follow && !this.follow.paused); }

  /** Làm mờ phần tuyến đã đi */
  setRouteProgress(legIndex, s) { this.route.setProgress(legIndex, s); }

  #updateFollow(dt) {
    const f = this.follow;
    if (!f || f.paused || !f.pose) return;
    const target = this.proj.toVec3(f.pose.x, f.pose.y, f.pose.z);
    const k = 1 - Math.exp(-dt * 3.5);
    if (this.viewMode === '2D') {
      const pos = target.clone().add(new THREE.Vector3(0, 400, 0.001));
      this.controls.target.lerp(target, k);
      this.camera.position.lerp(pos, k);
      return;
    }
    // Hướng tuyến → góc phương vị camera (xoay mượt theo đường ngắn nhất)
    const want = (f.heading * Math.PI) / 180;
    if (f.yaw == null) f.yaw = want;
    f.yaw += Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * (1 - Math.exp(-dt * 2.2));
    const fwd = new THREE.Vector3(Math.sin(f.yaw), 0, -Math.cos(f.yaw));
    const lookAt = target.clone().addScaledVector(fwd, f.distance * 0.28); // người dùng ở 1/3 dưới màn hình
    const pos = lookAt.clone()
      .addScaledVector(fwd, -f.distance * Math.cos(f.pitch))
      .add(new THREE.Vector3(0, f.distance * Math.sin(f.pitch), 0));
    this.controls.target.lerp(lookAt, k);
    this.camera.position.lerp(pos, k);
  }

  /* ---------------------------- vòng lặp ------------------------------ */
  #loop() {
    requestAnimationFrame(() => this.#loop());
    if (!this.dom.isConnected) return;
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    if (this.tween) {
      this.tween.t = Math.min(1, this.tween.t + dt / 0.7);
      const k = 1 - (1 - this.tween.t) ** 3;
      this.controls.target.lerpVectors(this.tween.fromT, this.tween.toT, k);
      this.camera.position.lerpVectors(this.tween.fromP, this.tween.toP, k);
      if (this.tween.t >= 1) this.tween = null;
    }
    this.#updateFollow(dt);
    this.controls.update();
    if (this.camera.isPerspectiveCamera) {
      // near tỉ lệ theo khoảng cách: giữ độ chính xác depth khi nhìn xa (lớp sàn / mặt đất chỉ cách nhau 1–3 cm)
      const near = THREE.MathUtils.clamp(this.#cameraDistance() * 0.02, 0.5, 20);
      if (Math.abs(near - this.camera.near) > this.camera.near * 0.1) {
        this.camera.near = near;
        this.camera.updateProjectionMatrix();
      }
    }
    this.route.tick(t);
    this.markers.tick(t);
    this.user.tick(t, dt);
    this.#applyLod();
    this.emit('frame', this.heading());
    this.renderer.render(this.scene, this.camera);
  }
}
