import './dashboard.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { MapControls } from '../../ui/components/MapControls.js';
import { withToast, toast } from '../../ui/components/feedback.js';
import { selectField, statusBadge, toggle } from '../../ui/components/controls.js';
import { lineChart, stackedBars, heatmap } from '../../ui/charts/charts.js';
import { STATUS_META, SLOT_TYPE_META } from '../../domain/parking/slotStatus.js';
import { formatNumber, formatPct, formatVnd, formatTime, formatElapsed } from '../../core/format.js';

/**
 * Màn hình "Bảng điều khiển vận hành" (desktop) — cảnh báo, KPI, sơ đồ hầm,
 * panel chi tiết ô, công cụ khóa khu vực, biểu đồ, nhật ký vào/ra thời gian thực.
 */
export default function DashboardPage() {
  const model = appStore.get().model;
  const prevView = appStore.get().viewMode;
  if (!model.levelById.get(appStore.get().activeLevel) || model.levelById.get(appStore.get().activeLevel).kind !== 'PARKING') appStore.set({ activeLevel: 'B1' });
  appStore.set({ viewMode: '2D' });

  const frame = h('div.dash-map');
  const map = attachMap(frame);
  resetMapOverlays();
  const controls = MapControls({ showNetworkToggle: true });

  const alerts = h('div.alerts');
  const kpis = h('div.kpis');
  const levelChips = h('div.chip-row');
  const side = h('aside.dash-side');
  const lineBox = h('div.chart-box');
  const barBox = h('div.chart-box');
  const heatBox = h('div.chart-box');
  const tableBox = h('div.table-wrap');
  const clock = h('span.muted');
  let filter = { level: '', status: '', plate: '' };
  let selectedSlot = null;

  const simToggle = toggle('Mô phỏng IoT', appStore.get().simulation, (on) => (on ? services.simulator.start() : services.simulator.stop()), 'Xe vào/ra & cảm biến tự động');

  const el = h('div.page.page--dash',
    h('header.dash-header',
      h('div', h('h1', 'Bảng điều khiển vận hành'), h('p', clock, ' · ', model.building.name)),
      h('div.dash-header__tools',
        h('div.card.sim-card', simToggle),
        h('button.btn.btn--dark', { onclick: burst }, icon('groups'), '3 xe vào cùng lúc'))),
    alerts,
    kpis,
    h('section.dash-main',
      h('div.card.map-card',
        h('div.map-card__head', h('h2', 'Sơ đồ tầng hầm thời gian thực'), levelChips),
        h('div.map-card__body', frame, h('div.dash-map-controls', controls.el)),
        h('div.legend', Object.values(STATUS_META).map((m) => h('span', h(`i.dot.dot--${m.css}`), m.label)))),
      side),
    h('section.dash-charts',
      h('div.card', h('h3', icon('show_chart'), 'Tải lấp đầy 24 giờ'), lineBox),
      h('div.card', h('h3', icon('bar_chart'), 'Phân bố trạng thái theo tầng'), barBox),
      h('div.card', h('h3', icon('grid_view'), 'Mật độ điểm nóng theo dãy'), heatBox)),
    h('section.card.dash-table',
      h('div.table-head',
        h('h3', icon('swap_vert'), 'Nhật ký xe vào / ra', h('span.badge.badge--dark', icon('lock'), 'Dữ liệu cá nhân — chỉ nhân viên')),
        h('div.filters',
          filterSelect('Tầng', [{ value: '', label: 'Tất cả tầng' }, ...model.parkingLevels.map((l) => ({ value: l.id, label: l.name }))], (v) => { filter.level = v ?? ''; drawTable(); }),
          filterSelect('Trạng thái', [{ value: '', label: 'Mọi trạng thái' }, { value: 'RESERVED', label: 'Đang giữ chỗ' }, { value: 'PARKED', label: 'Đang đỗ' }, { value: 'COMPLETED', label: 'Đã ra' }], (v) => { filter.status = v ?? ''; drawTable(); }),
          h('input.input', { placeholder: 'Biển số…', oninput: (e) => { filter.plate = e.target.value; drawTable(); } }))),
      tableBox));

  /* ------------------------------ vẽ ------------------------------ */
  function drawAlerts() {
    const { levelStats, kpi } = appStore.get();
    const items = [];
    for (const s of levelStats) {
      if (s.occupancy_pct >= 90) items.push({ type: 'danger', text: `${s.name} sắp đầy (${formatPct(s.occupancy_pct)} — còn ${s.free} chỗ). Đề xuất điều hướng xe xuống tầng khác.` });
    }
    if (kpi?.devices_offline) items.push({ type: 'warn', text: `${kpi.devices_offline} cảm biến mất tín hiệu — kiểm tra node mạng IoT.` });
    if (!items.length) items.push({ type: 'ok', text: 'Hệ thống hoạt động bình thường · mọi tầng dưới ngưỡng 90%.' });
    render(alerts, items.map((a) => h(`div.alert.alert--${a.type}`, icon(a.type === 'ok' ? 'check_circle' : a.type === 'warn' ? 'sensors_off' : 'warning', 'fill'), h('span', a.text))));
  }

  function drawKpis() {
    const k = appStore.get().kpi;
    if (!k) return;
    const pct = (v) => formatPct((100 * v) / k.total_slots);
    render(kpis,
      kpi('local_parking', 'Tổng chỗ đỗ', formatNumber(k.total_slots), model.parkingLevels.map((l) => `${l.shortName}: ${(model.slotsByLevel.get(l.id) ?? []).length}`).join(' · ')),
      kpi('check_circle', 'Chỗ trống khả dụng', formatNumber(k.free_slots), pct(k.free_slots), 'free'),
      kpi('directions_car', 'Đang có xe', formatNumber(k.occupied_slots), `${pct(k.occupied_slots)} tỷ lệ lấp đầy`, 'occupied'),
      kpi('schedule', 'Đã đặt trước', formatNumber(k.reserved_slots), pct(k.reserved_slots), 'reserved'),
      kpi('swap_horiz', 'Lượt xe trong ngày', formatNumber(k.entries_today), `vào ${k.entries_today} / ra ${k.exits_today}`),
      kpi('payments', 'Doanh thu tạm tính', formatVnd(k.revenue_today_vnd), 'các phiên đã hoàn tất hôm nay'));
  }

  function drawLevelChips() {
    const { levelStats, activeLevel } = appStore.get();
    render(levelChips, levelStats.map((s) => h('button.chip', { 'aria-pressed': String(s.id === activeLevel), onclick: () => appStore.set({ activeLevel: s.id }) }, s.short_name, h('small', formatPct(s.occupancy_pct, 0)))));
  }

  function drawBars() {
    const stats = appStore.get().levelStats;
    render(barBox, stackedBars(stats.map((s) => ({
      label: s.short_name,
      parts: [
        { name: 'Có xe', value: s.occupied, color: 'var(--c-occupied)' },
        { name: 'Đã giữ', value: s.reserved, color: 'var(--c-reserved)' },
        { name: 'Đang khóa', value: s.blocked, color: 'var(--c-blocked)' },
        { name: 'Trống', value: s.free, color: 'var(--c-free)' },
      ],
    }))), h('div.legend', h('span', h('i.dot.dot--free'), 'Trống'), h('span', h('i.dot.dot--reserved'), 'Giữ'), h('span', h('i.dot.dot--occupied'), 'Có xe'), h('span', `EV trống: ${stats.reduce((a, s) => a + s.free_ev, 0)}`)));
  }

  function drawHeat() {
    const { slotStates } = appStore.get();
    const zones = [...new Set(model.slots.map((s) => s.zone))].sort();
    const levels = model.parkingLevels;
    const values = levels.map((l) => zones.map((z) => {
      const list = (model.slotsByLevel.get(l.id) ?? []).filter((s) => s.zone === z);
      if (!list.length) return null;
      const busy = list.filter((s) => ['OCCUPIED', 'RESERVED'].includes(slotStates.get(s.id)?.status)).length;
      return (100 * busy) / list.length;
    }));
    render(heatBox, heatmap(levels.map((l) => l.shortName), zones, values));
  }

  async function drawLine() {
    const rows = await services.parking.getOccupancyHourly();
    render(lineBox, lineChart(rows.map((r) => ({ label: new Date(r.hour).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }), value: Number(r.occupancy_pct) }))));
  }

  async function drawTable() {
    const list = await services.parking.getSessions({ limit: 60, plate: filter.plate || undefined });
    const rows = list.filter((s) => (!filter.level || s.level_id === filter.level) && (!filter.status || s.status === filter.status)).slice(0, 25);
    render(tableBox, h('table.table',
      h('thead', h('tr', ['Biển số', 'Khách', 'Chủ xe (cư dân)', 'Loại xe', 'Ô đỗ', 'Cổng', 'Vào', 'Ra', 'Thời lượng', 'Trạng thái', 'Phí', ''].map((c) => h('th', c)))),
      h('tbody', rows.map((s) => h('tr',
        h('td', h('b', s.plate)),
        h('td', s.owner_kind === 'RESIDENT' ? h('span.badge.badge--info', icon('home'), 'Cư dân') : h('span.badge.badge--blocked', 'Vãng lai')),
        h('td', s.owner_kind === 'RESIDENT' ? h('span', s.owner_name, h('small.muted', ` · ${s.owner_phone ?? ''} · ${s.apartment_name ?? ''}`)) : '—'),
        h('td', s.vehicle_type),
        h('td', h('a', { href: '#', onclick: (e) => { e.preventDefault(); focusSlot(s.slot_id); } }, s.slot_id)),
        h('td', `${s.entry_gate}${s.exit_gate ? ` → ${s.exit_gate}` : ''}`),
        h('td', formatTime(s.entered_at)),
        h('td', formatTime(s.exited_at)),
        h('td', formatElapsed(s.entered_at, s.exited_at ? new Date(s.exited_at).getTime() : Date.now())),
        h('td', sessionBadge(s.status)),
        h('td', formatVnd(s.fee_vnd)),
        h('td', (s.status === 'PARKED' || s.status === 'RESERVED') && h('button.btn.btn--sm.btn--ghost', { title: 'Mở barrier thủ công / cho xe ra', onclick: () => withToast(services.parking.vehicleExitByPlate({ plate: s.plate, gate: 'G1' }), `Đã cho xe ${s.plate} ra`) }, icon('logout'))))))));
  }

  function drawSide() {
    if (selectedSlot) return render(side, SlotPanel(selectedSlot, () => { selectedSlot = null; appStore.set({ selectedSlotId: null }); drawSide(); }));
    render(side, ZoneLockTool());
  }

  function focusSlot(slotId) {
    const slot = model.slotById.get(slotId);
    if (!slot) return;
    selectedSlot = slotId;
    appStore.set({ activeLevel: slot.level, selectedSlotId: slotId });
    map.focusOn({ x: slot.center[0], y: slot.center[1], z: model.levelById.get(slot.level).elevation }, { distance: 50 });
    drawSide();
  }

  async function burst() {
    const results = await services.simulator.burst(3, 'G1');
    const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value.slot_id);
    toast(`3 xe vào đồng thời → cấp ${ok.join(', ')} (mỗi ô RESERVED ngay, không trùng)`, { type: 'success', timeout: 6000 });
    drawTable();
  }

  const drawLive = () => { drawAlerts(); drawKpis(); drawLevelChips(); drawBars(); drawHeat(); if (selectedSlot) drawSide(); };
  let tick = 0;
  const unsubs = [
    appStore.subscribe((s) => s.slotVersion, () => { drawLive(); tick += 1; if (tick % 3 === 0) drawTable(); if (tick % 20 === 0) drawLine(); }),
    appStore.subscribe((s) => s.activeLevel, drawLevelChips),
    map.on('slotclick', focusSlot),
  ];
  const clockTimer = setInterval(() => { clock.textContent = new Date().toLocaleString('vi-VN'); }, 1000);
  clock.textContent = new Date().toLocaleString('vi-VN');

  drawLive();
  drawSide();
  drawLine();
  drawTable();
  map.focusLevel(appStore.get().activeLevel, { distance: 120 });

  return {
    el,
    destroy() {
      unsubs.forEach((u) => u());
      clearInterval(clockTimer);
      controls.destroy();
      appStore.set({ viewMode: prevView, selectedSlotId: null });
    },
  };
}

