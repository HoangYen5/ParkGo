import { ACCESS } from '../domain/auth/roles.js';

/**
 * Bảng định tuyến — mỗi trang tương ứng một màn hình trên Stitch.
 *  access: PUBLIC (người dân, không đăng nhập) | OPERATOR | ADMIN
 *  nav   : 'rail' (desktop) và/hoặc 'tab' (mobile)
 */
export const ROUTES = [
  // Người dân / khách — KHÔNG cần đăng nhập
  { path: '/map', title: 'Bản đồ', icon: 'map', access: ACCESS.PUBLIC, nav: ['rail', 'tab'], page: () => import('../pages/map/MapPage.js') },
  { path: '/find', title: 'Gửi xe', icon: 'local_parking', access: ACCESS.PUBLIC, nav: ['rail', 'tab'], page: () => import('../pages/find/FindSpotPage.js') },
  { path: '/navigate', title: 'Chỉ đường', icon: 'near_me', access: ACCESS.PUBLIC, nav: ['rail'], page: () => import('../pages/navigate/NavigationPage.js') },
  { path: '/my-car', title: 'Xe của tôi', icon: 'directions_car', access: ACCESS.PUBLIC, nav: ['rail', 'tab'], page: () => import('../pages/mycar/MyCarPage.js') },
  { path: '/more', title: 'Tiện ích', icon: 'apps', access: ACCESS.PUBLIC, nav: ['tab'], page: () => import('../pages/more/MorePage.js') },
  { path: '/evacuation', title: 'Sơ tán', icon: 'emergency', access: ACCESS.PUBLIC, nav: [], page: () => import('../pages/evacuation/EvacuationPage.js') },
  { path: '/login', title: 'Đăng nhập quản lý', icon: 'login', access: ACCESS.PUBLIC, nav: [], page: () => import('../pages/login/LoginPage.js') },

  // Bộ phận quản lý — cần đăng nhập
  { path: '/dashboard', title: 'Điều hành', icon: 'monitoring', access: ACCESS.OPERATOR, nav: ['rail'], page: () => import('../pages/dashboard/DashboardPage.js') },
  { path: '/admin', title: 'Dữ liệu & TK', icon: 'deployed_code', access: ACCESS.ADMIN, nav: ['rail'], page: () => import('../pages/admin/AdminPage.js') },
];
