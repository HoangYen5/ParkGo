import { publicService as svc } from '../services/publicService.js';
import { requireFields, toInt } from './helpers.js';

/** Controller: đọc & kiểm tra input HTTP → gọi service → trả JSON */
export const publicController = {
  buildingModel: async (req, res) => res.json(await svc.buildingModel(req.auth)),
  slotStates: async (req, res) => res.json(await svc.slotStates(req.auth)),
  levelStats: async (req, res) => res.json(await svc.levelStats(req.auth)),

  rankSlots: async (req, res) => {
    const q = req.query;
    requireFields(q, ['gate']);
    res.json(await svc.rankSlots(req.auth, {
      gate: q.gate, vehicleType: q.vehicleType, destination: q.destination || null,
      preferredLevel: q.preferredLevel || null, maxResults: toInt(q.maxResults, 'maxResults', { optional: true }),
    }));
  },

  checkIn: async (req, res) => {
    requireFields(req.body, ['plate', 'gate']);
    const holdMinutes = toInt(req.body.holdMinutes, 'holdMinutes', { optional: true });
    res.status(201).json(await svc.checkIn(req.auth, { ...req.body, holdMinutes }));
  },

  // Vé (biển số + mã vé) gửi trong body, không đặt trên URL → không lộ trong log/lịch sử trình duyệt
  mySession: async (req, res) => {
    requireFields(req.body, ['plate', 'ticket']);
    res.json(await svc.mySession(req.auth, req.body));
  },
  cancelMyReservation: async (req, res) => {
    requireFields(req.body, ['plate', 'ticket']);
    res.json(await svc.cancelMyReservation(req.auth, req.body));
  },
  confirmMyParking: async (req, res) => {
    requireFields(req.body, ['plate', 'ticket']);
    res.json(await svc.confirmMyParking(req.auth, req.body));
  },
  checkOut: async (req, res) => {
    requireFields(req.body, ['plate', 'ticket', 'gate']);
    res.json(await svc.checkOut(req.auth, req.body));
  },

  findCar: async (req, res) => res.json(await svc.findCar(req.auth, req.params.plate)),

  route: async (req, res) => {
    requireFields(req.query, ['from', 'to']);
    const toNodes = String(req.query.to).split(',').map((v) => toInt(v, 'to'));
    res.json(await svc.route(req.auth, { fromNode: toInt(req.query.from, 'from'), toNodes, mode: req.query.mode }));
  },
  evacuationRoute: async (req, res) => {
    requireFields(req.query, ['from']);
    res.json(await svc.evacuationRoute(req.auth, toInt(req.query.from, 'from')));
  },
};
