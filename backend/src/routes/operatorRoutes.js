import { operatorController as c } from '../controllers/operatorController.js';
import { authController as a } from '../controllers/authController.js';

/** Nhóm VẬN HÀNH — cần JWT role operator (quản trị cũng dùng được) */
export const operatorRoutes = [
  ['get', '/auth/me', a.me, 'Thông tin tài khoản đang đăng nhập'],

  ['get', '/slots/occupancy', c.slotOccupancy, 'Ô đỗ kèm xe đang chiếm'],
  ['patch', '/slots/:slotId/status', c.setSlotStatus, 'Đổi trạng thái ô (FREE/BLOCKED/...)', { body: { status: 'BLOCKED' } }],
  ['post', '/slots/:slotId/confirm-parked', c.confirmParked, 'Xác nhận xe đã vào ô'],

  ['get', '/dashboard/kpi', c.kpi, 'Chỉ số tổng quan (lượt vào/ra, doanh thu, lấp đầy)'],
  ['get', '/dashboard/occupancy-hourly', c.occupancyHourly, 'Tỉ lệ lấp đầy 24 giờ qua'],
  ['get', '/vehicles', c.vehicles, 'Danh bạ phương tiện'],
  ['get', '/sessions', c.sessions, 'Lịch sử phiên gửi xe', { query: ['limit', 'plate', 'active'] }],
  ['post', '/sessions/:id/cancel', c.cancelReservation, 'Hủy giữ chỗ của một phiên'],

  ['post', '/gates/entry', c.vehicleEntry, 'Xe cư dân vào cổng (RFID)', { body: { rfidTag: 'RFID-0001', gate: 'G1' } }],
  ['post', '/gates/exit', c.vehicleExit, 'Xe ra cổng (RFID)', { body: { rfidTag: 'RFID-0001', gate: 'G1' } }],
  ['post', '/gates/exit-by-plate', c.vehicleExitByPlate, 'Xe ra cổng theo biển số', { body: { plate: '', gate: 'G1' } }],
  ['post', '/sensors/:deviceId', c.sensorUpdate, 'Cập nhật cảm biến ô đỗ', { body: { occupied: true } }],

  ['get', '/zone-locks', c.zoneLocks, 'Khu vực đang khóa'],
  ['post', '/zone-locks', c.lockZone, 'Khóa một khu vực (đa giác WKT)',
    { body: { levelId: 'B1', polygonWkt: 'POLYGON((0 0,10 0,10 10,0 10,0 0))', reason: 'Bảo trì' } }],
  ['delete', '/zone-locks/:id', c.releaseZone, 'Mở khóa khu vực'],
];
