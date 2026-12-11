import { ApiError } from './ApiError.js';

/**
 * Adapter REST — gọi backend Express (backend/src/routes/*.js).
 * Không có token → người dân; có token nhân viên → vận hành / quản trị.
 * Mọi phương thức trả Promise với dữ liệu cùng hình dạng như localAdapter.
 */
export function createRestAdapter(baseUrl) {
  let token = null;

  async function request(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const payload = res.status === 204 ? null : await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(payload?.message ?? `HTTP ${res.status}`, { code: payload?.code, status: res.status, details: payload?.details });
    return payload;
  }
  const get = (path, query) => {
    const q = new URLSearchParams(Object.entries(query ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== ''));
    return request('GET', q.size ? `${path}?${q}` : path);
  };
  const post = (path, body = {}) => request('POST', path, body);
  const enc = encodeURIComponent;

  return {
    kind: 'api',
    setToken(t) { token = t; },
    loadModel: () => get('/building-model'),

    /* ---------------- xác thực ---------------- */
    login: ({ username, password }) => post('/auth/login', { username, password }),
    me: () => get('/auth/me'),

    /* ---------------- CÔNG KHAI ---------------- */
    getSlotStates: () => get('/slots'),
    getLevelStats: () => get('/levels/stats'),
    rankSlots: ({ gate, vehicleType = 'CAR', destination = null, preferredLevel = null, maxResults = 10 }) =>
      get('/slots/ranking', { gate, vehicleType, destination, preferredLevel, maxResults }),
    checkIn: (args) => post('/tickets', args),
    mySession: ({ plate, ticket }) => post('/tickets/lookup', { plate, ticket }),
    cancelMyReservation: ({ plate, ticket }) => post('/tickets/cancel', { plate, ticket }),
    confirmMyParking: ({ plate, ticket }) => post('/tickets/confirm-parking', { plate, ticket }),
    checkOut: ({ plate, ticket, gate }) => post('/tickets/check-out', { plate, ticket, gate }),
    findCar: (plate) => get(`/cars/${enc(plate)}/location`),
    route: ({ fromNode, toNodes, mode }) => get('/routes', { from: fromNode, to: toNodes.join(','), mode }),
    evacuationRoute: (fromNode) => get('/routes/evacuation', { from: fromNode }),

    /* ---------------- VẬN HÀNH (operator) ---------------- */
    getSlotOccupancy: () => get('/slots/occupancy'),
    getKpi: () => get('/dashboard/kpi'),
    getOccupancyHourly: () => get('/dashboard/occupancy-hourly'),
    getVehicles: () => get('/vehicles'),
    getSessions: ({ limit = 50, plate, active } = {}) => get('/sessions', { limit, plate, active: active ? 'true' : undefined }),
    getZoneLocks: () => get('/zone-locks'),
    vehicleEntry: ({ rfidTag, gate, destination = null, preferredLevel = null }) =>
      post('/gates/entry', { rfidTag, gate, destination, preferredLevel }),
    vehicleExit: ({ rfidTag, gate }) => post('/gates/exit', { rfidTag, gate }),
    vehicleExitByPlate: ({ plate, gate }) => post('/gates/exit-by-plate', { plate, gate }),
    sensorUpdate: (deviceId, occupied) => post(`/sensors/${enc(deviceId)}`, { occupied }),
    confirmParked: (slotId) => post(`/slots/${enc(slotId)}/confirm-parked`),
    cancelReservation: (sessionId) => post(`/sessions/${enc(sessionId)}/cancel`),
    setSlotStatus: (slotId, status) => request('PATCH', `/slots/${enc(slotId)}/status`, { status }),
    lockZone: ({ levelId, polygonWkt, reason }) => post('/zone-locks', { levelId, polygonWkt, reason }),
    releaseZone: (lockId) => request('DELETE', `/zone-locks/${enc(lockId)}`),

    /* ---------------- QUẢN TRỊ (gis_admin) ---------------- */
    topologyReport: () => get('/admin/topology'),
    staffUsers: () => get('/staff'),
    createStaff: ({ username, password, fullName, role }) => post('/staff', { username, password, fullName, role }),
    updateStaff: ({ username, fullName = null, role = null, active = null }) =>
      request('PATCH', `/staff/${enc(username)}`, { fullName, role, active }),
    resetStaffPassword: ({ username, password }) => request('PUT', `/staff/${enc(username)}/password`, { password }),
    saveSpaceEdits: ({ edits, deletions }) => post('/admin/space-edits', { edits, deletions }),
  };
}
