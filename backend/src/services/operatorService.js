import { callApi, queryJson } from '../db.js';

/** Nghiệp vụ VẬN HÀNH (role operator) */
export const operatorService = {
  slotOccupancy: (auth) => queryJson(auth, 'SELECT * FROM api.slot_occupancy'),
  kpi: async (auth) => (await queryJson(auth, 'SELECT * FROM api.dashboard_kpi'))[0] ?? null,
  occupancyHourly: (auth) => queryJson(auth, 'SELECT * FROM api.occupancy_hourly'),
  vehicles: (auth) => queryJson(auth, 'SELECT * FROM api.vehicles ORDER BY plate'),
  sessions: (auth, { limit, plate, active }) => queryJson(auth,
    `SELECT * FROM api.sessions
     WHERE ($1::text IS NULL OR plate ILIKE '%' || $1 || '%')
       AND (NOT $2::boolean OR status IN ('RESERVED', 'PARKED'))
     ORDER BY entered_at DESC LIMIT $3`, [plate ?? null, active, limit]),
  activeZoneLocks: (auth) => queryJson(auth, 'SELECT * FROM api.zone_locks WHERE released_at IS NULL ORDER BY lock_id DESC'),
  vehicleEntry: (auth, a) => callApi(auth, 'vehicle_entry', {
    rfid_tag: a.rfidTag, gate: a.gate, destination: a.destination, preferred_level: a.preferredLevel,
  }),
  vehicleExit: (auth, { rfidTag, gate }) => callApi(auth, 'vehicle_exit', { rfid_tag: rfidTag, gate }),
  vehicleExitByPlate: (auth, { plate, gate }) => callApi(auth, 'vehicle_exit_by_plate', { plate, gate }),
  sensorUpdate: (auth, deviceId, occupied) => callApi(auth, 'sensor_update', { device_id: deviceId, occupied }),
  confirmParked: (auth, slotId) => callApi(auth, 'confirm_parked', { slot_id: slotId }),
  cancelReservation: (auth, sessionId) => callApi(auth, 'cancel_reservation', { session_id: sessionId }),
  setSlotStatus: (auth, slotId, status) => callApi(auth, 'set_slot_status', { slot_id: slotId, status }),
  lockZone: (auth, { levelId, polygonWkt, reason }) => callApi(auth, 'lock_zone', { level_id: levelId, polygon_wkt: polygonWkt, reason }),
  releaseZone: (auth, lockId) => callApi(auth, 'release_zone', { lock_id: lockId }),
};
