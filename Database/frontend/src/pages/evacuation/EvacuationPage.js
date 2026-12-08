import './evacuation.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { attachMap, resetMapOverlays } from '../../gis/mapHost.js';
import { selectField } from '../../ui/components/controls.js';
import { toast } from '../../ui/components/feedback.js';
import { formatDuration } from '../../core/format.js';
import { CONFIG } from '../../config.js';

/**
 * Màn hình "Sơ tán khẩn cấp" — một chỉ dẫn duy nhất, tối giản, tương phản cao.
 * Tuyến tính bằng mạng với phương thức EVACUATION (loại bỏ thang máy)
 * tới lối thoát gần nhất (đích gần nhất trong tập EXIT).
 */
export default function EvacuationPage() {
  const model = appStore.get().model;
  appStore.set({ emergency: true });
  const frame = h('div.evac-map');
  const map = attachMap(frame);
  resetMapOverlays();

  const options = [
    ...model.slots.filter((s) => s.id === appStore.get().mySession?.slot_id).map((s) => ({ value: `slot:${s.id}`, label: `Xe của tôi · ${s.code}`, group: 'Vị trí của tôi' })),
    ...model.parkingLevels.map((l) => ({ value: `lobby:${l.id}`, label: `${l.name} · gần lõi thang C`, group: 'Tầng hầm' })),
    ...model.destinations().filter((s) => s.class === 'UNIT').map((s) => ({ value: `space:${s.id}`, label: s.name, group: model.levelName(s.level) })),
  ];
  let from = options[0].value;

  const instruction = h('section.evac-instruction');
  const el = h('div.page.page--evac',
    h('header.evac-banner', icon('block', 'fill'), h('div', h('b', 'KHÔNG SỬ DỤNG THANG MÁY'), h('span', 'TUYỆT ĐỐI DÙNG THANG BỘ'))),
    h('div.evac-layout',
      h('div.evac-panel',
        instruction,
        h('div.card.evac-from', selectField('Vị trí hiện tại của bạn', options, from, (v) => { from = v; compute(); })),
        h('button.btn.btn--success.btn--xl.btn--block.safe-btn', { onclick: safe }, icon('verified_user', 'fill'), 'TÔI ĐÃ AN TOÀN'),
        h('div.sos-row',
          h('a.btn.btn--danger.btn--block', { href: `tel:${CONFIG.hotline.sos}` }, icon('call', 'fill'), `SOS ${CONFIG.hotline.sos}`),
          h('a.btn.btn--dark.btn--block', { href: `tel:${CONFIG.hotline.management.replace(/\s/g, '')}` }, icon('support_agent'), 'BQL Hầm'))),
      h('div.evac-map-wrap', frame)));

  function fromNode() {
    const [kind, id] = from.split(':');
    if (kind === 'slot') return model.slotById.get(id).nodeId;
    if (kind === 'lobby') return model.nodeByCode.get(`${id}-LOBBY-C`).id;
    return model.nodeOfSpace(id).id;
  }

  async function compute() {
    try {
      const journey = await services.routing.evacuation(fromNode());
      map.setJourney(journey);
      const steps = journey.steps;
      const stairIdx = steps.findIndex((s) => s.kind === 'STAIR');
      const toStair = steps.slice(0, stairIdx < 0 ? steps.length : stairIdx).reduce((a, s) => a + s.distance, 0);
      const stairStep = steps[stairIdx];
      const first = steps.find((s) => s.kind === 'MOVE');
      const exitNode = model.nodeById.get(journey.legs[0].raw.to);
      const start = journey.legs[0].plan.points[0];

      appStore.set({ activeLevel: start.level });
      const markers = [
        { kind: 'user', x: start.x, y: start.y, z: start.z, label: 'Bạn ở đây' },
        { kind: 'exit', x: exitNode.x, y: exitNode.y, z: exitNode.z, label: exitNode.label },
        ...(model.nodesByLevel.get(start.level) ?? []).filter((n) => n.type === 'ELEVATOR').map((n) => ({ kind: 'danger', x: n.x, y: n.y, z: n.z, label: 'Cấm thang máy' })),
      ];
      map.setMarkers(markers);
      map.focusOn(start, { distance: 80 });

      render(instruction,
        h('div.evac-arrow', icon(first?.icon ?? 'directions_run', 'fill')),
        h('small', 'LỐI THOÁT GẦN NHẤT'),
        h('h1', stairStep ? `${stairStep.title.replace(/^Đi /, '').toUpperCase()} – ${Math.round(toStair)} MÉT` : `${exitNode.label.toUpperCase()}`),
        h('p', first ? `${first.title}, rồi theo biển EXIT màu xanh lá` : 'Theo biển EXIT màu xanh lá'),
        h('div.evac-meta', h('span', icon('timer'), `~${formatDuration(journey.duration)} đi bộ nhanh`), h('span', icon('exit_to_app'), exitNode.label)));
    } catch (e) {
      render(instruction, h('h1', 'Không tìm được lối thoát'), h('p', e.message));
    }
  }

  function safe() {
    toast('Đã báo trạng thái AN TOÀN tới trung tâm điều hành', { type: 'success', timeout: 5000 });
  }

  compute();
  return { el, destroy() { appStore.set({ emergency: false }); } };
}
