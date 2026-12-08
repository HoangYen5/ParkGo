/**
 * Sổ đăng ký dịch vụ (service locator) — được điền một lần lúc khởi động
 * để các trang lấy service mà không phải truyền qua nhiều tầng.
 */
export const services = {
  /** @type {ReturnType<import('../services/parkingService.js').createParkingService>} */
  parking: null,
  /** @type {ReturnType<import('../services/routingService.js').createRoutingService>} */
  routing: null,
  /** @type {ReturnType<import('../services/simulator.js').createSimulator>} */
  simulator: null,
  /** @type {ReturnType<import('../services/authService.js').createAuthService>} */
  auth: null,
  /** điều hướng giữa các trang */
  navigate: (path, params) => { location.hash = `#${path}${params ? `?${new URLSearchParams(params)}` : ''}`; },
};
