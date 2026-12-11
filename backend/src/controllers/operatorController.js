import { operatorService as svc } from '../services/operatorService.js';
import { requireFields, toBool, toInt } from './helpers.js';

export const operatorController = {
  slotOccupancy: async (req, res) => res.json(await svc.slotOccupancy(req.auth)),
  kpi: async (req, res) => res.json(await svc.kpi(req.auth)),
  occupancyHourly: async (req, res) => res.json(await svc.occupancyHourly(req.auth)),
  vehicles: async (req, res) => res.json(await svc.vehicles(req.auth)),

  sessions: async (req, res) => {
    const limit = Math.min(Math.max(toInt(req.query.limit ?? 50, 'limit'), 1), 500);
    const active = req.query.active === undefined ? false : toBool(req.query.active, 'active');
    res.json(await svc.sessions(req.auth, { limit, plate: req.query.plate || null, active }));
  },
  cancelReservation: async (req, res) => res.json(await svc.cancelReservation(req.auth, toInt(req.params.id, 'id'))),

  vehicleEntry: async (req, res) => {
    requireFields(req.body, ['rfidTag', 'gate']);
    res.status(201).json(await svc.vehicleEntry(req.auth, req.body));
  },
  vehicleExit: async (req, res) => {
    requireFields(req.body, ['rfidTag', 'gate']);
    res.json(await svc.vehicleExit(req.auth, req.body));
  },
  vehicleExitByPlate: async (req, res) => {
    requireFields(req.body, ['plate', 'gate']);
    res.json(await svc.vehicleExitByPlate(req.auth, req.body));
  },

  sensorUpdate: async (req, res) => {
    res.json(await svc.sensorUpdate(req.auth, req.params.deviceId, toBool(req.body?.occupied, 'occupied')));
  },
  confirmParked: async (req, res) => res.json(await svc.confirmParked(req.auth, req.params.slotId)),
  setSlotStatus: async (req, res) => {
    requireFields(req.body, ['status']);
    res.json(await svc.setSlotStatus(req.auth, req.params.slotId, req.body.status));
  },

  zoneLocks: async (req, res) => res.json(await svc.activeZoneLocks(req.auth)),
  lockZone: async (req, res) => {
    requireFields(req.body, ['levelId', 'polygonWkt', 'reason']);
    res.status(201).json(await svc.lockZone(req.auth, req.body));
  },
  releaseZone: async (req, res) => res.json(await svc.releaseZone(req.auth, toInt(req.params.id, 'id'))),
};
