import { BuildingModel } from '../../domain/model/BuildingModel.js';
import { shortestPath, travelCostsFrom } from '../../domain/routing/dijkstra.js';
import { compatibleSlotTypes } from '../../domain/parking/slotStatus.js';
import { calcFee } from '../../domain/parking/fee.js';
import { ApiError } from './ApiError.js';

/**
 * Engine nghiệp vụ chạy trong trình duyệt — bản sao hành vi của các hàm
 * ops.* / api.* trong PostgreSQL, dùng khi không có VITE_API_URL (demo offline).
 * JavaScript đơn luồng nên các lệnh cấp chỗ tự nhiên được tuần tự hóa,
 * tương đương SELECT … FOR UPDATE SKIP LOCKED phía CSDL.
 */
export async function createLocalAdapter() {
  const raw = (await import('../../data/building.json')).default;
  const model = new BuildingModel(structuredClone(raw));
  const engine = new LocalParkingEngine(model);
  let session = null; // { username, role } — mô phỏng claim JWT
  const ok = (v) => Promise.resolve(structuredClone(v));
  const run = (fn) => {
    try { return ok(fn()); } catch (e) { return Promise.reject(e); }
  };
  /** Mô phỏng GRANT EXECUTE của CSDL: PUBLIC < OPERATOR < ADMIN */
  const guard = (min, fn) => (...args) => {
    if (roleLevel(session?.role) < roleLevel(min)) {
      return Promise.reject(new ApiError('Bạn không có quyền thực hiện thao tác này', { code: '42501', status: 403 }));
    }
    return run(() => fn(...args));
  };
  const staff = (fn) => guard('OPERATOR', fn);
  const admin = (fn) => guard('ADMIN', fn);

  return {
    kind: 'local',
    loadModel: () => ok(raw),

    /* --------------- xác thực (demo: mật khẩu kiểm trong trình duyệt) --------------- */
    setToken(token) {
      const [, username, role] = (token ?? '').split(':');
      session = token ? { username, role } : null;
    },
    login: ({ username, password }) => run(() => engine.login(username, password)),
    me: staff(() => engine.staffUser(session.username)),

    /* --------------- CÔNG KHAI: không cần đăng nhập --------------- */
    getSlotStates: () => run(() => engine.slotStates(false)),
    getLevelStats: () => run(() => engine.levelStats()),
    rankSlots: (args) => run(() => engine.rankFreeSlots(args)),
    checkIn: (args) => run(() => engine.publicView(engine.checkIn(args))),
    mySession: ({ plate, ticket }) => run(() => engine.publicView(engine.sessionByTicket(plate, ticket))),
    cancelMyReservation: ({ plate, ticket }) => run(() => engine.publicView(engine.cancelSession(engine.sessionByTicket(plate, ticket)))),
    confirmMyParking: ({ plate, ticket }) => run(() => {
      const s = engine.sessionByTicket(plate, ticket);
      engine.confirmParked(s.slot_id, 'APP');
      return engine.publicView(s);
    }),
    checkOut: ({ plate, ticket, gate }) => run(() => engine.publicView(engine.completeSession(engine.sessionByTicket(plate, ticket), gate))),
    findCar: (plate) => run(() => engine.findCar(plate)),
    route: ({ fromNode, toNodes, mode }) => run(() => shortestPath(model, fromNode, toNodes, mode)),
    evacuationRoute: (fromNode) => run(() => shortestPath(model, fromNode, model.exits().map((n) => n.id), 'EVACUATION')),

    /* --------------- VẬN HÀNH: cần đăng nhập --------------- */
    getSlotOccupancy: staff(() => engine.slotStates(true)),
    getKpi: staff(() => engine.kpi()),
    getOccupancyHourly: staff(() => engine.occupancyHourly()),
    getVehicles: staff(() => [...engine.vehicles.values()].map((v) => engine.vehicleView(v))),
    getSessions: staff((opts) => engine.listSessions(opts)),
    getZoneLocks: staff(() => engine.locks.filter((l) => !l.released_at)),
    vehicleEntry: staff((args) => engine.vehicleEntry(args)),
    vehicleExit: staff(({ rfidTag, gate }) => engine.vehicleExit(rfidTag, gate)),
    vehicleExitByPlate: staff(({ plate, gate }) => engine.view(engine.completeSession(engine.activeSessionOfPlate(plate, true), gate))),
    sensorUpdate: staff((deviceId, occupied) => engine.ingestSensor(deviceId, occupied)),
    confirmParked: staff((slotId) => ({ slot_id: slotId, status: engine.confirmParked(slotId, 'OPERATOR') })),
    cancelReservation: staff((id) => engine.view(engine.cancelSession(engine.sessions.find((x) => x.session_id === id)))),
    setSlotStatus: staff((slotId, status) => engine.setSlotStatus(slotId, status, 'OPERATOR')),
    lockZone: staff((args) => ({ lock_id: engine.lockZone({ ...args, createdBy: session.username }) })),
    releaseZone: staff((id) => engine.releaseZone(id)),

    /* --------------- QUẢN TRỊ --------------- */
    topologyReport: admin(() => engine.topologyReport()),
    staffUsers: admin(() => engine.listStaff()),
    createStaff: admin((args) => engine.createStaff(args)),
    updateStaff: admin((args) => engine.updateStaff(args, session.username)),
    resetStaffPassword: admin((args) => engine.resetStaffPassword(args)),

    /** Chỉ có ở chế độ cục bộ */
    engine,
  };
}

