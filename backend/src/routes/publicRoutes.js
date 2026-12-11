import { publicController as c } from '../controllers/publicController.js';
import { authController as a } from '../controllers/authController.js';

/**
 * Bảng định tuyến: [phương thức, đường dẫn, controller, mô tả, tài liệu Swagger]
 * Nhóm CÔNG KHAI — người dân dùng không cần đăng nhập (role web_anon).
 */
export const publicRoutes = [
  ['post', '/auth/login', a.login, 'Đăng nhập nhân viên → JWT', { body: { username: 'vanhanh', password: 'VanHanh@2026' } }],

  ['get', '/building-model', c.buildingModel, 'Mô hình tòa nhà: tầng, không gian, ô đỗ, mạng (LOD0–3)'],
  ['get', '/slots', c.slotStates, 'Trạng thái mọi ô đỗ'],
  ['get', '/slots/ranking', c.rankSlots, 'Xếp hạng ô trống gần lối vào/điểm đến',
    { query: ['gate*', 'vehicleType', 'destination', 'preferredLevel', 'maxResults'] }],
  ['get', '/levels/stats', c.levelStats, 'Thống kê trống/đầy theo tầng'],

  ['post', '/tickets', c.checkIn, 'Gửi xe: cấp ô + giữ chỗ, trả mã vé',
    { body: { plate: '59A-123.45', gate: 'G1', vehicleType: 'CAR', ownerKind: 'VISITOR', destination: 'L07-U05' } }],
  ['post', '/tickets/lookup', c.mySession, 'Xem phiên gửi xe của tôi (biển số + mã vé)', { body: { plate: '51K-889.26', ticket: 'AN705K' } }],
  ['post', '/tickets/confirm-parking', c.confirmMyParking, 'Tôi đã đỗ xe', { body: { plate: '', ticket: '' } }],
  ['post', '/tickets/cancel', c.cancelMyReservation, 'Hủy giữ chỗ', { body: { plate: '', ticket: '' } }],
  ['post', '/tickets/check-out', c.checkOut, 'Lấy xe ra, tính phí', { body: { plate: '', ticket: '', gate: 'G1' } }],

  ['get', '/cars/:plate/location', c.findCar, 'Tìm vị trí xe theo biển số'],
  ['get', '/routes', c.route, 'Chỉ đường ngắn nhất (pgRouting)', { query: ['from*', 'to*', 'mode'] }],
  ['get', '/routes/evacuation', c.evacuationRoute, 'Đường thoát hiểm gần nhất', { query: ['from*'] }],
];
