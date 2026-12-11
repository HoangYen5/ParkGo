import { ApiError } from './ApiError.js';

/**
 * Adapter PostgREST — ánh xạ 1-1 tới schema `api` (db/sql/05_api.sql, 06_security.sql).
 * Không có token → PostgREST chạy với role web_anon (người dân);
 * có token nhân viên → role operator / gis_admin.
 * Mọi phương thức trả Promise với dữ liệu cùng hình dạng như localAdapter.
 */
export function createPostgrestAdapter(baseUrl) {
  let token = null;

  async function request(path, { method = 'GET', body } = {}) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) {
      let payload = {};
      try { payload = await res.json(); } catch { /* bỏ qua */ }
      const message = res.status === 401 && /JWT/i.test(payload.message ?? '')
        ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại'
        : payload.code === '42501' ? 'Bạn không có quyền thực hiện thao tác này' : payload.message ?? `HTTP ${res.status}`;
      throw new ApiError(message, { code: payload.code, status: res.status, details: payload.details });
    }
    return res.status === 204 ? null : res.json();
  }
  const get = (path) => request(path);
  const rpc = (fn, args = {}) => request(`/rpc/${fn}`, { method: 'POST', body: args });

  return {
    kind: 'api',
    setToken(t) { token = t; },
    loadModel: () => rpc('building_model'),

    /* ---------------- xác thực ---------------- */
    login: ({ username, password }) => rpc('login', { username, password }),
    me: () => rpc('me'),

    /* ---------------- CÔNG KHAI ---------------- */
    getSlotStates: () => get('/slot_states'),
    getLevelStats: () => get('/level_stats'),
    rankSlots: ({ gate, vehicleType = 'CAR', destination = null, preferredLevel = null, maxResults = 10 }) =>
      rpc('rank_slots', { gate, vehicle_type: vehicleType, destination, preferred_level: preferredLevel, max_results: maxResults }),
    checkIn: ({ plate, gate, vehicleType = 'CAR', ownerKind = 'VISITOR', ownerName = null, ownerPhone = null, apartment = null, destination = null, slotId = null, holdMinutes = 15 }) =>
      rpc('check_in', {
        plate, gate, vehicle_type: vehicleType, owner_kind: ownerKind, owner_name: ownerName, owner_phone: ownerPhone,
        apartment, destination, slot_id: slotId, hold_minutes: holdMinutes,
      }),
    mySession: ({ plate, ticket }) => rpc('my_session', { plate, ticket }),
    cancelMyReservation: ({ plate, ticket }) => rpc('cancel_my_reservation', { plate, ticket }),
    confirmMyParking: ({ plate, ticket }) => rpc('confirm_my_parking', { plate, ticket }),
    checkOut: ({ plate, ticket, gate }) => rpc('check_out', { plate, ticket, gate }),
    findCar: (plate) => rpc('find_car', { plate }),
    route: ({ fromNode, toNodes, mode }) => rpc('route', { from_node: fromNode, to_nodes: toNodes, mode }),
    evacuationRoute: (fromNode) => rpc('evacuation_route', { from_node: fromNode }),

    /* ---------------- VẬN HÀNH (operator) ---------------- */
    getSlotOccupancy: () => get('/slot_occupancy'),
    getKpi: async () => (await get('/dashboard_kpi'))[0],
    getOccupancyHourly: () => get('/occupancy_hourly'),
    getVehicles: () => get('/vehicles?order=plate'),
    getSessions: ({ limit = 50, plate, active } = {}) => {
      const q = new URLSearchParams({ order: 'entered_at.desc', limit: String(limit) });
      if (plate) q.set('plate', `ilike.*${plate}*`);
      if (active) q.set('status', 'in.(RESERVED,PARKED)');
      return get(`/sessions?${q}`);
    },
    getZoneLocks: () => get('/zone_locks?released_at=is.null&order=lock_id.desc'),
    vehicleEntry: ({ rfidTag, gate, destination = null, preferredLevel = null }) =>
      rpc('vehicle_entry', { rfid_tag: rfidTag, gate, destination, preferred_level: preferredLevel }),
    vehicleExit: ({ rfidTag, gate }) => rpc('vehicle_exit', { rfid_tag: rfidTag, gate }),
    vehicleExitByPlate: ({ plate, gate }) => rpc('vehicle_exit_by_plate', { plate, gate }),
    sensorUpdate: (deviceId, occupied) => rpc('sensor_update', { device_id: deviceId, occupied }),
    confirmParked: (slotId) => rpc('confirm_parked', { slot_id: slotId }),
    cancelReservation: (sessionId) => rpc('cancel_reservation', { session_id: sessionId }),
    setSlotStatus: (slotId, status) => rpc('set_slot_status', { slot_id: slotId, status }),
    lockZone: ({ levelId, polygonWkt, reason }) => rpc('lock_zone', { level_id: levelId, polygon_wkt: polygonWkt, reason }),
    releaseZone: (lockId) => rpc('release_zone', { lock_id: lockId }),

    /* ---------------- QUẢN TRỊ (gis_admin) ---------------- */
    topologyReport: () => rpc('topology_report'),
    staffUsers: () => rpc('staff_users'),
    createStaff: ({ username, password, fullName, role }) => rpc('create_staff', { username, password, full_name: fullName, role }),
    updateStaff: ({ username, fullName = null, role = null, active = null }) => rpc('update_staff', { username, full_name: fullName, role, active }),
    resetStaffPassword: ({ username, password }) => rpc('reset_staff_password', { username, password }),
    saveSpaceEdits: ({ edits, deletions }) => rpc('save_space_edits', { edits, deletions }),
  };
}