const ROLE_LEVEL = { PUBLIC: 0, OPERATOR: 1, ADMIN: 2 };
const roleLevel = (role) => ROLE_LEVEL[role] ?? 0;
const plateKey = (p) => String(p ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();
const TICKET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genTicket = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => TICKET_ALPHABET[b % 32]).join('');
const PHONE_RE = /^[0-9+ .-]{9,15}$/;

/* ====================================================================== */

class LocalParkingEngine {
  constructor(model) {
    this.model = model;
    this.slots = new Map(model.slots.map((s) => [s.id, { ...s, changed_at: new Date().toISOString() }]));
    this.devices = new Map(model.devices.map((d) => [d.id, { ...d }]));
    this.vehicles = new Map();
    this.sessions = [];
    this.logs = [];
    this.locks = [];
    this.seq = 1;
    // Tài khoản demo — ở chế độ PostgREST, mật khẩu được kiểm bằng bcrypt trong CSDL (auth.staff_user)
    this.staff = [
      { username: 'admin', password: 'Admin@2026', full_name: 'Quản trị hệ thống', role: 'ADMIN', active: true },
      { username: 'vanhanh', password: 'VanHanh@2026', full_name: 'Nhân viên vận hành ca 1', role: 'OPERATOR', active: true },
      { username: 'baove', password: 'BaoVe@2026', full_name: 'Bảo vệ cổng G1', role: 'OPERATOR', active: true },
    ].map((u) => ({ ...u, created_at: new Date().toISOString(), last_login_at: null }));
    this.driveCost = new Map(); // gateNodeId → Map<slotId, seconds>
    this.refreshSlotTravelCost();
    this.seedDemo();
  }

  /* ----------------------------- tiện ích ------------------------------ */
  now() { return new Date().toISOString(); }

  setStatus(slotId, status, source, sessionId = null) {
    const slot = this.slots.get(slotId);
    if (!slot || slot.status === status) return;
    this.logs.push({ slot_id: slotId, old_status: slot.status, new_status: status, source, session_id: sessionId, changed_at: this.now() });
    slot.status = status;
    slot.changed_at = this.now();
  }

  activeSessionOfSlot(slotId) {
    return this.sessions.find((s) => s.slot_id === slotId && (s.status === 'RESERVED' || s.status === 'PARKED'));
  }

  activeSessionOfVehicle(vehicleId) {
    return this.sessions.find((s) => s.vehicle_id === vehicleId && (s.status === 'RESERVED' || s.status === 'PARKED'));
  }

  vehicleByPlate(plate) {
    const key = plateKey(plate);
    return [...this.vehicles.values()].find((v) => plateKey(v.plate) === key) ?? null;
  }

  activeSessionOfPlate(plate, required = false) {
    const v = this.vehicleByPlate(plate);
    const s = v && this.activeSessionOfVehicle(v.vehicle_id);
    if (!s && required) throw new ApiError(`Không có phiên gửi xe hoạt động cho biển số ${plate}`, { code: 'P0002' });
    return s ?? null;
  }

  vehicleView(v) {
    return { ...v, apartment_name: v.apartment_space_id ? this.model.spaceById.get(v.apartment_space_id)?.name : null };
  }

  /** = view api.sessions (NHÂN VIÊN: có thông tin chủ xe) */
  view(session) {
    if (!session) return null;
    const v = this.vehicleView(this.vehicles.get(session.vehicle_id));
    const slot = this.slots.get(session.slot_id);
    return {
      ...session,
      plate: v.plate, rfid_tag: v.rfid_tag, vehicle_type: v.vehicle_type,
      owner_kind: v.owner_kind, owner_name: v.owner_name, owner_phone: v.owner_phone,
      apartment_space_id: v.apartment_space_id, apartment_name: v.apartment_name,
      level_id: slot?.level ?? null,
      destination_name: session.destination_space_id ? this.model.spaceById.get(session.destination_space_id)?.name : null,
      fee_vnd: session.fee_vnd ?? calcFee(v.vehicle_type, session.entered_at),
    };
  }

