/** Lỗi HTTP chủ động ném từ controller/middleware */
export class HttpError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Mã lỗi PostgreSQL (RAISE ... USING ERRCODE trong db/sql) → mã HTTP
const PG_STATUS = {
  '28P01': 401, '28000': 403, '42501': 403, P0002: 404,
  23505: 409, 23503: 409, 40001: 409, P0001: 400,
};

export function notFound(req, _res, next) {
  next(new HttpError(404, `Không có endpoint ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ code: err.code, message: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ code: 'BAD_JSON', message: 'Body không phải JSON hợp lệ' });
  // Lỗi từ PostgreSQL: lớp 22 (dữ liệu sai) → 400; các mã đã biết theo bảng; còn lại là lỗi hệ thống
  if (typeof err.code === 'string' && err.code.length === 5) {
    const status = PG_STATUS[err.code] ?? (err.code.startsWith('22') ? 400 : null);
    if (status) {
      const message = err.code === '42501' ? 'Bạn không có quyền thực hiện thao tác này' : err.message;
      return res.status(status).json({ code: err.code, message, details: err.detail ?? null });
    }
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ code: 'INTERNAL', message: 'Lỗi máy chủ, vui lòng thử lại' });
}

/** Kiểm tra trường bắt buộc (chuỗi không rỗng) — lỗi 400 trước khi chạm CSDL */
export function requireFields(obj, fields) {
  const missing = fields.filter((f) => obj?.[f] === undefined || obj[f] === null || String(obj[f]).trim() === '');
  if (missing.length) throw new HttpError(400, `Thiếu trường bắt buộc: ${missing.join(', ')}`, 'VALIDATION');
}
