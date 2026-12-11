import { adminService as svc } from '../services/adminService.js';
import { HttpError } from '../middleware/errors.js';
import { requireFields } from './helpers.js';

export const adminController = {
  topologyReport: async (req, res) => res.json(await svc.topologyReport(req.auth)),
  staffUsers: async (req, res) => res.json(await svc.staffUsers(req.auth)),
  createStaff: async (req, res) => {
    requireFields(req.body, ['username', 'password', 'fullName', 'role']);
    res.status(201).json(await svc.createStaff(req.auth, req.body));
  },
  updateStaff: async (req, res) => res.json(await svc.updateStaff(req.auth, req.params.username, req.body ?? {})),
  resetStaffPassword: async (req, res) => {
    requireFields(req.body, ['password']);
    res.json(await svc.resetStaffPassword(req.auth, req.params.username, req.body.password));
  },
  saveSpaceEdits: async (req, res) => {
    const { edits = [], deletions = [] } = req.body ?? {};
    if (!Array.isArray(edits) || !Array.isArray(deletions)) throw new HttpError(400, 'edits và deletions phải là mảng', 'VALIDATION');
    res.json(await svc.saveSpaceEdits(req.auth, { edits, deletions }));
  },
};
