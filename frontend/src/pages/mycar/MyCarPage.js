import './mycar.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { segmented, selectField } from '../../ui/components/controls.js';
import { toast, withToast, openModal } from '../../ui/components/feedback.js';
import { formatElapsed, formatTime, formatVnd, formatDuration } from '../../core/format.js';
import { shortestPath } from '../../domain/routing/dijkstra.js';
import { TicketCard } from '../find/FindSpotPage.js';
import { CONFIG } from '../../config.js';

const NOTE_KEY = 'parkgo.parkingNote';

/**
 * Màn hình "Xe của tôi" — KHÔNG cần đăng nhập.
 * Phiên gửi xe gắn với thiết bị qua vé điện tử (biển số + mã vé):
 * thẻ phiên, bản đồ mini, mốc nhận diện, dẫn đường về xe, lấy xe ra.
 * Thiết bị khác: nhập biển số + mã vé để mở lại vé.
 * Tab "Tìm biển số": chỉ trả vị trí xe, không lộ mã vé hay thông tin chủ xe.
 */
export default function MyCarPage() {
  const model = appStore.get().model;
  const frame = h('div.mycar-map');
  const map = attachMap(frame);
  resetMapOverlays();

  const body = h('div.mycar-body');
  let tab = 'parked';
  let focusedSlot = null; // chỉ đưa camera tới ô một lần, không giật khi làm mới
  const tabs = segmented([{ id: 'parked', label: 'Xe đang đỗ', icon: 'local_parking' }, { id: 'plate', label: 'Tìm biển số', icon: 'search' }], tab, (v) => { tab = v; draw(); });
  const ticker = setInterval(() => tab === 'parked' && draw(), 30000);

  const el = h('div.page.page--mycar',
    h('div.mycar-layout',
      h('section.mycar-panel', h('header', h('h1', 'Xe của tôi'), tabs.el), body),
      h('div.mycar-map-wrap', frame)));

  function draw() {
    if (tab === 'plate') return render(body, PlateSearch(map));
    const session = appStore.get().mySession;
    if (!session) return render(body, OpenTicket());
    render(body, ParkedCard(session, map, focusedSlot !== session.slot_id));
    focusedSlot = session.slot_id;
  }

  const unsub = appStore.subscribe((s) => s.mySession, draw, { immediate: true });
  return { el, destroy() { unsub(); clearInterval(ticker); } };
}

/* ----------------------------------------------------------------------- */

function ParkedCard(session, map, focus) {
  const { model, slotStates } = appStore.get();
  const slot = model.slotById.get(session.slot_id);
  const level = model.levelById.get(slot.level);
  const sensor = slotStates.get(slot.id)?.sensor_status ?? 'ONLINE';
  const fee = session.fee_vnd;
  const landmark = nearestLandmark(model, slot);

  // Bản đồ mini: tập trung vào ô đỗ
  if (focus) {
    appStore.set({ activeLevel: slot.level, selectedSlotId: slot.id });
    map.setMarkers([{ kind: 'car', x: slot.center[0], y: slot.center[1], z: level.elevation, label: `${session.plate} · ${slot.code}` }]);
    map.focusOn({ x: slot.center[0], y: slot.center[1], z: level.elevation }, { distance: 55 });
  }

  const reserved = session.status === 'RESERVED';
  const note = localStorageGet(NOTE_KEY) ?? '';

  return h('div.mycar-stack',
    h('article.card.card--dark.car-card',
      h('div.car-card__head',
        h('div', h('small', session.owner_kind === 'RESIDENT' ? 'Biển số · cư dân' : 'Biển số · khách vãng lai'), h('h2', session.plate, h('span.verified', icon('verified', 'fill')))),
        h('span.badge.badge--primary', reserved ? 'ĐANG GIỮ CHỖ' : 'ĐANG ĐỖ')),
      h('div.car-card__ticket', h('small', 'Mã vé'), h('b.mono', session.ticket_code)),
      h('div.car-card__slot', h('span.pbox', 'P'), h('div', h('b', slot.code), h('span', level.name))),
      h('div.car-card__grid',
        h('div', h('small', reserved ? 'Giữ chỗ đến' : 'Thời gian đỗ'), h('b', reserved ? formatTime(session.reservation_expires_at) : formatElapsed(session.parked_at ?? session.entered_at)), h('span', `vào lúc ${formatTime(session.entered_at)}`)),
        h('div', h('small', 'Phí tạm tính'), h('b', formatVnd(fee)), h('span', 'block 60 phút'))),
      h('div.car-card__sensor', h('span.dot', { style: { background: sensor === 'OFFLINE' ? 'var(--c-danger)' : '#69f0ae' } }),
        sensor === 'OFFLINE' ? `Cảm biến ${slot.sensorId} mất kết nối — đã báo BQL` : `Cảm biến ${slot.sensorId} giám sát 24/7`)),

    h('div.card.landmark',
      h('div.card__title', icon('pin_drop'), 'Mốc nhận diện vị trí'),
      h('p', `Khu vực dãy ${slot.zone} · ${level.name} · cao độ ${level.elevation.toFixed(2)} m`),
      landmark && h('p.muted', `Cách ${landmark.label} khoảng ${Math.round(landmark.meters)} m (~${formatDuration(landmark.seconds)} đi bộ).`)),

    h('button.btn.btn--primary.btn--xl.btn--block', { onclick: () => goToCar(session) }, icon('explore', 'fill'), 'DẪN ĐƯỜNG TỚI XE'),
    h('p.hint', icon('info'), 'Chỉ dẫn đi bộ từng bước từ vị trí hiện tại (phòng/căn hộ) tới xe, qua thang máy.'),

    h('div.quick-actions',
      quick('campaign', 'Nháy đèn & còi', () => toast('Đã gửi lệnh nháy đèn & còi tới xe', { type: 'success' })),
      quick('share_location', 'Chia sẻ vị trí', () => share(session, slot, level)),
      quick('edit_note', 'Ghi chú đỗ', () => editNote())),
    note && h('div.card.note', icon('sticky_note_2'), h('span', note)),

    reserved
      ? h('button.btn.btn--outline.btn--block', { onclick: () => withToast(services.parking.cancelMyReservation(), 'Đã hủy giữ chỗ') }, icon('event_busy'), 'Hủy giữ chỗ')
      : h('button.btn.btn--dark.btn--block', { onclick: () => checkout(session, fee) }, icon('logout'), 'Lấy xe ra'),
    h('button.btn.btn--ghost.btn--sm', { onclick: forget }, icon('phonelink_erase'), 'Xóa vé khỏi thiết bị này'));
}

