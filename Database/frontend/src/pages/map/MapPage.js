import './map.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { FloorSwitcher } from '../../ui/components/FloorSwitcher.js';
import { MapControls, LodIndicator } from '../../ui/components/MapControls.js';
import { BottomSheet } from '../../ui/components/BottomSheet.js';
import { statusBadge } from '../../ui/components/controls.js';
import { STATUS_META, SLOT_TYPE_META } from '../../domain/parking/slotStatus.js';
import { formatDuration, formatPct } from '../../core/format.js';
import { CONFIG } from '../../config.js';

/**
 * Màn hình "Bản đồ" — bản đồ 3D toàn màn hình, bộ chọn tầng, 2D/3D, la bàn,
 * bottom sheet thông tin tầng / ô đỗ / phòng được chọn.
 */
export default function MapPage() {
  const model = appStore.get().model;
  const frame = h('div.map-frame');
  const map = attachMap(frame);
  resetMapOverlays();

  const floors = FloorSwitcher();
  const controls = MapControls();
  const lod = LodIndicator();
  const sheet = BottomSheet({ initial: 0 });
  const search = SearchBox(map);

  const el = h('div.page.page--map', frame, search.el, lod.el,
    h('div.map-side', floors.el, controls.el),
    sheet.el);

  let selection = null; // { kind: 'slot'|'space', id }
  let suggestion = null;

  /* --------------------------- nội dung sheet --------------------------- */
  function renderSheet() {
    if (selection?.kind === 'slot') return render(sheet.body, SlotDetail(selection.id, () => select(null)));
    if (selection?.kind === 'space') return render(sheet.body, SpaceDetail(selection.id, () => select(null)));
    return render(sheet.body, LevelSummary(suggestion));
  }

  function select(sel) {
    selection = sel;
    appStore.set({ selectedSlotId: sel?.kind === 'slot' ? sel.id : null });
    map.highlightSpace(sel?.kind === 'space' ? sel.id : null);
    renderSheet();
    if (sel) sheet.setSnap(1);
  }

  async function loadSuggestion() {
    const st = appStore.get();
    if (model.levelById.get(st.activeLevel)?.kind !== 'PARKING') { suggestion = null; return; }
    try {
      const [best] = await services.parking.rankSlots({
        gate: CONFIG.defaultGate, vehicleType: st.mySession?.vehicle_type ?? 'CAR',
        destination: st.destination, preferredLevel: st.activeLevel, maxResults: 1,
      });
      suggestion = best ?? null;
    } catch { suggestion = null; }
  }

  function updateMarkers() {
    const { mySession } = appStore.get();
    const markers = [];
    if (mySession?.slot_id) {
      const slot = model.slotById.get(mySession.slot_id);
      const lvl = model.levelById.get(slot.level);
      markers.push({ kind: 'car', x: slot.center[0], y: slot.center[1], z: lvl.elevation, label: `Xe của bạn · ${slot.code}` });
    }
    map.setMarkers(markers);
  }

  const unsubs = [
    map.on('slotclick', (id) => select({ kind: 'slot', id })),
    map.on('spaceclick', (id) => select({ kind: 'space', id })),
    appStore.subscribe((s) => s.activeLevel, async () => { selection = null; await loadSuggestion(); renderSheet(); }),
    appStore.subscribe((s) => s.slotVersion, () => { if (!selection || selection.kind === 'slot') renderSheet(); }),
    appStore.subscribe((s) => s.mySession, updateMarkers, { immediate: true }),
  ];

  loadSuggestion().then(renderSheet);
  renderSheet();

  return {
    el,
    destroy() {
      unsubs.forEach((u) => u());
      [floors, controls, lod, sheet, search].forEach((c) => c.destroy?.());
      appStore.set({ selectedSlotId: null });
    },
  };
}

/* ======================================================================= */

