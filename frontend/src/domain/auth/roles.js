/**
 * Phân quyền phía giao diện — PHẢN ÁNH (không thay thế) phân quyền trong CSDL.
 * Mọi kiểm tra thật nằm ở PostgreSQL (GRANT theo role web_anon / operator / gis_admin);
 * ở đây chỉ dùng để ẩn/hiện menu và chặn trang không phù hợp.
 */
export const ACCESS = Object.freeze({
  PUBLIC: 'PUBLIC',     // người dân / khách — không đăng nhập
  OPERATOR: 'OPERATOR', // nhân viên vận hành
  ADMIN: 'ADMIN',       // quản trị hệ thống
});

const LEVEL = { PUBLIC: 0, OPERATOR: 1, ADMIN: 2 };

export const ROLE_META = Object.freeze({
  OPERATOR: { label: 'Nhân viên vận hành', short: 'Vận hành', icon: 'badge', db: 'operator' },
  ADMIN: { label: 'Quản trị hệ thống', short: 'Quản trị', icon: 'admin_panel_settings', db: 'gis_admin' },
});

/** Quyền hiện tại từ trạng thái đăng nhập */
export const currentAccess = (auth) => auth?.user?.role ?? ACCESS.PUBLIC;

/** Người dùng có đủ quyền `required` không (ADMIN ⊃ OPERATOR ⊃ PUBLIC) */
export const hasAccess = (auth, required = ACCESS.PUBLIC) => LEVEL[currentAccess(auth)] >= LEVEL[required];

export const isStaff = (auth) => hasAccess(auth, ACCESS.OPERATOR);
