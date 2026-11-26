import { h, icon } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { getMap } from '../../gis/mapHost.js';

export const LOD_OPTIONS = [
  { id: 'AUTO', label: 'Tự động', hint: 'Theo khoảng cách camera' },
  { id: 0, label: 'LOD0 · Tòa nhà', hint: 'Khối footprint + chiều cao' },
  { id: 1, label: 'LOD1 · Tầng', hint: 'Sàn tầng + mặt bằng' },
  { id: 2, label: 'LOD2 · Ô đỗ / Phòng', hint: 'Không gian trong nhà' },
  { id: 3, label: 'LOD3 · IoT', hint: 'Cảm biến, camera, RFID' },
];

/**
 * Cụm điều khiển nổi: 2D/3D, la bàn, LOD, mạng chỉ đường, căn giữa.
 */
export function MapControls({ showNetworkToggle = true } = {}) {
  const map = getMap();
  const unsubs = [];

  const modeBtn = h('button.icon-btn', {
    type: 'button', title: 'Chuyển 2D/3D',
    onclick: () => appStore.set({ viewMode: appStore.get().viewMode === '3D' ? '2D' : '3D' }),
  }, h('b', { style: { fontSize: '13px' } }, '3D'));
  unsubs.push(appStore.subscribe((s) => s.viewMode, (m) => { modeBtn.firstChild.textContent = m === '3D' ? '2D' : '3D'; }, { immediate: true }));

  const needle = icon('navigation', 'fill');
  const compass = h('button.icon-btn.compass', { type: 'button', title: 'Về hướng Bắc', onclick: () => map.resetNorth() }, needle);
  unsubs.push(map.on('frame', (deg) => { needle.style.transform = `rotate(${-deg}deg)`; }));

  let menu = null;
  const lodWrap = h('div', { style: { position: 'relative' } });
  const lodBtn = h('button.icon-btn', {
    type: 'button', title: 'Mức chi tiết (LOD)',
    onclick: () => {
      if (menu) { menu.remove(); menu = null; return; }
      const cur = appStore.get().lodMode;
      menu = h('div.lod-menu', LOD_OPTIONS.map((o) => h('button', {
        type: 'button', 'aria-pressed': String(o.id === cur),
        onclick: () => { appStore.set({ lodMode: o.id }); menu.remove(); menu = null; },
      }, o.label, h('small', o.hint))));
      lodWrap.append(menu);
    },
  }, icon('layers'));
  lodWrap.append(lodBtn);

  const netBtn = showNetworkToggle && h('button.icon-btn', {
    type: 'button', title: 'Hiện mô hình mạng (node/edge)', 'aria-pressed': 'false',
    onclick: () => {
      const on = netBtn.getAttribute('aria-pressed') !== 'true';
      netBtn.setAttribute('aria-pressed', String(on));
      map.showNetwork(on);
    },
  }, icon('hub'));

  const centerBtn = h('button.icon-btn', { type: 'button', title: 'Căn giữa tầng', onclick: () => map.focusLevel(appStore.get().activeLevel) }, icon('center_focus_strong'));

  const el = h('div.map-controls', modeBtn, compass, lodWrap, netBtn, centerBtn);
  return { el, destroy: () => unsubs.forEach((u) => u()) };
}

/** Nhãn LOD hiện hành ở đầu bản đồ */
export function LodIndicator() {
  const map = getMap();
  const lvl = h('span');
  const lod = h('b');
  const el = h('div.lod-indicator', icon('view_in_ar'), lvl, h('span', '·'), lod);
  const names = ['LOD0 Tòa nhà', 'LOD1 Tầng', 'LOD2 Ô đỗ/Phòng', 'LOD3 IoT'];
  const sync = () => {
    lvl.textContent = appStore.get().model.levelName(appStore.get().activeLevel);
    lod.textContent = names[map.currentLod];
  };
  const u1 = map.on('lod', sync);
  const u2 = appStore.subscribe((s) => s.activeLevel, sync, { immediate: true });
  return { el, destroy: () => { u1(); u2(); } };
}