async function forget() {
  const ok = await openModal({
    title: 'Xóa vé khỏi thiết bị?',
    body: h('p.muted', 'Phiên gửi xe vẫn giữ nguyên. Bạn có thể mở lại bằng biển số + mã vé.'),
    actions: [{ label: 'Hủy', value: false }, { label: 'Xóa vé', value: true, variant: 'danger' }],
  });
  if (ok) services.parking.forgetTicket();
}

function quick(ic, label, onClick) {
  return h('button.quick', { type: 'button', onclick: onClick }, h('span.icon-tile', icon(ic)), label);
}

async function goToCar(session) {
  const { model, destination } = appStore.get();
  const options = model.destinations().map((s) => ({ value: s.id, label: s.name, group: model.levelName(s.level) }));
  let from = session.destination_space_id ?? destination ?? options[0].value;
  const ok = await openModal({
    title: 'Bạn đang ở đâu?',
    body: selectField('Vị trí hiện tại', options, from, (v) => { from = v; }),
    actions: [{ label: 'Hủy', value: false }, { label: 'Bắt đầu', value: true, variant: 'primary', icon: 'directions_walk' }],
  });
  if (ok) services.navigate('/navigate', { walkFrom: from });
}

async function checkout(session, fee) {
  const { model } = appStore.get();
  let gate = 'G1';
  const ok = await openModal({
    title: 'Xác nhận lấy xe',
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p.muted', `Phí tạm tính ${formatVnd(fee)}. Camera cổng ra đối chiếu biển số ${session.plate}; phiên gửi xe hoàn tất và ô ${session.slot_id} trở về FREE.`),
      selectField('Cổng ra', model.gates().map((g) => ({ value: g.code, label: g.label })), gate, (v) => { gate = v; })),
    actions: [{ label: 'Hủy', value: false }, { label: 'Xác nhận ra cổng', value: true, variant: 'primary', icon: 'logout' }],
  });
  if (!ok) return;
  const done = await withToast(services.parking.checkOut(gate));
  await openModal({
    title: 'Hoàn tất phiên gửi xe',
    body: h('dl.kv',
      h('dt', 'Biển số'), h('dd', done.plate),
      h('dt', 'Ô đỗ'), h('dd', done.slot_id),
      h('dt', 'Vào lúc'), h('dd', formatTime(done.entered_at)),
      h('dt', 'Ra lúc'), h('dd', formatTime(done.exited_at)),
      h('dt', 'Thời lượng'), h('dd', formatElapsed(done.entered_at, new Date(done.exited_at).getTime())),
      h('dt', 'Phí'), h('dd', formatVnd(done.fee_vnd))),
    actions: [{ label: 'Xong', value: true, variant: 'primary' }],
  });
}

