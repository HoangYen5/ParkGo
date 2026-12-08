import { edgeCost } from './costModel.js';

/**
 * Sinh hướng dẫn từng bước (turn-by-turn) từ kết quả tìm đường.
 * Dùng chung cho kết quả của PostgREST (api.route) và Dijkstra cục bộ.
 */

const TURN_THRESHOLD_DEG = 35;
const MIN_HEADING_LEN = 1.5;

/** Cạnh "phẳng" được gộp vào đoạn đi thẳng */
const FLAT = new Set(['AISLE', 'LANE', 'CORRIDOR', 'CROSSWALK', 'DOOR', 'ELEVATOR_LINK', 'STAIR_LINK', 'ROOM_LINK', 'SLOT_ACCESS', 'EXIT_LINK', 'GATE_LINK']);
const VERTICAL = new Set(['ELEVATOR', 'STAIR', 'RAMP']);

function heading(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  return len < 1e-6 ? null : { x: dx / len, y: dy / len, len };
}

function turnBetween(h1, h2) {
  if (!h1 || !h2) return null;
  const dot = Math.max(-1, Math.min(1, h1.x * h2.x + h1.y * h2.y));
  const angle = (Math.acos(dot) * 180) / Math.PI;
  if (angle < TURN_THRESHOLD_DEG) return null;
  const cross = h1.x * h2.y - h1.y * h2.x; // Y hướng Bắc → cross > 0 là rẽ trái
  if (angle > 150) return { dir: 'uturn', angle };
  return { dir: cross > 0 ? 'left' : 'right', angle };
}

const TURN_TEXT = { left: 'rẽ trái', right: 'rẽ phải', uturn: 'quay đầu' };
const TURN_ICON = { left: 'turn_left', right: 'turn_right', uturn: 'u_turn_left' };

/**
 * @param {BuildingModel} model
 * @param {object} route  { mode, path: [{ node, edge }] }
 * @returns {{ points: object[], steps: object[], length: number, duration: number }}
 */
