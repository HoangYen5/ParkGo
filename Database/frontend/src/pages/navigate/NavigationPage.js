import './navigate.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { MapControls, LodIndicator } from '../../ui/components/MapControls.js';
import { withToast, toast } from '../../ui/components/feedback.js';
import { remainingFrom } from '../../services/routingService.js';
import { formatDistance, formatDuration } from '../../core/format.js';
import { NavigationSession, liveTitle } from '../../services/positioning/NavigationSession.js';
import { SOURCES, defaultSource, requestSensorPermission } from '../../services/positioning/sources.js';

/**
 * Màn hình "Chỉ đường" — Indoor 3D turn-by-turn, hai chế độ:
 *   1. Xem trước: toàn tuyến + danh sách bước (bấm từng bước).
 *   2. Dẫn đường trực tiếp (kiểu GPS): vị trí thiết bị thật (cảm biến PDR / GPS) hoặc mô phỏng,
 *      camera bám theo người dùng, bước tiếp theo tự hiện khi đi tới, giọng nói tiếng Việt,
 *      phát hiện đi lệch tuyến → tìm lại đường, xác nhận chuyển tầng / đỗ xe.
 * Chặng: lái xe (cổng → ô đỗ) → đi bộ (ô đỗ → thang máy → phòng), hoặc đi bộ về xe (?walkFrom=).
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
  let listOpen = window.matchMedia('(min-width: 901px)').matches;
  let sourceId = defaultSource();
  let live = null; // { nav, ui, unsubs, wakeLock }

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

  /* =============================== XEM TRƯỚC =============================== */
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
    const target = targetName();
    const pct = Math.round((100 * i) / Math.max(1, journey.steps.length - 1));
    render(hud,
      h('div.hud-card',
        h('div.hud-icon', icon(step.icon, 'fill')),
        h('div.hud-text',
          h('small', modeLabel(step.mode)),
          h('h1', step.title),
          h('p', step.detail)),
        step.distance > 0 && h('div.hud-dist', h('b', formatDistance(step.distance)), h('small', formatDuration(step.duration)))),
      h('div.hud-stats',
        h('span', icon('route'), `Còn ${formatDistance(rest.distance)} · ~${formatDuration(rest.duration)}`),
        h('span', icon('flag'), `Đến: ${target}`)),
      h('div.hud-progress',
        h('div.progress', h('span', { style: { width: `${pct}%` } })),
        h('small', `Bước ${i + 1}/${journey.steps.length} · Xem trước lộ trình`)));
  }

  function renderPanel() {
    const i = journey.stepIndex;
    const step = journey.steps[i];
    const session = appStore.get().mySession;
    const needsConfirm = step.kind === 'ARRIVE_SLOT' && session?.status === 'RESERVED';
    const hasWalk = journey.legs.some((l) => l.mode !== 'DRIVING');

    render(panel,
      startCard(),
      hasWalk && h('div.chip-row.route-options',
        h('button.chip', { 'aria-pressed': String(walkingMode === 'WALKING'), onclick: () => setMode('WALKING') }, icon('elevator'), 'Ưu tiên thang máy'),
        h('button.chip', { 'aria-pressed': String(walkingMode === 'ACCESSIBLE'), onclick: () => setMode('ACCESSIBLE') }, icon('accessible'), 'Tránh cầu thang'),
        h('button.chip', { onclick: () => map.fitJourney() }, icon('zoom_out_map'), 'Toàn tuyến')),
      needsConfirm && h('div.card.confirm-card',
        icon('sensors', 'fill'),
        h('div', h('b', 'Đã vào ô đỗ?'), h('div.muted', 'Cảm biến siêu âm sẽ chuyển trạng thái RESERVED → OCCUPIED')),
        h('button.btn.btn--success.btn--sm', { onclick: confirmParked }, icon('check'), 'Tôi đã đỗ xe')),
      stepList(i, (k) => go(k)),
      h('div.thumb-bar',
        h('button.btn.btn--outline', { disabled: i === 0, onclick: () => go(i - 1) }, icon('arrow_back'), 'Bước trước'),
        i < journey.steps.length - 1
          ? h('button.btn.btn--outline', { onclick: () => go(i + 1) }, 'Bước tiếp', icon('arrow_forward'))
          : h('button.btn.btn--success', { onclick: finish }, icon('done_all'), 'Đã tới nơi'),
        h('button.btn.btn--danger.btn--icon', { onclick: finish, title: 'Kết thúc', 'aria-label': 'Kết thúc' }, icon('close'))));
  }

  /** Thẻ "Bắt đầu dẫn đường" + chọn nguồn vị trí */
  function startCard() {
    const insecure = !window.isSecureContext;
    return h('div.card.start-card',
      h('div.start-card__head',
        h('div', h('b', 'Dẫn đường trực tiếp'), h('small.muted', 'Đi tới đâu, bước tiếp theo hiện tới đó')),
        h('button.btn.btn--primary', { onclick: startLive }, icon('navigation', 'fill'), 'Bắt đầu')),
      h('div.chip-row.source-chips', SOURCES.map((s) => h('button.chip', {
        'aria-pressed': String(sourceId === s.id), title: s.hint,
        onclick: () => { sourceId = s.id; renderPanel(); },
      }, icon(s.icon), s.label))),
      h('small.muted', SOURCES.find((s) => s.id === sourceId)?.hint,
        insecure && sourceId !== 'sim' ? ' · Cần mở trang qua HTTPS để trình duyệt cho dùng cảm biến / GPS.' : ''));
  }

  function stepList(current, onPick) {
    return h('details.steps', { open: listOpen, ontoggle: (e) => { listOpen = e.target.open; } },
      h('summary', icon('format_list_numbered'), `Danh sách ${journey.steps.length} bước`, h('span.muted', ` · ${formatDistance(journey.length)} · ${formatDuration(journey.duration)}`)),
      h('ol', journey.steps.map((s, k) => h(`li${k === current ? '.is-current' : k < current ? '.is-done' : ''}`, { onclick: () => onPick(k) },
        h('span.step-icon', icon(k < current ? 'check' : s.icon)),
        h('span.step-text', h('b', s.title), h('small', [s.detail, s.distance > 0 ? formatDistance(s.distance) : null].filter(Boolean).join(' · ')))))));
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
    if (live) live.nav.nextLeg();
    else go(journey.stepIndex + 1);
  }

  /* =========================== DẪN ĐƯỜNG TRỰC TIẾP =========================== */
  async function startLive() {
    if (!journey) return;
    if (sourceId === 'sensor') {
      const ok = await requestSensorPermission().catch(() => false);
      if (!ok) { toast('Không được phép dùng cảm biến — chuyển sang mô phỏng', { type: 'warn' }); sourceId = 'sim'; }
    }
    const nav = new NavigationSession({ journey, model, source: sourceId, voice: live?.voice ?? true });
    const ui = buildLiveUi(nav);
    live = { nav, ui, voice: true, lastLevel: null, unsubs: [] };
    el.classList.add('is-live');
    map.highlightStep(null);
    map.setFollow(true);
    live.unsubs.push(map.on('followchange', (on) => ui.setFollowing(on)));
    live.unsubs.push(nav.on('update', onLiveUpdate));
    try { live.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* không hỗ trợ */ }
    const ro = new ResizeObserver(syncInsets);
    [frame, hud, panel].forEach((n) => ro.observe(n));
    live.unsubs.push(() => ro.disconnect());
    nav.start();
    syncInsets();
  }

  function stopLive() {
    if (!live) return;
    live.nav.stop();
    live.unsubs.forEach((u) => u());
    live.wakeLock?.release?.();
    map.setFollow(false);
    map.setViewInsets(null);
    map.setUserPose(null);
    map.setRouteProgress(0, 0);
    live = null;
    el.classList.remove('is-live');
  }

  /** Phần bản đồ bị banner / bảng che → dời tâm khung nhìn (chấm người dùng luôn ở vùng thấy được) */
  function syncInsets() {
    if (!live) return;
    const f = frame.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const hRect = hud.getBoundingClientRect();
    const side = p.top - f.top < 40 && p.left > f.left + f.width / 3; // bảng nằm bên phải (desktop)
    map.setViewInsets({
      top: Math.max(0, hRect.bottom - f.top) * 0.6,
      right: side ? Math.max(0, f.right - p.left) : 0,
      bottom: side ? 0 : Math.max(0, f.bottom - p.top),
      left: 0,
    });
  }

  function onLiveUpdate(st) {
    const p = st.position;
    map.setUserPose({ x: p.x, y: p.y, z: p.z, heading: st.heading, course: st.course ?? st.heading, offRoute: st.offRoute });
    map.setRouteProgress(st.legIndex, st.s);
    const level = p.level; // chỉ đổi tầng khi người dùng đã thật sự tới tầng mới
    if (level && level !== live.lastLevel && model.levelById.has(level)) {
      live.lastLevel = level;
      appStore.set({ activeLevel: level });
    }
    live.ui.update(st);
  }

  async function rerouteFromHere() {
    const st = live?.nav.state;
    if (!st) return;
    const p = st.position;
    const node = model.nearestNode(p.level, p.x, p.y, st.mode === 'DRIVING' ? ['SLOT', 'ROOM', 'DOOR'] : ['SLOT', 'ROOM']);
    if (!node) return;
    const fresh = await withToast(services.routing.reroute(live.nav.journey, st.legIndex, node.id), 'Đã tìm lại đường').catch(() => null);
    if (!fresh) return;
    journey = fresh;
    map.setJourney(fresh);
    live.nav.replaceJourney(fresh);
  }

  /** Giao diện trực tiếp dựng một lần, cập nhật nội dung theo trạng thái (không dựng lại nút bấm) */
  function buildLiveUi(nav) {
    const bIcon = h('div.live-icon');
    const bDist = h('b.live-dist');
    const bText = h('div.live-text');
    const bNext = h('div.live-next');
    const banner = h('div.live-banner', bIcon, h('div.live-main', bDist, bText));
    const action = h('div.live-action');

    const eta = h('b');
    const rest = h('span');
    const status = h('small.muted');
    const progress = h('span');
    const recenter = h('button.btn.btn--outline.btn--sm', { hidden: true, onclick: () => map.resumeFollow() }, icon('my_location'), 'Về giữa');
    const voiceBtn = h('button.icon-btn', { title: 'Giọng nói', 'aria-pressed': 'true', onclick: () => {
      live.voice = !live.voice;
      nav.setVoice(live.voice);
      voiceBtn.setAttribute('aria-pressed', String(live.voice));
      voiceBtn.firstChild.textContent = live.voice ? 'volume_up' : 'volume_off';
    } }, icon('volume_up'));
    const sourceChips = h('div.chip-row.source-chips', SOURCES.map((s) => h('button.chip', {
      'aria-pressed': String(nav.sourceId === s.id), dataset: { src: s.id }, title: s.hint,
      onclick: async () => {
        if (s.id === 'sensor' && !(await requestSensorPermission().catch(() => false))) { toast('Không được phép dùng cảm biến', { type: 'warn' }); return; }
        nav.switchSource(s.id);
        sourceChips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.src === s.id)));
        simRow.hidden = s.id !== 'sim';
      },
    }, icon(s.icon), s.label)));
    let rate = 1;
    const simRow = h('div.chip-row', { hidden: nav.sourceId !== 'sim' },
      h('small.muted', 'Tốc độ mô phỏng'),
      [1, 2, 4].map((r) => h('button.chip', { 'aria-pressed': String(r === rate), dataset: { rate: r }, onclick: (e) => {
        rate = r;
        nav.setSimRate(r);
        e.currentTarget.parentElement.querySelectorAll('[data-rate]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.rate) === r)));
      } }, `×${r}`)));
    const list = h('div.live-list');

    render(hud, banner, bNext, action);
    render(panel,
      h('div.live-bar',
        h('div.live-eta', eta, rest),
        h('div.live-bar__btns', recenter, voiceBtn,
          h('button.btn.btn--danger.btn--sm', { onclick: () => { stopLive(); go(journey.stepIndex ?? 0); } }, icon('close'), 'Thoát'))),
      h('div.progress.live-progress', progress),
      sourceChips, simRow, status, list);

    let lastStep = -1;
    let lastAction = '';
    return {
      setFollowing(on) { recenter.hidden = on; },
      update(st) {
        const step = st.step;
        const kind = st.arrived ? 'arrived' : st.offRoute ? 'off' : st.waiting ? 'transfer' : st.legDone ? 'legdone' : 'go';
        banner.dataset.kind = kind;
        render(bIcon, icon(kind === 'off' ? 'wrong_location' : kind === 'arrived' ? 'where_to_vote' : step?.icon ?? 'navigation', 'fill'));
        if (kind === 'off') {
          bDist.textContent = 'Lệch tuyến';
          bText.textContent = 'Bạn đang đi khác hướng dẫn';
        } else if (kind === 'arrived') {
          bDist.textContent = 'Đã tới nơi';
          bText.textContent = step?.title ?? '';
        } else if (kind === 'transfer' || kind === 'legdone') {
          bDist.textContent = { ARRIVE_SLOT: 'Tới ô đỗ', ELEVATOR: 'Thang máy', STAIR: 'Thang bộ' }[step?.kind] ?? modeLabel(st.mode);
          bText.textContent = step?.title ?? '';
        } else {
          bDist.textContent = step?.kind === 'MOVE' ? formatDistance(st.toStepEnd) : modeLabel(st.mode);
          bText.textContent = liveTitle(step, st.toStepEnd);
        }
        const next = journey.steps[st.stepIndex + 1];
        bNext.hidden = !next || kind === 'arrived';
        if (next) render(bNext, icon(next.icon), h('span', 'Sau đó: ', h('b', next.title)));

        // Thẻ hành động (chỉ dựng lại khi đổi loại)
        const key = `${kind}:${st.stepIndex}`;
        if (key !== lastAction) {
          lastAction = key;
          render(action, actionCard(kind, st, nav));
        }

        const remainS = st.remainingDuration;
        eta.textContent = new Date(Date.now() + remainS * 1000).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        rest.textContent = ` · ${formatDistance(st.remaining)} · ${formatDuration(remainS)}`;
        progress.style.width = `${Math.round(st.progress * 100)}%`;
        status.textContent = [SOURCES.find((s) => s.id === st.source)?.label, st.status, st.heading != null ? `hướng ${Math.round(st.heading)}°` : null, model.levelName(st.position.level)].filter(Boolean).join(' · ');

        if (st.stepIndex !== lastStep) {
          lastStep = st.stepIndex;
          journey.stepIndex = st.stepIndex;
          render(list, stepList(st.stepIndex, (k) => nav.jumpToStep(k)));
        }
      },
    };
  }

  function actionCard(kind, st, nav) {
    if (kind === 'off') {
      return h('div.card.live-card.live-card--danger', icon('alt_route'),
        h('div', h('b', 'Đi lệch tuyến'), h('small.muted', 'Tìm đường mới từ vị trí hiện tại')),
        h('button.btn.btn--primary.btn--sm', { onclick: rerouteFromHere }, icon('refresh'), 'Tìm lại'));
    }
    if (kind === 'transfer') {
      const to = model.levelName(st.waiting.level);
      return h('div.card.live-card.live-card--info', icon(st.waiting.kind === 'ELEVATOR' ? 'elevator' : 'stairs', 'fill'),
        h('div', h('b', st.waiting.title), h('small.muted', 'Bấm khi đã tới nơi để tiếp tục dẫn đường')),
        h('button.btn.btn--primary.btn--sm', { onclick: () => nav.confirmTransfer() }, icon('check'), `Đã tới ${to}`));
    }
    if (kind === 'legdone') {
      const session = appStore.get().mySession;
      const needPark = st.step?.kind === 'ARRIVE_SLOT' && session?.status === 'RESERVED';
      return h('div.card.live-card.live-card--ok', icon('local_parking', 'fill'),
        h('div', h('b', st.step?.title ?? 'Hết chặng'), h('small.muted', needPark ? 'Xác nhận để tiếp tục đi bộ tới điểm đến' : 'Tiếp tục chặng đi bộ')),
        needPark
          ? h('button.btn.btn--success.btn--sm', { onclick: confirmParked }, icon('check'), 'Tôi đã đỗ xe')
          : h('button.btn.btn--primary.btn--sm', { onclick: () => nav.nextLeg() }, icon('directions_walk'), 'Đi tiếp'));
    }
    if (kind === 'arrived') {
      return h('div.card.live-card.live-card--ok', icon('where_to_vote', 'fill'),
        h('div', h('b', 'Bạn đã tới nơi'), h('small.muted', targetName())),
        h('button.btn.btn--success.btn--sm', { onclick: finish }, icon('done_all'), 'Hoàn tất'));
    }
    return null;
  }

  /* ================================ CHUNG ================================ */
  function targetName() {
    const lvl = (id) => model.levelName(id);
    if (journey.toCar) return `Xe tại ${journey.slotId} (${lvl(model.slotById.get(journey.slotId).level)})`;
    if (journey.destination) { const sp = model.spaceById.get(journey.destination); return `${sp.name} (${lvl(sp.level)})`; }
    return `${journey.slotId} (${lvl(model.slotById.get(journey.slotId).level)})`;
  }

  function finish() {
    stopLive();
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
      stopLive();
      controls.destroy();
      lod.destroy();
      map.highlightStep(null);
    },
  };
}

function modeLabel(mode) {
  return mode === 'DRIVING' ? 'ĐANG LÁI XE' : mode === 'ACCESSIBLE' ? 'ĐI BỘ · KHÔNG BẬC THANG' : 'ĐANG ĐI BỘ';
}
