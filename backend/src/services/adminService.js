import { callApi } from '../db.js';

/** Nghiệp vụ QUẢN TRỊ (role gis_admin) */
export const adminService = {
  topologyReport: (auth) => callApi(auth, 'topology_report'),
  staffUsers: (auth) => callApi(auth, 'staff_users'),
  createStaff: (auth, { username, password, fullName, role }) =>
    callApi(auth, 'create_staff', { username, password, full_name: fullName, role }),
  updateStaff: (auth, username, { fullName, role, active }) =>
    callApi(auth, 'update_staff', { username, full_name: fullName, role, active }),
  resetStaffPassword: (auth, username, password) => callApi(auth, 'reset_staff_password', { username, password }),
  // edits là mảng object → gửi dạng chuỗi JSON cho tham số kiểu json
  saveSpaceEdits: (auth, { edits, deletions }) =>
    callApi(auth, 'save_space_edits', { edits: JSON.stringify(edits ?? []), deletions: deletions ?? [] }),
};