function LevelSummary(suggestion) {
  const { model, activeLevel, levelStats } = appStore.get();
  const level = model.levelById.get(activeLevel);
  const stat = levelStats.find((s) => s.id === activeLevel);

  if (level.kind !== 'PARKING') {
    const units = (model.spacesByLevel.get(level.id) ?? []).filter((s) => s.class === 'UNIT' || s.class === 'COMMERCIAL');
    return h('div.sheet-content',
      h('h2.sheet-title', `${level.name} · ${units.length} ${level.kind === 'LOBBY' ? 'mặt bằng' : 'căn hộ'}`),
      h('p.muted', `Cao độ sàn ${level.elevation.toFixed(1)} m · cao tầng ${level.height} m · 3 lõi thang máy A/B/C`),
      h('div.chip-row', h('span.chip', icon('elevator'), 'Thang máy A · B · C'), h('span.chip', icon('stairs'), '3 thang bộ thoát hiểm')),
      h('p.hint', icon('touch_app'), 'Chạm vào một phòng trên bản đồ để đặt làm điểm đến hoặc chỉ đường.'),
      h('div.sheet-actions', h('button.btn.btn--outline.btn--block', { onclick: () => appStore.set({ activeLevel: 'B2' }) }, icon('garage'), 'Xem tầng hầm')));
  }

  const ev = (model.slotsByLevel.get(level.id) ?? []).filter((s) => s.type === 'EV').length;
  const acc = (model.slotsByLevel.get(level.id) ?? []).filter((s) => s.type === 'ACCESSIBLE').length;
  const busy = stat ? stat.occupancy_pct : 0;

  return h('div.sheet-content',
    h('div.sheet-head',
      h('div', h('h2.sheet-title', `${level.name} · ${stat?.free ?? 0} chỗ trống`), h('p.muted', `${stat?.total ?? 0} ô · lấp đầy ${formatPct(busy)}`)),
      h('span.badge.badge--dark', icon('sensors'), 'Thời gian thực')),
    h('div.progress.progress--stack',
      h('span', { style: { width: `${(100 * (stat?.occupied ?? 0)) / (stat?.total || 1)}%`, background: 'var(--c-occupied)' } }),
      h('span', { style: { width: `${(100 * (stat?.reserved ?? 0)) / (stat?.total || 1)}%`, background: 'var(--c-reserved)' } })),
    h('div.legend', ['free', 'reserved', 'occupied', 'blocked'].map((k) => h('span', h(`i.dot.dot--${k}`), STATUS_META[k.toUpperCase()].label))),
    h('div.chip-row',
      h('span.chip', icon('ev_station'), `EV: ${stat?.free_ev ?? 0}/${ev} khả dụng`),
      h('span.chip', icon('accessible'), `Ưu tiên: ${stat?.free_accessible ?? 0}/${acc}`),
      h('span.chip', icon('schedule'), `Đã giữ: ${stat?.reserved ?? 0}`)),
    suggestion && h('button.suggest-card', {
      type: 'button',
      onclick: () => { appStore.set({ selectedSlotId: suggestion.slot_id }); services.navigate('/find', { slot: suggestion.slot_id }); },
    },
    h('span.icon-tile.icon-tile--primary', icon('auto_awesome', 'fill')),
    h('span.suggest-card__text',
      h('small', 'Gợi ý thông minh cho bạn'),
      h('b', `Ô ${suggestion.slot_id}`),
      h('span.muted', `Lái ${formatDuration(suggestion.drive_cost_s)}${suggestion.walk_cost_s != null ? ` · đi bộ ${formatDuration(suggestion.walk_cost_s)} tới ${model.spaceById.get(appStore.get().destination)?.name ?? 'điểm đến'}` : ''}`)),
    icon('chevron_right')),
    h('button.btn.btn--primary.btn--block.btn--xl', { onclick: () => services.navigate('/find', { auto: '1' }) }, icon('bolt', 'fill'), 'TÌM CHỖ TRỐNG GẦN NHẤT'),
    h('div.quick-row',
      h('button.btn.btn--ghost.btn--sm', { onclick: () => services.navigate('/my-car') }, icon('bookmark'), 'Lưu vị trí đỗ'),
      h('button.btn.btn--ghost.btn--sm', { onclick: () => services.navigate('/evacuation') }, icon('report'), 'Báo sự cố / Sơ tán')));
}

