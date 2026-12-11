import jwt from 'jsonwebtoken';
import { HttpError } from './errors.js';

const RANK = { web_anon: 0, operator: 1, gis_admin: 2 };

/**
 * Đọc JWT (Authorization: Bearer ...) do api.login ký bằng auth.settings.jwt_secret.
 * Không có token → người dân (web_anon). Token sai/hết hạn → 401.
 */
export function authenticate(req, _res, next) {
  const header = req.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) { req.auth = { role: 'web_anon', claims: {} }; return next(); }
  try {
    const claims = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!(claims.role in RANK)) throw new Error('role');
    req.auth = { role: claims.role, username: claims.username, claims };
    next();
  } catch (e) {
    next(new HttpError(401, e.name === 'TokenExpiredError'
      ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' : 'Token không hợp lệ', 'JWT_INVALID'));
  }
}

/** Chặn sớm ở tầng API; DB vẫn kiểm lại bằng GRANT */
export const requireRole = (role) => (req, _res, next) => {
  if (req.auth.role === 'web_anon') return next(new HttpError(401, 'Vui lòng đăng nhập', 'AUTH_REQUIRED'));
  if ((RANK[req.auth.role] ?? -1) < RANK[role]) return next(new HttpError(403, 'Bạn không có quyền thực hiện thao tác này', '42501'));
  next();
};