  /** = api.public_session_json (NGƯỜI GỬI XE: không có họ tên / SĐT) */
  publicView(session) {
    const f = this.view(session);
    if (!f) return null;
    const keep = ['session_id', 'plate', 'vehicle_type', 'owner_kind', 'slot_id', 'level_id', 'entry_gate', 'exit_gate', 'status',
      'destination_space_id', 'destination_name', 'entered_at', 'reserved_at', 'reservation_expires_at', 'parked_at', 'exited_at',
      'ticket_code', 'fee_vnd'];
    return Object.fromEntries(keep.map((k) => [k, f[k] ?? null]));
  }

  /* ------------------------- tiền tính chi phí ------------------------- */
  refreshSlotTravelCost() {
    this.driveCost.clear();
    for (const gate of this.model.gates()) {
      const dist = travelCostsFrom(this.model, gate.id, 'DRIVING');
      const perSlot = new Map();
      for (const slot of this.slots.values()) {
        const d = dist.get(slot.nodeId);
        if (d !== undefined) perSlot.set(slot.id, d);
      }
      this.driveCost.set(gate.id, perSlot);
    }
  }

  /* ----------------------------- truy vấn ------------------------------ */
  /** withOccupant=false → api.slot_states (công khai); true → api.slot_occupancy (nhân viên) */
  slotStates(withOccupant) {
    return [...this.slots.values()].map((s) => {
      const base = { id: s.id, level: s.level, status: s.status, type: s.type, changed_at: s.changed_at, sensor_status: this.devices.get(s.sensorId)?.status ?? null };
      if (!withOccupant) return base;
      const session = this.activeSessionOfSlot(s.id);
      const v = session && this.vehicles.get(session.vehicle_id);
      return { ...base, session_id: session?.session_id ?? null, plate: v?.plate ?? null, owner_kind: v?.owner_kind ?? null };
    });
  }

  levelStats() {
    return this.model.parkingLevels.map((l) => {
      const list = [...this.slots.values()].filter((s) => s.level === l.id);
      const c = (st) => list.filter((s) => s.status === st).length;
      return {
        id: l.id, name: l.name, short_name: l.shortName, ordinal: l.ordinal, total: list.length,
        free: c('FREE'), reserved: c('RESERVED'), occupied: c('OCCUPIED'), blocked: c('BLOCKED'),
        free_ev: list.filter((s) => s.status === 'FREE' && s.type === 'EV').length,
        free_accessible: list.filter((s) => s.status === 'FREE' && s.type === 'ACCESSIBLE').length,
        occupancy_pct: Math.round((1000 * (c('OCCUPIED') + c('RESERVED'))) / list.length) / 10,
      };
    });
  }

