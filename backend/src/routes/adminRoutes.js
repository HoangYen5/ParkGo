import { adminController as c } from '../controllers/adminController.js';

/** Nhóm QUẢN TRỊ — cần JWT role gis_admin */
export const adminRoutes = [
  ['get', '/admin/topology', c.topologyReport, 'Kiểm tra topo mạng (liên thông, node cô lập)'],
  ['post', '/admin/space-edits', c.saveSpaceEdits, 'Lưu sửa tên / xóa không gian',
    { body: { edits: [{ space_id: 'L07-U05', name: 'Phòng 705' }], deletions: [] } }],
  ['get', '/staff', c.staffUsers, 'Danh sách tài khoản nhân viên'],
  ['post', '/staff', c.createStaff, 'Tạo tài khoản', { body: { username: 'nv01', password: 'MatKhau@123', fullName: 'Nhân viên', role: 'OPERATOR' } }],
  ['patch', '/staff/:username', c.updateStaff, 'Sửa họ tên / vai trò / khóa tài khoản', { body: { active: false } }],
  ['put', '/staff/:username/password', c.resetStaffPassword, 'Đặt lại mật khẩu', { body: { password: 'MatKhau@123' } }],
];
