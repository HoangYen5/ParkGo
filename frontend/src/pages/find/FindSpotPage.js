import './find.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { segmented, selectField, toggle } from '../../ui/components/controls.js';
import { withToast, openModal } from '../../ui/components/feedback.js';
import { VEHICLE_TYPES, SLOT_TYPE_META } from '../../domain/parking/slotStatus.js';
import { formatDuration, formatTime } from '../../core/format.js';
import { CONFIG } from '../../config.js';

const plateKey = (p) => p.replace(/[^0-9a-z]/gi, '').toUpperCase();
const PHONE_RE = /^[0-9+ .-]{9,15}$/;

/**
 * Màn hình "Gửi xe" — KHÔNG cần đăng nhập.
 *   1. Thông tin xe: khách vãng lai chỉ nhập biển số;
 *      cư dân nhập thêm họ tên, số điện thoại, căn hộ.
 *   2. Cổng vào  3. Loại xe  4. Điểm đến
 * → xếp hạng ô trống (ops.rank_free_slots) → giữ chỗ (FREE→RESERVED) → nhận MÃ VÉ → dẫn đường.
 */
export default function FindSpotPage({ params }) {
  const st = appStore.get();
  const model = st.model;
  const frame = h('div.find-map');
  const map = attachMap(frame);
  resetMapOverlays();

  const apartments = model.destinations().filter((s) => s.class === 'UNIT');
  const form = {
    plate: '',
    ownerKind: 'VISITOR',
    ownerName: '',
    ownerPhone: '',
    apartment: null,
    gate: CONFIG.defaultGate,
    vehicleType: 'CAR',
    destination: st.destination,
    preferredLevel: null,
  };
  let results = [];
  let selectedId = params.slot ?? null;
  let loading = false;

  /* --------------------------- bước 1: thông tin xe --------------------------- */
  const plateError = h('small.field-error', { hidden: true });
  const plateInput = h('input.input.plate-input', {
    placeholder: 'VD: 51K-889.26', autocomplete: 'off', maxlength: 14, 'aria-label': 'Biển số xe',
    oninput: (e) => { form.plate = e.target.value.toUpperCase(); e.target.value = form.plate; plateError.hidden = true; },
  });
  const residentBox = h('div.resident-box', { hidden: true });
  const residentErrors = h('small.field-error', { hidden: true });
  const kindCtl = segmented([
    { id: 'VISITOR', label: 'Khách vãng lai', icon: 'person' },
    { id: 'RESIDENT', label: 'Cư dân tòa nhà', icon: 'home' },
  ], form.ownerKind, (v) => { form.ownerKind = v; residentBox.hidden = v !== 'RESIDENT'; }, { ariaLabel: 'Loại khách' });

  render(residentBox,
    h('p.muted.resident-hint', icon('info'), 'Thông tin chủ xe chỉ bộ phận quản lý xem được, dùng để liên hệ khi cần.'),
    h('label.field', h('span.field__label', 'Họ tên chủ xe *'), h('input.input', { autocomplete: 'name', oninput: (e) => { form.ownerName = e.target.value; } })),
    h('label.field', h('span.field__label', 'Số điện thoại *'), h('input.input', { type: 'tel', autocomplete: 'tel', placeholder: '09xx xxx xxx', oninput: (e) => { form.ownerPhone = e.target.value; } })),
    selectField('Căn hộ *', [{ value: '', label: '— Chọn căn hộ —' }, ...apartments.map((s) => ({ value: s.id, label: s.name, group: model.levelName(s.level) }))], null, (v) => {
      form.apartment = v;
      if (v) { form.destination = v; destSelect.value = v; appStore.set({ destination: v }); search(); }
    }),
    residentErrors);

  /* --------------------------- bước 2–4 --------------------------- */
  const gateCtl = segmented(model.gates().map((g) => ({ id: g.code, label: g.label, icon: 'login' })), form.gate, (v) => { form.gate = v; search(); });
  const typeCtl = segmented(VEHICLE_TYPES.map((v) => ({ id: v.id, label: v.label, icon: v.icon })), form.vehicleType, (v) => { form.vehicleType = v; search(); }, { ariaLabel: 'Loại phương tiện' });
  const destOptions = [{ value: '', label: 'Không — chỉ cần gần cổng' }, ...model.destinations().map((s) => ({ value: s.id, label: s.name, group: model.levelName(s.level) }))];
  const destField = selectField('Bạn sẽ đến đâu trong tòa nhà?', destOptions, form.destination, (v) => {
    form.destination = v;
    appStore.set({ destination: v });
    search();
  });
  const destSelect = destField.querySelector('select');
  const levelToggle = toggle('Ưu tiên cùng một tầng hầm', false, (on) => { form.preferredLevel = on ? appStore.get().activeLevel : null; search(); }, 'Hệ thống ưu tiên tầng đang xem trên bản đồ');

  const resultsEl = h('div.results');
  const sessionBanner = h('div');
  const actions = h('div.find-actions');
  const formCard = h('div.card.step-card',
    step(1, 'Thông tin xe', h('div.vehicle-info', h('label.field', h('span.field__label', 'Biển số xe *'), plateInput, plateError), kindCtl.el, residentBox)),
    step(2, 'Cổng vào', gateCtl.el),
    step(3, 'Phương tiện', typeCtl.el),
    step(4, 'Điểm đến', destField),
    levelToggle);

  const panel = h('section.find-panel',
    h('header.find-header', h('h1', 'Gửi xe'), h('p.muted', 'Không cần tài khoản — chỉ cần biển số. Hệ thống chọn ô tối ưu theo mạng đường đi trong nhà.')),
    sessionBanner,
    formCard,
    h('div.results-head', h('h2', 'Ô trống gợi ý'), h('span.badge.badge--dark', icon('route'), 'Theo thời gian thực tế')),
    resultsEl);

  const el = h('div.page.page--find', h('div.find-layout', panel, h('div.find-map-wrap', frame)), actions);

  /* ---------------------------- tìm kiếm ---------------------------- */
  async function search() {
    loading = true;
    renderResults();
    try {
      results = await services.parking.rankSlots({ gate: form.gate, vehicleType: form.vehicleType, destination: form.destination, preferredLevel: form.preferredLevel, maxResults: 6 });
      if (!results.some((r) => r.slot_id === selectedId)) selectedId = results[0]?.slot_id ?? null;
      if (params.slot && !results.some((r) => r.slot_id === params.slot)) {
        // ô được chọn từ bản đồ nhưng không nằm trong top → vẫn hiển thị đầu danh sách
        const s = model.slotById.get(params.slot);
        if (appStore.get().slotStates.get(params.slot)?.status === 'FREE') {
          results.unshift({ slot_id: s.id, level_id: s.level, zone: s.zone, slot_type: s.type, drive_cost_s: null, walk_cost_s: null, score: null, picked: true });
          selectedId = s.id;
        }
      }
    } catch (e) {
      results = [];
      console.error(e);
    }
    loading = false;
    renderResults();
    await preview();
  }

  function renderResults() {
    if (loading && !results.length) return render(resultsEl, h('div.empty', icon('progress_activity'), 'Đang tính đường đi…'));
    if (!results.length) return render(resultsEl, h('div.empty', icon('block'), h('b', 'Không còn ô phù hợp'), h('span', 'Thử đổi loại phương tiện hoặc cổng vào.')));
    render(resultsEl, results.map((r, i) => ResultCard(r, i, r.slot_id === selectedId, () => { selectedId = r.slot_id; renderResults(); preview(); })));
    renderActions();
  }

  function renderActions() {
    const mine = appStore.get().mySession;
    render(actions,
      h('button.btn.btn--outline', { disabled: !selectedId || !!mine, onclick: () => checkIn(false) }, icon('timer'), `Giữ ${CONFIG.holdMinutes} phút`),
      h('button.btn.btn--primary', { disabled: !selectedId || !!mine, onclick: () => checkIn(true) }, icon('near_me', 'fill'), 'Gửi xe & dẫn đường'));
  }

  /** Vẽ trước tuyến lái xe từ cổng tới ô đang chọn */
  async function preview() {
    if (!selectedId) { map.setJourney(null); map.setMarkers([]); return; }
    const slot = model.slotById.get(selectedId);
    const level = model.levelById.get(slot.level);
    appStore.set({ activeLevel: slot.level, selectedSlotId: selectedId });
    map.setMarkers([{ kind: 'slot', x: slot.center[0], y: slot.center[1], z: level.elevation, label: `${slot.code}` }]);
    try {
      const gate = model.gate(form.gate);
      const leg = await services.routing.route(gate.id, [slot.nodeId], 'DRIVING');
      map.setJourney({ legs: [{ mode: 'DRIVING', ...leg }] });
      map.focusOn({ x: slot.center[0], y: slot.center[1], z: level.elevation }, { distance: 95 });
    } catch (e) { console.warn(e); }
  }

  /** Kiểm tra dữ liệu trước khi gửi (CSDL kiểm tra lại lần nữa) */
  function validate() {
    let ok = true;
    const key = plateKey(form.plate);
    if (key.length < 5 || key.length > 12) {
      plateError.textContent = 'Biển số không hợp lệ (VD: 51K-889.26)';
      plateError.hidden = false;
      ok = false;
    }
    if (form.ownerKind === 'RESIDENT') {
      const missing = [];
      if (!form.ownerName.trim()) missing.push('họ tên');
      if (!PHONE_RE.test(form.ownerPhone.trim())) missing.push('số điện thoại');
      if (!form.apartment) missing.push('căn hộ');
      residentErrors.textContent = missing.length ? `Cư dân cần nhập: ${missing.join(', ')}` : '';
      residentErrors.hidden = !missing.length;
      ok = ok && !missing.length;
    }
    if (!ok) formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return ok;
  }

  async function checkIn(goNavigate) {
    if (!validate()) return;
    const resident = form.ownerKind === 'RESIDENT';
    const session = await withToast(services.parking.checkIn({
      plate: form.plate.trim(),
      gate: form.gate,
      vehicleType: form.vehicleType,
      ownerKind: form.ownerKind,
      ownerName: resident ? form.ownerName.trim() : null,
      ownerPhone: resident ? form.ownerPhone.trim() : null,
      apartment: resident ? form.apartment : null,
      destination: form.destination,
      slotId: selectedId,
    }));
    await openModal({
      title: 'Đã giữ chỗ cho xe của bạn',
      body: TicketCard(session),
      actions: [{ label: goNavigate ? 'Bắt đầu dẫn đường' : 'Xem xe của tôi', value: true, variant: 'primary', icon: goNavigate ? 'near_me' : 'directions_car' }],
    });
    services.navigate(goNavigate ? '/navigate' : '/my-car');
  }

  function renderSession() {
    const s = appStore.get().mySession;
    if (!s) return render(sessionBanner);
    render(sessionBanner, h('div.card.session-banner',
      icon(s.status === 'RESERVED' ? 'timer' : 'local_parking', 'fill'),
      h('div', h('b', s.status === 'RESERVED' ? `Xe ${s.plate} đang giữ ô ${s.slot_id}` : `Xe ${s.plate} đang đỗ tại ${s.slot_id}`), h('div.muted', `Mã vé ${s.ticket_code} · mỗi xe một phiên gửi xe`)),
      h('button.btn.btn--sm.btn--dark', { onclick: () => services.navigate(s.status === 'RESERVED' ? '/navigate' : '/my-car') }, s.status === 'RESERVED' ? 'Chỉ đường' : 'Xem xe'),
      s.status === 'RESERVED' && h('button.btn.btn--sm.btn--ghost', { onclick: () => withToast(services.parking.cancelMyReservation(), 'Đã hủy giữ chỗ') }, 'Hủy')));
    renderActions();
  }

  const unsubs = [appStore.subscribe((s) => s.mySession, renderSession, { immediate: true })];
  search();

  return {
    el,
    destroy() {
      unsubs.forEach((u) => u());
      appStore.set({ selectedSlotId: null });
    },
  };
}

