import { callApi } from '../db.js';

/** Đăng nhập nhân viên: CSDL kiểm mật khẩu (bcrypt) và ký JWT bằng auth.settings.jwt_secret */
export const authService = {
  login: (auth, { username, password }) => callApi(auth, 'login', { username, password }),
  me: (auth) => callApi(auth, 'me'),
};