export function buildInstructions(model, route) {
  if (!route?.path?.length) return { points: [], steps: [], length: 0, duration: 0 };
  const mode = route.mode;
  const nodes = route.path.map((p) => model.nodeById.get(p.node));
  const segs = route.path.slice(0, -1).map((p, i) => {
    const edge = model.edgeById.get(p.edge);
    return { i, edge, a: nodes[i], b: nodes[i + 1], len: edge?.length ?? 0, cost: edge ? edgeCost(edge, mode) : 0 };
  });

  const steps = [];
  let run = null; // đoạn đi thẳng đang tích lũy

  const flushRun = (endTurn, nextLabel) => {
    if (!run || run.len < 0.5) { run = null; return; }
    const verb = mode === 'DRIVING' ? 'Lái thẳng' : 'Đi thẳng';
    let title = `${verb} ${Math.round(run.len)} m`;
    let iconName = 'straight';
    if (endTurn) {
      title += ` rồi ${TURN_TEXT[endTurn.dir]}`;
      iconName = TURN_ICON[endTurn.dir];
    } else if (nextLabel) {
      title += ` tới ${nextLabel}`;
    }
    steps.push({ kind: 'MOVE', icon: iconName, title, detail: model.levelName(run.level), distance: run.len, duration: run.cost, level: run.level, from: run.from, to: run.to, mode });
    run = null;
  };

  for (let k = 0; k < segs.length; k += 1) {
    const s = segs[k];
    const type = s.edge?.type;

    if (VERTICAL.has(type)) {
      // Gộp chuỗi cạnh đứng liên tiếp cùng loại
      let j = k;
      let cost = 0;
      let len = 0;
      while (j < segs.length && segs[j].edge?.type === type) { cost += segs[j].cost; len += segs[j].len; j += 1; }
      const start = s.a;
      const end = segs[j - 1].b;
      flushRun(null, labelOf(model, start, type));
      const up = end.z > start.z;
      const target = model.levelName(end.level);
      const title = type === 'ELEVATOR' ? `Đi ${start.label ?? 'thang máy'} ${up ? 'lên' : 'xuống'} ${target}`
        : type === 'STAIR' ? `Đi ${start.label ?? 'thang bộ'} ${up ? 'lên' : 'xuống'} ${target}`
          : `Theo ramp ${up ? 'lên' : 'xuống'} ${target}`;
      const iconName = type === 'ELEVATOR' ? 'elevator' : type === 'STAIR' ? 'stairs' : (up ? 'trending_up' : 'trending_down');
      steps.push({ kind: type, icon: iconName, title, detail: `${model.levelName(start.level)} → ${target}`, distance: len, duration: cost, level: end.level, fromLevel: start.level, from: k, to: j, mode });
      k = j - 1;
      continue;
    }

    if (type === 'GATE_LINK' && k === 0) {
      steps.push({ kind: 'GATE', icon: 'badge', title: `Qua ${s.a.label ?? 'cổng'} – quẹt thẻ RFID`, detail: 'Barrier tự động mở', distance: s.len, duration: s.cost, level: s.a.level, from: 0, to: 1, mode });
      continue;
    }

    // Cạnh phẳng: tích lũy, kiểm tra góc rẽ với đoạn trước
    if (FLAT.has(type) || !type) {
      const hd = heading(s.a, s.b);
      if (run && hd && hd.len >= MIN_HEADING_LEN) {
        const t = turnBetween(run.heading, hd);
        if (t) {
          flushRun(t);
        }
      }
      if (!run) run = { len: 0, cost: 0, level: s.a.level, from: k, to: k + 1, heading: null };
      run.len += s.len;
      run.cost += s.cost;
      run.to = k + 1;
      if (hd && hd.len >= MIN_HEADING_LEN) run.heading = hd;
    }
  }

  // Bước kết thúc
  const last = nodes.at(-1);
  if (last.type === 'SLOT') {
    const side = sideOf(segs, last);
    flushRun(null, null);
    const verb = mode === 'DRIVING' ? 'Đỗ vào ô' : 'Xe của bạn ở ô';
    steps.push({ kind: mode === 'DRIVING' ? 'ARRIVE_SLOT' : 'ARRIVE_CAR', icon: mode === 'DRIVING' ? 'local_parking' : 'directions_car', title: `${verb} ${last.label}${side ? ` bên ${side}` : ''}`, detail: model.levelName(last.level), distance: 0, duration: 0, level: last.level, from: segs.length, to: segs.length, mode });
  } else {
    const name = last.type === 'ROOM' ? (model.spaceById.get(last.spaceId)?.name ?? last.label) : (last.label ?? 'điểm đến');
    flushRun(null, name);
    steps.push({ kind: last.type === 'EXIT' ? 'ARRIVE_EXIT' : 'ARRIVE', icon: last.type === 'EXIT' ? 'emergency_share' : 'flag', title: last.type === 'EXIT' ? `Ra ${name} – an toàn` : `Đến ${name}`, detail: model.levelName(last.level), distance: 0, duration: 0, level: last.level, from: segs.length, to: segs.length, mode });
  }

  return {
    points: nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, level: n.level, nodeId: n.id, type: n.type })),
    steps,
    length: segs.reduce((a, s) => a + s.len, 0),
    duration: segs.reduce((a, s) => a + s.cost, 0),
  };
}

function labelOf(model, node, type) {
  if (type === 'ELEVATOR') return node.label ?? 'thang máy';
  if (type === 'STAIR') return node.label ?? 'thang bộ';
  return 'ramp';
}

/** Ô đỗ nằm bên trái hay phải hướng xe đang chạy */
function sideOf(segs, slotNode) {
  const approach = [...segs].reverse().find((s) => s.edge?.type !== 'SLOT_ACCESS' && heading(s.a, s.b)?.len >= MIN_HEADING_LEN);
  const access = segs.at(-1);
  if (!approach || !access) return null;
  const h = heading(approach.a, approach.b);
  const toSlot = heading(access.a, slotNode);
  if (!h || !toSlot) return null;
  return h.x * toSlot.y - h.y * toSlot.x > 0 ? 'trái' : 'phải';
}