/** Thẻ mã vé hiển thị sau khi gửi xe */
export function TicketCard(s) {
  return h('div.ticket',
    h('div.ticket__row', h('span', 'Biển số'), h('b', s.plate)),
    h('div.ticket__row', h('span', 'Ô đỗ'), h('b', `${s.slot_id} · ${appStore.get().model.levelName(s.level_id)}`)),
    s.status === 'RESERVED' && h('div.ticket__row', h('span', 'Giữ chỗ đến'), h('b', formatTime(s.reservation_expires_at))),
    h('div.ticket__code', h('small', 'MÃ VÉ'), h('strong', s.ticket_code)),
    h('p.muted', 'Mã vé đã lưu trên thiết bị này. Dùng biển số + mã vé để xem vị trí, hủy chỗ hoặc lấy xe từ thiết bị khác — không cần tài khoản.'));
}

function step(n, label, control) {
  return h('div.step', h('div.step__label', h('span.step__num', n), label), control);
}

function ResultCard(r, index, selected, onSelect) {
  const model = appStore.get().model;
  const type = SLOT_TYPE_META[r.slot_type];
  const best = index === 0 && !r.picked;
  const dest = appStore.get().destination ? model.spaceById.get(appStore.get().destination) : null;
  return h(`button.result${selected ? '.result--selected' : ''}`, { type: 'button', onclick: onSelect, 'aria-pressed': String(selected) },
    h('div.result__main',
      h('div.result__title',
        h('b', r.slot_id),
        best && h('span.badge.badge--primary', icon('star', 'fill'), 'Tốt nhất'),
        r.picked && h('span.badge.badge--dark', 'Bạn chọn'),
        r.slot_type !== 'STANDARD' && h('span.badge.badge--ev', icon(type.icon), type.label)),
      h('div.result__meta',
        h('span', icon('garage'), model.levelName(r.level_id), ` · Dãy ${r.zone}`),
        r.drive_cost_s != null && h('span', icon('directions_car'), `Lái ${formatDuration(r.drive_cost_s)}`),
        r.walk_cost_s != null && h('span', icon('directions_walk'), `Đi bộ ${formatDuration(r.walk_cost_s)}${dest ? ` tới ${dest.name}` : ''}`))),
    h('div.result__score', r.score != null ? h('b', formatDuration(r.score)) : '—', h('small', 'tổng')));
}
