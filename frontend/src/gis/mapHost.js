import { SceneView } from './SceneView.js';
import { appStore } from '../state/appStore.js';

/**
 * Một SceneView duy nhất dùng chung cho mọi trang (khởi tạo WebGL tốn kém).
 * Trang nào cần bản đồ thì "mượn" canvas bằng mapHost.attach(container).
 * mapHost đồng bộ một chiều từ appStore → bản đồ (tầng, chế độ, LOD, trạng thái ô).
 */
let view = null;

export function initMapHost(model) {
  view = new SceneView(model);
  if (import.meta.env.DEV) window.__parkgoMap = view; // gỡ lỗi trong console (chỉ bản dev)
  const s = appStore;
  s.subscribe((st) => st.slotVersion, () => view.applySlotStates(s.get().slotStates), { immediate: true });
  s.subscribe((st) => st.activeLevel, (lvl) => { if (lvl !== view.activeLevelId) view.setActiveLevel(lvl); });
  s.subscribe((st) => st.viewMode, (m) => view.setViewMode(m));
  s.subscribe((st) => st.lodMode, (m) => view.setLodMode(m));
  s.subscribe((st) => st.selectedSlotId, (id) => view.highlightSlot(id));
  view.on('levelchange', (lvl) => { if (s.get().activeLevel !== lvl) s.set({ activeLevel: lvl }); });
  view.setActiveLevel(s.get().activeLevel, { instant: true });
  return view;
}

export function getMap() {
  if (!view) throw new Error('mapHost chưa khởi tạo');
  return view;
}

/** Gắn canvas bản đồ vào container của trang và trả về SceneView */
export function attachMap(container) {
  const map = getMap();
  map.mount(container);
  return map;
}

/** Xóa lớp tạm (tuyến, marker, highlight) khi rời trang */
export function resetMapOverlays() {
  const map = getMap();
  map.setJourney(null);
  map.setMarkers([]);
  map.highlightSpace(null);
  map.showNetwork(false);
}