async function share(session, slot, level) {
  const text = `Xe ${session.plate} đỗ tại ô ${slot.code}, ${level.name} — ${appStore.get().model.building.name}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Vị trí xe', text });
    else { await navigator.clipboard.writeText(text); toast('Đã sao chép vị trí xe', { type: 'success' }); }
  } catch { /* người dùng hủy */ }
}

async function editNote() {
  const input = h('textarea.input', { placeholder: 'VD: Đỗ cạnh cột C14, gần sảnh thang máy A' }, localStorageGet(NOTE_KEY) ?? '');
  const ok = await openModal({ title: 'Ghi chú vị trí đỗ', body: input, actions: [{ label: 'Hủy', value: false }, { label: 'Lưu', value: true, variant: 'primary' }] });
  if (ok) {
    try { localStorage.setItem(NOTE_KEY, input.value); } catch { /* bộ nhớ bị chặn */ }
    appStore.set({ mySession: { ...appStore.get().mySession } });
  }
}

function localStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Mốc gần nhất theo mạng đi bộ: thang máy cùng tầng (đích gần nhất trong tập) */
function nearestLandmark(model, slot) {
  const elevators = (model.nodesByLevel.get(slot.level) ?? []).filter((n) => n.type === 'ELEVATOR');
  const route = shortestPath(model, slot.nodeId, elevators.map((n) => n.id), 'WALKING');
  if (!route) return null;
  return { label: model.nodeById.get(route.to).label, seconds: route.total_cost_s, meters: route.length_m };
}

/** Chưa có vé trên thiết bị: gửi xe mới hoặc mở vé bằng biển số + mã vé */
function OpenTicket() {
  const plate = h('input.input.plate-input', { placeholder: 'Biển số, VD: 51K-889.26', autocomplete: 'off' });
  const ticket = h('input.input.mono', { placeholder: 'Mã vé 6 ký tự', maxlength: 6, autocomplete: 'off', style: { textTransform: 'uppercase' } });
  const error = h('small.field-error', { hidden: true });
  const open = async (e) => {
    e.preventDefault();
    error.hidden = true;
    try {
      const s = await services.parking.openTicket(plate.value.trim(), ticket.value.trim());
      await openModal({ title: 'Đã mở vé gửi xe', body: TicketCard(s), actions: [{ label: 'Xem xe', value: true, variant: 'primary' }] });
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  };
  const demo = appStore.get().dataMode === 'local' && h('button.chip', {
    type: 'button',
    onclick: () => { plate.value = CONFIG.demo.ticket.plate; ticket.value = CONFIG.demo.ticket.ticket; },
  }, icon('science'), `Demo: ${CONFIG.demo.ticket.plate} / ${CONFIG.demo.ticket.ticket}`);

  return h('div.mycar-stack',
    h('div.empty',
      icon('no_crash'),
      h('b', 'Thiết bị này chưa có vé gửi xe'),
      h('span', 'Gửi xe chỉ cần biển số — không cần tài khoản.'),
      h('button.btn.btn--primary', { onclick: () => services.navigate('/find') }, icon('local_parking'), 'Gửi xe')),
    h('form.card.open-ticket', { onsubmit: open },
      h('div.card__title', icon('confirmation_number'), 'Đã gửi xe trên thiết bị khác?'),
      h('label.field', h('span.field__label', 'Biển số'), plate),
      h('label.field', h('span.field__label', 'Mã vé'), ticket),
      error,
      h('button.btn.btn--dark', { type: 'submit' }, icon('lock_open'), 'Mở vé'),
      demo));
}

function PlateSearch(map) {
  const out = h('div.mycar-stack');
  const input = h('input.input.plate-input', { placeholder: 'Biển số đầy đủ, VD: 51K-889.26', autocomplete: 'off' });
  const run = async () => {
    const hit = input.value.trim() ? await services.parking.findCar(input.value.trim()) : null;
    const list = hit ? [hit] : [];
    const model = appStore.get().model;
    render(out, list.length ? list.map((s) => {
      const slot = model.slotById.get(s.slot_id);
      return h('button.card.plate-hit', {
        type: 'button',
        onclick: () => {
          const lvl = model.levelById.get(slot.level);
          appStore.set({ activeLevel: slot.level, selectedSlotId: slot.id });
          map.setMarkers([{ kind: 'car', x: slot.center[0], y: slot.center[1], z: lvl.elevation, label: `${s.plate} · ${slot.code}` }]);
          map.focusOn({ x: slot.center[0], y: slot.center[1], z: lvl.elevation }, { distance: 55 });
        },
      }, h('span.icon-tile.icon-tile--dark', icon('directions_car')), h('div', h('b', s.plate), h('div.muted', `${slot.code} · ${model.levelName(slot.level)} · ${formatElapsed(s.entered_at)}`)), icon('chevron_right'));
    }) : h('div.empty', icon('search_off'), 'Không tìm thấy xe đang gửi với biển số này'));
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && run());
  return h('div.mycar-stack',
    h('p.muted', 'Tìm vị trí xe người thân bằng biển số đầy đủ. Chỉ hiển thị vị trí — không hiển thị mã vé hay thông tin chủ xe.'),
    h('div.plate-form', input, h('button.btn.btn--primary', { onclick: run }, icon('search'), 'Tìm')),
    out);
}
