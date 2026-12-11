/** Lỗi nghiệp vụ thống nhất giữa backend REST và engine cục bộ */
export class ApiError extends Error {
  constructor(message, { code = 'ERROR', status = 400, details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