  kpi() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const all = [...this.slots.values()];
    const c = (st) => all.filter((s) => s.status === st).length;
    return {
      total_slots: all.length, free_slots: c('FREE'), occupied_slots: c('OCCUPIED'),
      reserved_slots: c('RESERVED'), blocked_slots: c('BLOCKED'),
      entries_today: this.sessions.filter((s) => new Date(s.entered_at) >= today).length,
      exits_today: this.sessions.filter((s) => s.exited_at && new Date(s.exited_at) >= today).length,
      revenue_today_vnd: this.sessions.filter((s) => s.exited_at && new Date(s.exited_at) >= today).reduce((a, s) => a + (s.fee_vnd ?? 0), 0),
      devices_offline: [...this.devices.values()].filter((d) => d.status !== 'ONLINE').length,
    };
  }

  occupancyHourly() {
    const out = [];
    const base = new Date(); base.setMinutes(0, 0, 0);
    const total = this.slots.size;
    for (let h = 23; h >= 0; h -= 1) {
      const t = new Date(base.getTime() - h * 3600e3);
      if (h === 0) {
        const busy = [...this.slots.values()].filter((s) => s.status === 'OCCUPIED' || s.status === 'RESERVED').length;
        out.push({ hour: t.toISOString(), occupancy_pct: Math.round((1000 * busy) / total) / 10 });
      } else {
        const hod = t.getHours();
        const target = 0.30 + 0.62 * Math.exp(-((hod - 12.5) ** 2) / 8) + 0.25 * Math.exp(-((hod - 18) ** 2) / 4);
        out.push({ hour: t.toISOString(), occupancy_pct: Math.round(Math.min(98, target * 100) * 10) / 10 });
      }
    }
    return out;
  }

  listSessions({ limit = 50, plate, active } = {}) {
    const key = plate ? plateKey(plate) : null;
    return this.sessions
      .filter((s) => (!active || s.status === 'RESERVED' || s.status === 'PARKED')
        && (!key || plateKey(this.vehicles.get(s.vehicle_id)?.plate).includes(key)))
      .sort((a, b) => new Date(b.entered_at) - new Date(a.entered_at))
      .slice(0, limit)
      .map((s) => this.view(s));
  }

  /* ----------------------------- nghiệp vụ ----------------------------- */
  expireReservations() {
    const now = Date.now();
    for (const s of this.sessions) {
      if (s.status === 'RESERVED' && s.reservation_expires_at && new Date(s.reservation_expires_at).getTime() < now) {
        s.status = 'EXPIRED';
        if (this.slots.get(s.slot_id)?.status === 'RESERVED') this.setStatus(s.slot_id, 'FREE', 'EXPIRY', s.session_id);
      }
    }
  }

  /** = ops.rank_free_slots */
  rankFreeSlots({ gate, vehicleType = 'CAR', destination = null, preferredLevel = null, maxResults = 10 }) {
    const gateNode = this.model.gate(gate);
    if (!gateNode) throw new ApiError(`Không tìm thấy cổng ${gate}`, { code: 'P0002' });
    const types = compatibleSlotTypes(vehicleType);
    const destNode = destination ? this.model.nodeOfSpace(destination) : null;
    const walk = destNode ? travelCostsFrom(this.model, destNode.id, 'WALKING') : null;
    const drive = this.driveCost.get(gateNode.id);

    const rows = [];
    for (const s of this.slots.values()) {
      if (s.status !== 'FREE' || !types.includes(s.type)) continue;
      const d = drive.get(s.id);
      if (d === undefined) continue;
      const w = walk ? walk.get(s.nodeId) : null;
      if (walk && w === undefined) continue;
      const score = d + (w ?? 0) + 60 * types.indexOf(s.type) + (preferredLevel && s.level !== preferredLevel ? 120 : 0);
      rows.push({ slot_id: s.id, level_id: s.level, zone: s.zone, slot_type: s.type, drive_cost_s: d, walk_cost_s: w, score });
    }
    return rows.sort((a, b) => a.score - b.score).slice(0, maxResults);
  }

  /** = ops.allocate_slot → trả session (thô) */
  allocateSlot({ vehicleId, gate, slotId = null, destination = null, preferredLevel = null, holdMinutes = 15 }) {
    this.expireReservations();
    const vehicle = this.vehicles.get(vehicleId);
    if (!vehicle) throw new ApiError(`Xe ${vehicleId} chưa đăng ký`, { code: 'P0002' });
    if (this.activeSessionOfVehicle(vehicleId)) throw new ApiError(`Xe ${vehicle.plate} đang có phiên gửi xe hoạt động`, { code: '23505' });

    let chosen = slotId;
    if (chosen) {
      if (this.slots.get(chosen)?.status !== 'FREE') throw new ApiError(`Ô ${chosen} không còn trống`, { code: '40001' });
    } else {
      chosen = this.rankFreeSlots({ gate, vehicleType: vehicle.vehicle_type, destination, preferredLevel, maxResults: 1 })[0]?.slot_id;
      if (!chosen) throw new ApiError(`Bãi đã hết chỗ phù hợp cho xe ${vehicle.plate}`, { code: 'P0001' });
    }

    const now = new Date();
    const session = {
      session_id: this.seq++, vehicle_id: vehicleId, slot_id: chosen, entry_gate: gate, exit_gate: null,
      destination_space_id: destination, status: 'RESERVED',
      entered_at: now.toISOString(), reserved_at: now.toISOString(),
      reservation_expires_at: new Date(now.getTime() + holdMinutes * 60e3).toISOString(),
      parked_at: null, left_slot_at: null, exited_at: null, fee_vnd: null, ticket_code: genTicket(),
      allocation_strategy: slotId ? 'USER_PICK' : destination ? 'NEAREST_TO_DESTINATION' : 'NEAREST_TO_GATE',
    };
    this.sessions.push(session);
    this.setStatus(chosen, 'RESERVED', 'ALLOCATOR', session.session_id);
    return session;
  }

  /** = ops.vehicle_entry */
  vehicleEntry({ rfidTag, gate, destination = null, preferredLevel = null }) {
    let vehicle = [...this.vehicles.values()].find((v) => v.rfid_tag === rfidTag);
    if (!vehicle) {
      vehicle = { vehicle_id: `GUEST_${rfidTag}`, rfid_tag: rfidTag, plate: `TẠM-${rfidTag}`, vehicle_type: 'CAR', owner_kind: 'VISITOR', owner_name: null, owner_phone: null, apartment_space_id: null };
      this.vehicles.set(vehicle.vehicle_id, vehicle);
    }
    return this.view(this.allocateSlot({ vehicleId: vehicle.vehicle_id, gate, destination, preferredLevel }));
  }

  /** = ops.confirm_parked */
  confirmParked(slotId, source = 'SENSOR') {
    const slot = this.slots.get(slotId);
    if (!slot) throw new ApiError(`Không có ô ${slotId}`, { code: 'P0002' });
    const session = this.sessions.find((s) => s.slot_id === slotId && s.status === 'RESERVED');
    if (slot.status === 'RESERVED' && session) {
      session.status = 'PARKED';
      session.parked_at = this.now();
      this.setStatus(slotId, 'OCCUPIED', source, session.session_id);
    } else if (slot.status === 'FREE') {
      this.setStatus(slotId, 'OCCUPIED', `${source}_UNPLANNED`);
    }
    return slot.status;
  }

  /** = ops.slot_vacated */
  slotVacated(slotId, source = 'SENSOR') {
    const slot = this.slots.get(slotId);
    if (slot?.status !== 'OCCUPIED') return slot?.status;
    const session = this.sessions.find((s) => s.slot_id === slotId && s.status === 'PARKED');
    if (session) session.left_slot_at = this.now();
    this.setStatus(slotId, 'FREE', source, session?.session_id);
    return slot.status;
  }

  /** = iot.ingest_sensor */
  ingestSensor(deviceId, occupied) {
    const device = this.devices.get(deviceId);
    if (!device) throw new ApiError(`Thiết bị ${deviceId} không tồn tại`, { code: 'P0002' });
    device.status = 'ONLINE';
    const status = occupied ? this.confirmParked(device.slotId) : this.slotVacated(device.slotId);
    return { device_id: deviceId, slot_status: status };
  }

  /** = ops.complete_session — tính phí, hoàn tất, trả chỗ */
  completeSession(session, gate) {
    if (!session || (session.status !== 'RESERVED' && session.status !== 'PARKED')) throw new ApiError('Phiên gửi xe không còn hoạt động', { code: 'P0002' });
    const vehicle = this.vehicles.get(session.vehicle_id);
    session.status = 'COMPLETED';
    session.exited_at = this.now();
    session.exit_gate = gate;
    session.fee_vnd = calcFee(vehicle.vehicle_type, session.entered_at, session.exited_at);
    const slot = this.slots.get(session.slot_id);
    if (slot && (slot.status === 'RESERVED' || slot.status === 'OCCUPIED')) this.setStatus(slot.id, 'FREE', 'EXIT', session.session_id);
    return session;
  }

  /** = ops.vehicle_exit (cổng đọc thẻ RFID) */
  vehicleExit(rfidTag, gate) {
    const vehicle = [...this.vehicles.values()].find((v) => v.rfid_tag === rfidTag);
    const session = vehicle && this.activeSessionOfVehicle(vehicle.vehicle_id);
    if (!session) throw new ApiError(`Không có phiên gửi xe hoạt động cho thẻ ${rfidTag}`, { code: 'P0002' });
    return this.view(this.completeSession(session, gate));
  }

  cancelSession(s) {
    if (s?.status === 'RESERVED') {
      s.status = 'CANCELLED';
      if (this.slots.get(s.slot_id)?.status === 'RESERVED') this.setStatus(s.slot_id, 'FREE', 'USER_CANCEL', s.session_id);
    }
    return s;
  }

  /* ------------------- gửi xe công khai (biển số + mã vé) ------------------- */
  /** = ops.check_in */
  checkIn({ plate, gate, vehicleType = 'CAR', ownerKind = 'VISITOR', ownerName = null, ownerPhone = null, apartment = null, destination = null, slotId = null, holdMinutes = 15 }) {
    const key = plateKey(plate);
    if (key.length < 5 || key.length > 12) throw new ApiError(`Biển số "${plate}" không hợp lệ`, { code: '22023' });
    const resident = ownerKind === 'RESIDENT';
    if (resident) {
      if (!ownerName?.trim() || !PHONE_RE.test(ownerPhone ?? '')) throw new ApiError('Cư dân cần nhập họ tên và số điện thoại hợp lệ', { code: '22023' });
      if (this.model.spaceById.get(apartment)?.class !== 'UNIT') throw new ApiError('Căn hộ không hợp lệ', { code: '22023' });
    }
    let v = this.vehicleByPlate(plate);
    if (!v) {
      v = { vehicle_id: key, plate: plate.trim().toUpperCase(), vehicle_type: vehicleType, owner_kind: ownerKind, owner_name: null, owner_phone: null, apartment_space_id: null, rfid_tag: null };
      this.vehicles.set(key, v);
    }
    v.vehicle_type = vehicleType;
    if (resident) Object.assign(v, { owner_kind: 'RESIDENT', owner_name: ownerName.trim(), owner_phone: ownerPhone.trim(), apartment_space_id: apartment });
    return this.allocateSlot({ vehicleId: v.vehicle_id, gate, slotId, destination: destination ?? v.apartment_space_id, holdMinutes: Math.min(Math.max(holdMinutes, 5), 30) });
  }

  /** = ops.session_by_ticket */
  sessionByTicket(plate, ticket) {
    const s = this.activeSessionOfPlate(plate);
    if (!s || s.ticket_code !== String(ticket ?? '').trim().toUpperCase()) {
      throw new ApiError('Biển số hoặc mã vé không đúng, hoặc phiên đã kết thúc', { code: '28000', status: 403 });
    }
    return s;
  }

  /** = api.find_car — chỉ vị trí */
  findCar(plate) {
    const s = this.activeSessionOfPlate(plate);
    if (!s) return null;
    return { plate: this.vehicles.get(s.vehicle_id).plate, slot_id: s.slot_id, level_id: this.slots.get(s.slot_id).level, status: s.status, entered_at: s.entered_at };
  }

  /* ------------------------------ tài khoản ------------------------------ */
  login(username, password) {
    const u = this.staff.find((x) => x.username === String(username ?? '').trim().toLowerCase() && x.active);
    if (!u || u.password !== password) throw new ApiError('Sai tên đăng nhập hoặc mật khẩu', { code: '28P01', status: 403 });
    u.last_login_at = this.now();
    const expires = new Date(Date.now() + 8 * 3600e3).toISOString();
    return { token: `local:${u.username}:${u.role}`, expires_at: expires, user: { username: u.username, full_name: u.full_name, role: u.role } };
  }

  staffUser(username) {
    const u = this.staff.find((x) => x.username === username);
    return u && { username: u.username, full_name: u.full_name, role: u.role };
  }

  listStaff() {
    return this.staff.map(({ password, ...u }) => u).sort((a, b) => b.role.localeCompare(a.role) || a.username.localeCompare(b.username));
  }

  createStaff({ username, password, fullName, role }) {
    const name = String(username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,32}$/.test(name)) throw new ApiError('Tên đăng nhập 3–32 ký tự: chữ thường, số, dấu . _', { code: '22023' });
    if (this.staff.some((u) => u.username === name)) throw new ApiError(`Tên đăng nhập ${name} đã tồn tại`, { code: '23505' });
    if ((password ?? '').length < 8) throw new ApiError('Mật khẩu phải có ít nhất 8 ký tự', { code: '22023' });
    this.staff.push({ username: name, password, full_name: fullName.trim(), role, active: true, created_at: this.now(), last_login_at: null });
    return this.listStaff();
  }

  updateStaff({ username, fullName, role, active }, currentUser) {
    const u = this.staff.find((x) => x.username === username);
    if (!u) throw new ApiError(`Không có tài khoản ${username}`, { code: 'P0002' });
    if (username === currentUser && (active === false || role === 'OPERATOR')) throw new ApiError('Không thể tự khóa hoặc tự hạ quyền tài khoản đang đăng nhập', { code: '42501' });
    if (fullName != null) u.full_name = fullName;
    if (role != null) u.role = role;
    if (active != null) u.active = active;
    return this.listStaff();
  }

  resetStaffPassword({ username, password }) {
    const u = this.staff.find((x) => x.username === username);
    if (!u) throw new ApiError(`Không có tài khoản ${username}`, { code: 'P0002' });
    if ((password ?? '').length < 8) throw new ApiError('Mật khẩu phải có ít nhất 8 ký tự', { code: '22023' });
    u.password = password;
    return { username, reset: true };
  }

  setSlotStatus(slotId, status, source) {
    if (!this.slots.has(slotId)) throw new ApiError(`Không có ô ${slotId}`, { code: 'P0002' });
    this.setStatus(slotId, status, source);
    return { slot_id: slotId, status };
  }

  /** = ops.lock_zone — polygon WKT 2D đơn giản */
  lockZone({ levelId, polygonWkt, reason, createdBy = null }) {
    const ring = parseWktPolygon(polygonWkt);
    const lock = { lock_id: this.locks.length + 1, level_id: levelId, reason, ring, geometry: { type: 'Polygon', coordinates: [ring] }, locked_from: this.now(), released_at: null, created_by: createdBy };
    this.locks.push(lock);
    for (const s of this.slots.values()) {
      if (s.level === levelId && s.status === 'FREE' && pointInRing(s.center, ring)) this.setStatus(s.id, 'BLOCKED', 'LOCK');
    }
    for (const e of this.model.edges) {
      const a = this.model.nodeById.get(e.from);
      const b = this.model.nodeById.get(e.to);
      if (a.level === levelId && ['AISLE', 'SLOT_ACCESS', 'LANE'].includes(e.type) && segmentHitsRing(a, b, ring)) e.closed = true;
    }
    this.refreshSlotTravelCost();
    return lock.lock_id;
  }

  releaseZone(lockId) {
    const lock = this.locks.find((l) => l.lock_id === lockId && !l.released_at);
    if (!lock) return { lock_id: lockId, released: false };
    lock.released_at = this.now();
    const others = this.locks.filter((l) => !l.released_at);
    for (const s of this.slots.values()) {
      if (s.level === lock.level_id && s.status === 'BLOCKED' && pointInRing(s.center, lock.ring) && !others.some((o) => pointInRing(s.center, o.ring))) {
        this.setStatus(s.id, 'FREE', 'UNLOCK');
      }
    }
    for (const e of this.model.edges) {
      if (!e.closed) continue;
      const a = this.model.nodeById.get(e.from);
      const b = this.model.nodeById.get(e.to);
      if (a.level === lock.level_id && segmentHitsRing(a, b, lock.ring) && !others.some((o) => segmentHitsRing(a, b, o.ring))) e.closed = false;
    }
    this.refreshSlotTravelCost();
    return { lock_id: lockId, released: true };
  }

  topologyReport() {
    const seen = new Set();
    const stack = [this.model.nodes[0].id];
    while (stack.length) {
      const v = stack.pop();
      if (seen.has(v)) continue;
      seen.add(v);
      for (const { other } of this.model.adjacency.get(v)) stack.push(other);
    }
    return {
      nodes: this.model.nodes.length,
      edges: this.model.edges.length,
      closed_edges: this.model.edges.filter((e) => e.closed).length,
      reachable_nodes: seen.size,
      connected: seen.size === this.model.nodes.length,
      isolated_nodes: this.model.nodes.filter((n) => this.model.adjacency.get(n.id).length === 0).length,
      slots_without_node: this.model.slots.filter((s) => !s.nodeId).length,
      engine: 'Dijkstra (JS, trình duyệt)',
    };
  }

  /* ------------------------- dữ liệu mẫu ban đầu ------------------------ */
  seedDemo() {
    const add = (v) => this.vehicles.set(v.vehicle_id, v);
    const resident = (id, rfid, plate, type, name, phone, apt) => add({ vehicle_id: id, rfid_tag: rfid, plate, vehicle_type: type, owner_kind: 'RESIDENT', owner_name: name, owner_phone: phone, apartment_space_id: apt });
    const visitor = (id, plate, type = 'CAR') => add({ vehicle_id: id, rfid_tag: null, plate, vehicle_type: type, owner_kind: 'VISITOR', owner_name: null, owner_phone: null, apartment_space_id: null });
    resident('CAR_001', 'RFID-0001', '51K-889.26', 'CAR', 'Nguyễn Văn An', '0901234567', 'L07-U05');
    resident('CAR_002', 'RFID-0002', '61A-123.45', 'EV', 'Trần Thị Bình', '0912345678', 'L09-U12');
    resident('CAR_003', 'RFID-0003', '51H-456.78', 'SUV', 'Lê Minh Châu', '0923456789', 'L03-U20');
    resident('CAR_004', 'RFID-0004', '61C-777.01', 'ACCESSIBLE', 'Phạm Quốc Dũng', '0934567890', 'L02-U06');

    const minsAgo = (m) => new Date(Date.now() - m * 60e3).toISOString();
    const prefixes = ['51K', '51H', '61A', '61C', '51G', '30A'];
    let rn = 0;
    for (const s of [...this.slots.values()].sort((a, b) => a.id.localeCompare(b.id))) {
      if (s.status !== 'OCCUPIED' && s.status !== 'RESERVED') continue;
      rn += 1;
      const id = `RES_${String(rn).padStart(4, '0')}`;
      const plate = `${prefixes[rn % 6]}-${String(100 + ((rn * 7) % 900)).padStart(3, '0')}.${String((rn * 13) % 100).padStart(2, '0')}`;
      const type = rn % 9 === 0 ? 'EV' : 'CAR';
      if (rn % 3 !== 0) resident(id, `RFID-R${String(rn).padStart(4, '0')}`, plate, type, `Cư dân ${rn}`, `09${String((rn * 7919) % 1e8).padStart(8, '0')}`, `L${String(2 + (rn % 12)).padStart(2, '0')}-U${String(1 + (rn % 34)).padStart(2, '0')}`);
      else visitor(id, plate, type);
      const parked = s.status === 'OCCUPIED';
      const age = parked ? 20 + ((rn * 37) % 600) : 3;
      this.sessions.push({
        session_id: this.seq++, vehicle_id: id, slot_id: s.id, entry_gate: rn % 2 ? 'G2' : 'G1', exit_gate: null,
        destination_space_id: null, status: parked ? 'PARKED' : 'RESERVED', entered_at: minsAgo(age), reserved_at: minsAgo(age),
        reservation_expires_at: parked ? null : new Date(Date.now() + 12 * 60e3).toISOString(),
        parked_at: parked ? minsAgo(age - 3) : null, left_slot_at: null, exited_at: null, fee_vnd: null, allocation_strategy: 'NEAREST_TO_GATE',
        ticket_code: genTicket(),
      });
    }

    // Kịch bản "Xe của tôi": CAR_001 đỗ tại B2-C-014 từ 2g15ph trước, điểm đến Phòng 705
    this.sessions.push({
      session_id: this.seq++, vehicle_id: 'CAR_001', slot_id: 'B2-C-014', entry_gate: 'G1', exit_gate: null,
      destination_space_id: 'L07-U05', status: 'PARKED', entered_at: minsAgo(135), reserved_at: minsAgo(135),
      reservation_expires_at: null, parked_at: minsAgo(132), left_slot_at: null, exited_at: null, fee_vnd: null, allocation_strategy: 'NEAREST_TO_DESTINATION',
      ticket_code: 'AN705K', // demo: biển số 51K-889.26 + mã vé AN705K
    });
    this.slots.get('B2-C-014').status = 'OCCUPIED';

    // Lịch sử vào/ra trong ngày
    const ids = [...this.slots.keys()];
    for (let g = 1; g <= 60; g += 1) {
      const vid = `VIS_${String(g).padStart(4, '0')}`;
      visitor(vid, `51F-${String(200 + g * 3).padStart(3, '0')}.${String((g * 7) % 100).padStart(2, '0')}`);
      const dur = 40 + (g % 180);
      const start = 30 + ((g * 11) % 600) + dur;
      const entered = minsAgo(start);
      const exited = minsAgo(start - dur);
      this.sessions.push({
        session_id: this.seq++, vehicle_id: vid, slot_id: ids[(g * 7) % ids.length], entry_gate: g % 2 ? 'G2' : 'G1', exit_gate: g % 3 ? 'G1' : 'G2',
        destination_space_id: null, status: 'COMPLETED', entered_at: entered, reserved_at: entered, reservation_expires_at: null,
        parked_at: entered, left_slot_at: exited, exited_at: exited, fee_vnd: calcFee('CAR', entered, exited), allocation_strategy: 'NEAREST_TO_GATE',
      });
    }

    // Một vài cảm biến offline để Dashboard có cảnh báo
    [...this.devices.values()].filter((d) => d.type === 'ULTRASONIC_SENSOR').slice(0, 400).filter((_, i) => i % 157 === 3).forEach((d) => { d.status = 'OFFLINE'; });
  }
}

/* ------------------------- hình học 2D tối giản ------------------------- */
function parseWktPolygon(wkt) {
  const body = wkt.replace(/^\s*POLYGON\s*\(\(/i, '').replace(/\)\)\s*$/, '');
  return body.split(',').map((p) => p.trim().split(/\s+/).map(Number));
}

export function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentHitsRing(a, b, ring) {
  if (pointInRing([a.x, a.y], ring) || pointInRing([b.x, b.y], ring)) return true;
  for (let i = 0; i < ring.length - 1; i += 1) {
    if (segmentsIntersect([a.x, a.y], [b.x, b.y], ring[i], ring[i + 1])) return true;
  }
  return false;
}

function segmentsIntersect(p1, p2, p3, p4) {
  const d = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
  const d1 = d(p3, p4, p1); const d2 = d(p3, p4, p2); const d3 = d(p1, p2, p3); const d4 = d(p1, p2, p4);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
