import { buildInstructions } from '../domain/routing/instructions.js';
import { ApiError } from './adapters/ApiError.js';

/**
 * Dịch vụ tìm đường (Network Model).
 * Lấy đường đi từ adapter (pgRouting / PL-pgSQL / Dijkstra JS) rồi sinh hướng dẫn.
 */
export function createRoutingService(ds, getModel) {
  async function route(fromNode, toNodes, mode) {
    const model = getModel();
    const raw = await ds.route({ fromNode, toNodes, mode });
    if (!raw) throw new ApiError('Không tìm thấy đường đi phù hợp', { code: 'NO_ROUTE' });
    return { raw, plan: buildInstructions(model, raw) };
  }

  /**
   * Lộ trình đa phương thức cho một phiên gửi xe:
   *   Cổng —(DRIVING)→ ô đỗ —(WALKING | ACCESSIBLE)→ điểm đến
   */
  async function sessionJourney(session, { walkingMode = 'WALKING', includeDrive = true } = {}) {
    const model = getModel();
    const slot = model.slotById.get(session.slot_id);
    const legs = [];
    if (includeDrive) {
      const gate = model.gate(session.entry_gate);
      legs.push({ mode: 'DRIVING', ...(await route(gate.id, [slot.nodeId], 'DRIVING')) });
    }
    const destNode = session.destination_space_id ? model.nodeOfSpace(session.destination_space_id) : null;
    if (destNode) legs.push({ mode: walkingMode, ...(await route(slot.nodeId, [destNode.id], walkingMode)) });
    return composeJourney(legs, { slotId: slot.id, destination: session.destination_space_id });
  }

  /** Đi bộ từ một không gian (phòng) về xe */
  async function walkToCar(fromSpaceId, slotId, walkingMode = 'WALKING') {
    const model = getModel();
    const from = model.nodeOfSpace(fromSpaceId);
    const slot = model.slotById.get(slotId);
    const leg = { mode: walkingMode, ...(await route(from.id, [slot.nodeId], walkingMode)) };
    return composeJourney([leg], { slotId, destination: null, toCar: true });
  }

  async function evacuation(fromNodeId) {
    const raw = await ds.evacuationRoute(fromNodeId);
    if (!raw) throw new ApiError('Không tìm thấy lối thoát', { code: 'NO_ROUTE' });
    return composeJourney([{ mode: 'EVACUATION', raw, plan: buildInstructions(getModel(), raw) }], {});
  }

  /**
   * Tìm lại đường khi người dùng đi lệch: từ node gần vị trí hiện tại tới đích của chặng đang đi,
   * giữ nguyên các chặng sau.
   */
  async function reroute(journey, legIndex, fromNodeId) {
    const leg = journey.legs[legIndex];
    const target = leg.plan.points.at(-1).nodeId;
    const fresh = { mode: leg.mode, ...(await route(fromNodeId, [target], leg.mode)) };
    const { slotId, destination, toCar } = journey;
    return composeJourney([fresh, ...journey.legs.slice(legIndex + 1)], { slotId, destination, toCar });
  }

  return { route, sessionJourney, walkToCar, evacuation, reroute };
}

/** Ghép các chặng thành một danh sách bước liên tục */
function composeJourney(legs, meta) {
  const steps = [];
  legs.forEach((leg, li) => {
    leg.plan.steps.forEach((s) => steps.push({ ...s, leg: li }));
  });
  const length = legs.reduce((a, l) => a + l.plan.length, 0);
  const duration = legs.reduce((a, l) => a + l.plan.duration, 0);
  return { legs, steps, length, duration, stepIndex: 0, ...meta };
}

/** Quãng đường + thời gian còn lại tính từ bước i */
export function remainingFrom(journey, index) {
  const rest = journey.steps.slice(index);
  return { distance: rest.reduce((a, s) => a + (s.distance ?? 0), 0), duration: rest.reduce((a, s) => a + (s.duration ?? 0), 0) };
}