function SlotDetail(slotId, onClose) {
  const { model, slotStates, mySession } = appStore.get();
  const slot = model.slotById.get(slotId);
  const st = slotStates.get(slotId) ?? { status: slot.status };
  const meta = STATUS_META[st.status];
  const typeMeta = SLOT_TYPE_META[slot.type];
  const isMine = mySession?.slot_id === slotId;

  // Gửi xe cần biển số → chuyển sang màn hình Gửi xe với ô đã chọn sẵn
  const reserve = () => services.navigate('/find', { slot: slotId });

  return h('div.sheet-content',
    h('div.sheet-head',
      h('div', h('small.muted', 'Ô đỗ'), h('h2.slot-code', slot.code)),
      h('button.icon-btn', { onclick: onClose, 'aria-label': 'Đóng' }, icon('close'))),
    h('div.chip-row', statusBadge(meta), h('span.badge.badge--info', icon(typeMeta.icon), typeMeta.label), isMine && h('span.badge.badge--primary', icon('star', 'fill'), 'Xe của bạn')),
    h('dl.kv',
      h('dt', 'Tầng'), h('dd', model.levelName(slot.level)),
      h('dt', 'Khu (dãy)'), h('dd', slot.zone),
      h('dt', 'Kích thước'), h('dd', `${slot.width.toFixed(2)} × ${slot.depth.toFixed(2)} m`),
      h('dt', 'Toạ độ (X, Y)'), h('dd.mono', `${slot.center[0].toFixed(2)}, ${slot.center[1].toFixed(2)}`),
      h('dt', 'Cảm biến'), h('dd', `${slot.sensorId} · ${st.sensor_status === 'OFFLINE' ? '⚠ mất kết nối' : 'trực tuyến'}`),
      h('dt', 'Node mạng'), h('dd.mono', `#${slot.nodeId}`)),
    h('div.sheet-actions',
      st.status === 'FREE' && !mySession && h('button.btn.btn--primary.btn--block', { onclick: reserve }, icon('bookmark_add'), 'Gửi xe vào ô này'),
      isMine && h('button.btn.btn--dark.btn--block', { onclick: () => services.navigate('/my-car') }, icon('directions_car'), 'Xem xe của tôi'),
      st.status === 'FREE' && mySession && !isMine && h('p.hint', icon('info'), 'Bạn đang có phiên gửi xe — kết thúc phiên hiện tại để giữ ô khác.')));
}

function SpaceDetail(spaceId, onClose) {
  const { model, mySession } = appStore.get();
  const space = model.spaceById.get(spaceId);
  const setDest = () => appStore.set({ destination: spaceId });
  const isDest = appStore.get().destination === spaceId;

  return h('div.sheet-content',
    h('div.sheet-head',
      h('div', h('small.muted', model.levelName(space.level)), h('h2.slot-code', space.name)),
      h('button.icon-btn', { onclick: onClose, 'aria-label': 'Đóng' }, icon('close'))),
    h('dl.kv',
      h('dt', 'Loại không gian'), h('dd', space.class),
      h('dt', 'Diện tích'), h('dd', `${space.area.toFixed(1)} m²`),
      h('dt', 'Mã đối tượng'), h('dd.mono', space.id)),
    h('div.sheet-actions',
      (space.class === 'UNIT' || space.class === 'COMMERCIAL') && h('button.btn.btn--outline.btn--block', { onclick: () => { setDest(); onClose(); } }, icon(isDest ? 'check' : 'flag'), isDest ? 'Đang là điểm đến' : 'Đặt làm điểm đến'),
      mySession && (space.class === 'UNIT' || space.class === 'COMMERCIAL') && h('button.btn.btn--primary.btn--block', {
        onclick: () => { setDest(); services.navigate('/navigate', { walkFrom: spaceId }); },
      }, icon('directions_walk'), 'Chỉ đường từ đây về xe')));
}

/* Thanh tìm kiếm phòng / ô đỗ */
function SearchBox(map) {
  const results = h('div.search-results', { hidden: true });
  const input = h('input', {
    type: 'search', placeholder: 'Tìm phòng, ô đỗ (VD: 705, B2-C-014)…', 'aria-label': 'Tìm kiếm',
    oninput: () => {
      const hits = appStore.get().model.search(input.value);
      results.hidden = hits.length === 0;
      render(results, hits.map((hit) => h('button', {
        type: 'button',
        onclick: () => {
          results.hidden = true;
          input.value = hit.label;
          appStore.set({ activeLevel: hit.level });
          const model = appStore.get().model;
          if (hit.kind === 'slot') {
            const s = model.slotById.get(hit.id);
            appStore.set({ selectedSlotId: hit.id });
            map.focusOn({ x: s.center[0], y: s.center[1], z: model.levelById.get(s.level).elevation }, { distance: 45 });
            map.emit('slotclick', hit.id);
          } else {
            const node = model.nodeOfSpace(hit.id);
            if (node) map.focusOn(node, { distance: 55 });
            map.emit('spaceclick', hit.id);
          }
        },
      }, icon(hit.kind === 'slot' ? 'local_parking' : 'meeting_room'), h('span', h('b', hit.label), h('div.muted', appStore.get().model.levelName(hit.level))))));
    },
  });
  const el = h('div.map-search', h('div.searchbar', icon('search'), input, h('span.avatar', 'A')), results);
  return { el };
}