/* ----------------------------------------------------------------------- */

function kpi(ic, label, value, sub, tone = '') {
  return h(`div.kpi${tone ? `.kpi--${tone}` : ''}`, h('div.kpi__icon', icon(ic, 'fill')), h('div', h('small', label), h('b', value), h('span', sub)));
}

function filterSelect(label, options, onChange) {
  return h('select.select', { 'aria-label': label, onchange: (e) => onChange(e.target.value || null) }, options.map((o) => h('option', { value: o.value }, o.label)));
}

function sessionBadge(status) {
  const map = { RESERVED: ['reserved', 'Giữ chỗ'], PARKED: ['occupied', 'Đang đỗ'], COMPLETED: ['free', 'Đã ra'], CANCELLED: ['blocked', 'Đã hủy'], EXPIRED: ['blocked', 'Hết hạn'] };
  const [css, label] = map[status] ?? ['blocked', status];
  return h(`span.badge.badge--${css}`, label);
}

function SlotPanel(slotId, onClose) {
  const { model, slotStates } = appStore.get();
  const slot = model.slotById.get(slotId);
  const st = slotStates.get(slotId) ?? {};
  const meta = STATUS_META[st.status ?? slot.status];
  let nextStatus = st.status;

  return h('div.card.side-card',
    h('div.side-card__head', h('div', h('small.muted', `Ô đỗ · ${model.levelName(slot.level)}`), h('h2', slot.code)), h('button.icon-btn', { onclick: onClose, 'aria-label': 'Đóng' }, icon('close'))),
    h('div.chip-row', statusBadge(meta), h('span.badge.badge--info', icon(SLOT_TYPE_META[slot.type].icon), SLOT_TYPE_META[slot.type].label)),
    h('div.camera-feed', icon('videocam', 'fill'), h('span', st.plate ? `Camera AI: ${st.plate}` : 'Camera AI: không có xe'), h('small', `${slot.sensorId} · ${st.sensor_status ?? 'ONLINE'}`)),
    h('dl.kv',
      h('dt', 'Biển số'), h('dd', st.plate ?? '—'),
      h('dt', 'Loại khách'), h('dd', st.owner_kind === 'RESIDENT' ? 'Cư dân' : st.owner_kind === 'VISITOR' ? 'Vãng lai' : '—'),
      h('dt', 'Phiên'), h('dd', st.session_id ? `#${st.session_id}` : '—'),
      h('dt', 'Đổi trạng thái lúc'), h('dd', formatTime(st.changed_at)),
      h('dt', 'Kích thước'), h('dd', `${slot.width.toFixed(2)} × ${slot.depth.toFixed(2)} m`),
      h('dt', 'Node mạng'), h('dd.mono', `#${slot.nodeId}`)),
    h('div.side-actions',
      selectField('Đổi trạng thái (điều hành viên)', Object.entries(STATUS_META).map(([k, m]) => ({ value: k, label: m.label })), st.status, (v) => { nextStatus = v; }),
      h('button.btn.btn--primary', { onclick: () => withToast(services.parking.setSlotStatus(slotId, nextStatus), `Ô ${slotId} → ${STATUS_META[nextStatus].label}`) }, icon('bolt', 'fill'), 'Đổi trạng thái ô'),
      h('div.btn-pair',
        h('button.btn.btn--outline.btn--sm', { onclick: () => withToast(services.parking.sensorUpdate(slot.sensorId, true), 'Cảm biến: có xe') }, icon('sensors'), 'Cảm biến: có xe'),
        h('button.btn.btn--outline.btn--sm', { onclick: () => withToast(services.parking.sensorUpdate(slot.sensorId, false), 'Cảm biến: trống') }, icon('sensors_off'), 'Cảm biến: trống'))));
}

