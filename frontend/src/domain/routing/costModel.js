/**
 * Mô hình chi phí cạnh (giây) theo phương thức di chuyển.
 * PHẢI giữ đồng bộ với net.edge_allowed / net.edge_cost trong db/sql/02_network_model.sql
 */
export const TRAVEL_MODES = Object.freeze({
  DRIVING: 'DRIVING',
  WALKING: 'WALKING',
  ACCESSIBLE: 'ACCESSIBLE',
  EVACUATION: 'EVACUATION',
});

export function edgeAllowed(edge, mode) {
  if (edge.closed) return false;
  if (mode === TRAVEL_MODES.EVACUATION) {
    return edge.modes.includes('WALKING') && edge.type !== 'ELEVATOR' && edge.type !== 'ELEVATOR_LINK';
  }
  return edge.modes.includes(mode);
}

export function edgeCost(edge, mode) {
  const { type, length, dz } = edge;
  switch (mode) {
    case 'DRIVING':
      if (type === 'SLOT_ACCESS') return 6 + length / 1.5;
      if (type === 'RAMP') return length / 2.2;
      if (type === 'GATE_LINK') return 8 + length / 2.8;
      return length / 2.8;
    case 'WALKING':
      if (type === 'ELEVATOR') return 2 + Math.abs(dz) / 1.5;
      if (type === 'ELEVATOR_LINK') return 15;
      if (type === 'STAIR') return 4 + Math.abs(dz) / 0.35;
      return length / 1.2;
    case 'ACCESSIBLE':
      if (type === 'ELEVATOR') return 2 + Math.abs(dz) / 1.5;
      if (type === 'ELEVATOR_LINK') return 15;
      return length / 0.9;
    case 'EVACUATION':
      if (type === 'STAIR') return 2 + Math.abs(dz) / 0.5;
      return length / 1.5;
    default:
      return Infinity;
  }
}
