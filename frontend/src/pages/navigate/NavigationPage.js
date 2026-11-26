import './navigate.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { MapControls, LodIndicator } from '../../ui/components/MapControls.js';
import { withToast } from '../../ui/components/feedback.js';
import { remainingFrom } from '../../services/routingService.js';
import { formatDistance, formatDuration } from '../../core/format.js';

/**
 * Màn hình "Chỉ đường" — Indoor 3D turn-by-turn:
 *   chặng 1 lái xe (cổng → ô đỗ), chặng 2 đi bộ (ô đỗ → thang máy → phòng),
 *   hoặc đi bộ từ phòng về xe (?walkFrom=<spaceId>).
 */
export default function NavigationPage({ params }) {
  const model = appStore.get().model;
  const frame = h('div.map-frame');
  const map = attachMap(frame);
  resetMapOverlays();

  const controls = MapControls({ showNetworkToggle: true });
  const lod = LodIndicator();
  const hud = h('section.nav-hud');
  const panel = h('section.nav-panel');
  const el = h('div.page.page--nav', frame, lod.el, h('div.nav-side', controls.el), hud, panel);

  let journey = null;
  let walkingMode = 'WALKING';
  let listOpen = window.matchMedia('(min-width: 901px)').matches; // desktop: mở sẵn danh sách bước

  async function build() {
    const session = appStore.get().mySession;
    render(hud);
    if (!session && !params.walkFrom) return renderEmpty();
    try {
      if (params.walkFrom && session) {
        journey = await services.routing.walkToCar(params.walkFrom, session.slot_id, walkingMode);
      } else {
        journey = await services.routing.sessionJourney(session, { walkingMode, includeDrive: session.status === 'RESERVED' });
      }
    } catch (e) {
      render(panel, h('div.empty', icon('wrong_location'), e.message));
      return;
    }
    map.setJourney(journey);
    placeMarkers(session);
    go(0);
  }

  function placeMarkers(session) {
    const markers = [];
    const slot = model.slotById.get(session.slot_id);
    markers.push({ kind: 'slot', x: slot.center[0], y: slot.center[1], z: model.levelById.get(slot.level).elevation, label: slot.code });
    const destId = params.walkFrom ? null : session.destination_space_id;
    if (destId) {
      const n = model.nodeOfSpace(destId);
      markers.push({ kind: 'dest', x: n.x, y: n.y, z: n.z, label: model.spaceById.get(destId).name });
      map.highlightSpace(destId);
    }
    if (params.walkFrom) {
      const n = model.nodeOfSpace(params.walkFrom);
      markers.push({ kind: 'user', x: n.x, y: n.y, z: n.z, label: 'Bạn ở đây' });
    }
    map.setMarkers(markers);
  }

  function go(index) {
    if (!journey) return;
    journey.stepIndex = Math.max(0, Math.min(index, journey.steps.length - 1));
    const step = journey.steps[journey.stepIndex];
    map.highlightStep(step);
    appStore.set({ activeLevel: step.level });
    const leg = journey.legs[step.leg];
    const p = leg.plan.points[Math.min(step.from, leg.plan.points.length - 1)];
    map.focusOn(p, { distance: step.kind === 'ELEVATOR' || step.kind === 'STAIR' ? 110 : 70 });
    renderHud();
    renderPanel();
  }

  function renderHud() {
    const i = journey.stepIndex;
    const step = journey.steps[i];
    const rest = remainingFrom(journey, i);
    const target = journey.toCar ? `Xe tại ${journey.slotId}` : journey.destination ? model.spaceById.get(journey.destination).name : journey.slotId;
    const targetLevel = journey.toCar ? model.slotById.get(journey.slotId).level : journey.destination ? model.spaceById.get(journey.destination).level : model.slotById.get(journey.slotId).level;
    const pct = Math.round((100 * i) / Math.max(1, journey.steps.length - 1));

    render(hud,
      h('div.hud-card',
        h('div.hud-icon', icon(step.icon, 'fill')),
        h('div.hud-text',
          h('small', step.mode === 'DRIVING' ? 'ĐANG LÁI XE' : step.mode === 'ACCESSIBLE' ? 'ĐI BỘ · KHÔNG BẬC THANG' : 'ĐANG ĐI BỘ'),
          h('h1', step.title),
          h('p', step.detail)),
        step.distance > 0 && h('div.hud-dist', h('b', formatDistance(step.distance)), h('small', formatDuration(step.duration)))),
      h('div.hud-stats',
        h('span', icon('route'), `Còn ${formatDistance(rest.distance)} · ~${formatDuration(rest.duration)}`),
        h('span', icon('flag'), `Đến: ${target} (${model.levelName(targetLevel)})`)),
      h('div.hud-progress',
        h('div.progress', h('span', { style: { width: `${pct}%` } })),
        h('small', `Bước ${i + 1}/${journey.steps.length} · Hoàn thành ${pct}%`)));
  }

  function renderPanel() {
    const i = journey.stepIndex;
    const step = journey.steps[i];
    const session = appStore.get().mySession;
    const needsConfirm = step.kind === 'ARRIVE_SLOT' && session?.status === 'RESERVED';
    const hasWalk = journey.legs.some((l) => l.mode !== 'DRIVING');

    render(panel,
      hasWalk && h('div.chip-row.route-options',
        h('button.chip', { 'aria-pressed': String(walkingMode === 'WALKING'), onclick: () => setMode('WALKING') }, icon('elevator'), 'Ưu tiên thang máy'),
        h('button.chip', { 'aria-pressed': String(walkingMode === 'ACCESSIBLE'), onclick: () => setMode('ACCESSIBLE') }, icon('accessible'), 'Tránh cầu thang'),
        h('button.chip', { onclick: () => map.fitJourney() }, icon('zoom_out_map'), 'Toàn tuyến')),
      needsConfirm && h('div.card.confirm-card',
        icon('sensors', 'fill'),
        h('div', h('b', 'Đã vào ô đỗ?'), h('div.muted', 'Cảm biến siêu âm sẽ chuyển trạng thái RESERVED → OCCUPIED')),
        h('button.btn.btn--success.btn--sm', { onclick: confirmParked }, icon('check'), 'Tôi đã đỗ xe')),
      h('details.steps', { open: listOpen, ontoggle: (e) => { listOpen = e.target.open; } },
        h('summary', icon('format_list_numbered'), `Danh sách ${journey.steps.length} bước`, h('span.muted', ` · ${formatDistance(journey.length)} · ${formatDuration(journey.duration)}`)),
        h('ol', journey.steps.map((s, k) => h(`li${k === i ? '.is-current' : k < i ? '.is-done' : ''}`, { onclick: () => go(k) },
          h('span.step-icon', icon(k < i ? 'check' : s.icon)),
          h('span.step-text', h('b', s.title), h('small', [s.detail, s.distance > 0 ? formatDistance(s.distance) : null].filter(Boolean).join(' · '))))))),
      h('div.thumb-bar',
        h('button.btn.btn--outline', { disabled: i === 0, onclick: () => go(i - 1) }, icon('arrow_back'), 'Bước trước'),
        i < journey.steps.length - 1
          ? h('button.btn.btn--primary', { onclick: () => go(i + 1) }, 'Bước tiếp', icon('arrow_forward'))
          : h('button.btn.btn--success', { onclick: finish }, icon('done_all'), 'Đã tới nơi'),
        h('button.btn.btn--danger.btn--icon', { onclick: finish, title: 'Kết thúc', 'aria-label': 'Kết thúc' }, icon('close'))));
  }

  async function setMode(mode) {
    walkingMode = mode;
    const keep = journey?.stepIndex ?? 0;
    await build();
    go(Math.min(keep, journey.steps.length - 1));
  }

  async function confirmParked() {
    const session = appStore.get().mySession;
    await withToast(services.parking.confirmMyParking(), `Ô ${session.slot_id}: RESERVED → OCCUPIED`);
    go(journey.stepIndex + 1);
  }

  function finish() {
    map.setJourney(null);
    services.navigate(params.walkFrom ? '/my-car' : '/map');
  }

  function renderEmpty() {
    render(panel, h('div.empty',
      icon('alt_route'),
      h('b', 'Chưa có lộ trình'),
      h('span', 'Hãy tìm và giữ một chỗ trống để được dẫn đường tới ô đỗ và điểm đến.'),
      h('button.btn.btn--primary', { onclick: () => services.navigate('/find') }, icon('local_parking'), 'Tìm chỗ trống')));
  }

  build();
  return {
    el,
    destroy() {
      controls.destroy();
      lod.destroy();
      map.highlightStep(null);
    },
  };
}