function ZoneLockTool() {
  const { model } = appStore.get();
  const form = { level: model.parkingLevels[0].id, zone: 'D', reason: 'Bảo trì định kỳ — sơn vạch' };
  const locksBox = h('div.locks');

  const drawLocks = async () => {
    const locks = await services.parking.getZoneLocks();
    render(locksBox, locks.length ? locks.map((l) => h('div.list-row',
      h('span.icon-tile', icon('lock')),
      h('div', { style: { flex: 1 } }, h('b', `${l.level_id} · ${l.reason}`), h('div.muted', `từ ${formatTime(l.locked_from)}`)),
      h('button.btn.btn--sm.btn--outline', { onclick: async () => { await withToast(services.parking.releaseZone(l.lock_id), 'Đã mở khóa khu vực'); drawLocks(); } }, 'Mở khóa'))) : h('p.muted', 'Không có khu vực nào đang khóa.'));
  };

  const lock = async () => {
    const slots = (model.slotsByLevel.get(form.level) ?? []).filter((s) => s.zone === form.zone);
    const xs = slots.flatMap((s) => s.polygon.map((p) => p[0]));
    const ys = slots.flatMap((s) => s.polygon.map((p) => p[1]));
    const [x0, x1, y0, y1] = [Math.min(...xs) - 0.3, Math.max(...xs) + 0.3, Math.min(...ys) - 0.3, Math.max(...ys) + 0.3];
    const wkt = `POLYGON((${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1}, ${x0} ${y0}))`;
    await withToast(services.parking.lockZone({ levelId: form.level, polygonWkt: wkt, reason: `Dãy ${form.zone} – ${form.reason}` }), `Đã khóa dãy ${form.zone} ${form.level} · tuyến đường tự tránh`);
    drawLocks();
  };

  drawLocks();
  const zones = [...new Set(model.slots.map((s) => s.zone))].sort();
  return h('div.card.side-card',
    h('h3', icon('construction'), 'Bảo trì & khóa khu vực'),
    h('p.muted', 'Khóa một dãy: ô trống → BLOCKED, cạnh mạng trong vùng bị đóng nên thuật toán tìm đường tự điều hướng vòng.'),
    selectField('Tầng', model.parkingLevels.map((l) => ({ value: l.id, label: l.name })), form.level, (v) => { form.level = v; }),
    selectField('Dãy (khu)', zones.map((z) => ({ value: z, label: `Dãy ${z}` })), form.zone, (v) => { form.zone = v; }),
    h('label.field', h('span.field__label', 'Lý do'), h('input.input', { value: form.reason, oninput: (e) => { form.reason = e.target.value; } })),
    h('button.btn.btn--dark', { onclick: lock }, icon('lock', 'fill'), 'KHÓA KHU VỰC & ĐIỀU HƯỚNG'),
    h('div.section-title', 'Đang cách ly'),
    locksBox,
    h('p.hint', icon('touch_app'), 'Chạm một ô trên sơ đồ để xem camera, cảm biến và đổi trạng thái.'));
}
