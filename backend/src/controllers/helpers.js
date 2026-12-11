import { HttpError } from '../middleware/errors.js';

export { requireFields } from '../middleware/errors.js';

/** Số nguyên từ URL/body; sai định dạng → 400 trước khi chạm CSDL */
export function toInt(value, name, { optional = false } = {}) {
  if (optional && (value === undefined || value === '')) return undefined;
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new HttpError(400, `${name} phải là số nguyên`, 'VALIDATION');
  return n;
}

export function toBool(value, name) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 'false') return value === 'true';
  throw new HttpError(400, `${name} phải là true/false`, 'VALIDATION');
}
