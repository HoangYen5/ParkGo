import { authService as svc } from '../services/authService.js';
import { requireFields } from './helpers.js';

export const authController = {
  login: async (req, res) => {
    requireFields(req.body, ['username', 'password']);
    res.json(await svc.login(req.auth, req.body));
  },
  me: async (req, res) => res.json(await svc.me(req.auth)),
};
