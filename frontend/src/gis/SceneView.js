import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PALETTE } from './three/palette.js';
import { createProjection } from './three/projection.js';
import { BuildingLayer } from './layers/BuildingLayer.js';
import { FloorLayer } from './layers/FloorLayer.js';
import { RouteLayer } from './layers/RouteLayer.js';
import { MarkerLayer } from './layers/MarkerLayer.js';
import { DeviceLayer } from './layers/DeviceLayer.js';
import { NetworkLayer } from './layers/NetworkLayer.js';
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
    this.currentLod = 2;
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.dom = this.renderer.domElement;
    this.dom.className = 'scene-canvas';
    this.resizeObserver = new ResizeObserver(() => this.#resize());
  }

  #initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.background);
    this.scene.fog = new THREE.Fog(PALETTE.background, 380, 900);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfbf, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(120, 220, 90);
    this.scene.add(sun);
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
    c.maxDistance = 700;
    c.addEventListener('start', () => { this.tween = null; });
    return c;
  }

  #initLayers() {
    this.building = new BuildingLayer(this.model, this.proj);
    this.route = new RouteLayer(this.proj);
    this.markers = new MarkerLayer(this.proj);
    this.devices = new DeviceLayer(this.model, this.proj);
    this.network = new NetworkLayer(this.model, this.proj);
    this.floorsGroup = new THREE.Group();
    this.scene.add(this.building.group, this.floorsGroup, this.route.group, this.markers.group, this.devices.group, this.network.group);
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
    if (!floor || this.currentLod < 2) return;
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
    this.perspective.updateProjectionMatrix();
    const half = 70;
    this.ortho.left = -half * (w / h);
    this.ortho.right = half * (w / h);
    this.ortho.top = half;
    this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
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

  #computeLod() {
    if (this.lodMode !== 'AUTO') return Number(this.lodMode);
    if (this.viewMode === '2D') return 2;
    const d = this.#cameraDistance();
    if (d > CONFIG.lod.lod0From) return 0;
    if (d > CONFIG.lod.lod1From) return 1;
    if (d < CONFIG.lod.lod3Below) return 3;
    return 2;
  }

  #applyLod(force = false) {
    const lod = this.#computeLod();
    if (!force && lod === this.currentLod) return;
    this.currentLod = lod;
    this.building.update(lod, this.activeLevel, this.ghostLevels);
    const floor = this.floorLayers.get(this.activeLevelId);
    if (floor) {
      floor.group.visible = lod >= 1;
      floor.setDetail(lod);
    }
    this.devices.group.visible = lod >= 3;
    this.emit('lod', lod);
  }

  /* ---------------------------- dữ liệu động -------------------------- */
  applySlotStates(states) {
    this.slotStates = states;
    for (const layer of this.floorLayers.values()) layer.applySlotStates(states);
    this.floorLayers.get(this.activeLevelId)?.highlightSlot(this.highlightSlotId, states);
    if (this.currentLod >= 3) this.devices.show(this.activeLevelId, states);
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
    this.controls.update();
    this.route.tick(t);
    this.markers.tick(t);
    this.#applyLod();
    this.emit('frame', this.heading());
    this.renderer.render(this.scene, this.camera);
  }
}
