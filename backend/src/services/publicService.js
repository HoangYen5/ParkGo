import { callApi, queryJson } from '../db.js';

/** Nghiệp vụ dành cho NGƯỜI DÂN (role web_anon) — gọi hàm api.* trong CSDL */
export const publicService = {
  buildingModel: (auth) => callApi(auth, 'building_model'),
  slotStates: (auth) => queryJson(auth, 'SELECT * FROM api.slot_states'),
  levelStats: (auth) => queryJson(auth, 'SELECT * FROM api.level_stats'),
  rankSlots: (auth, a) => callApi(auth, 'rank_slots', {
    gate: a.gate, vehicle_type: a.vehicleType, destination: a.destination,
    preferred_level: a.preferredLevel, max_results: a.maxResults,
  }),
  checkIn: (auth, a) => callApi(auth, 'check_in', {
    plate: a.plate, gate: a.gate, vehicle_type: a.vehicleType, owner_kind: a.ownerKind,
    owner_name: a.ownerName, owner_phone: a.ownerPhone, apartment: a.apartment,
    destination: a.destination, slot_id: a.slotId, hold_minutes: a.holdMinutes,
  }),
  mySession: (auth, { plate, ticket }) => callApi(auth, 'my_session', { plate, ticket }),
  cancelMyReservation: (auth, { plate, ticket }) => callApi(auth, 'cancel_my_reservation', { plate, ticket }),
  confirmMyParking: (auth, { plate, ticket }) => callApi(auth, 'confirm_my_parking', { plate, ticket }),
  checkOut: (auth, { plate, ticket, gate }) => callApi(auth, 'check_out', { plate, ticket, gate }),
  findCar: (auth, plate) => callApi(auth, 'find_car', { plate }),
  route: (auth, { fromNode, toNodes, mode }) => callApi(auth, 'route', { from_node: fromNode, to_nodes: toNodes, mode }),
  evacuationRoute: (auth, fromNode) => callApi(auth, 'evacuation_route', { from_node: fromNode }),
};
