import { appStore } from '../state/appStore.js';

const STORAGE_KEY = 'parkgo.staffAuth';

/**
 * Đăng nhập dành cho BỘ PHẬN QUẢN LÝ (vận hành / quản trị).
 * Người dân không cần đăng nhập — họ dùng biển số + mã vé (deviceTicket).
 * Token JWT do CSDL ký (api.login) và gửi kèm mọi request qua adapter.
 */
export function createAuthService(ds) {
  function apply(auth) {
    ds.setToken(auth?.token ?? null);
    appStore.set({ auth });
  }

  function save(auth) {
    try {
      if (auth) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch { /* bộ nhớ trình duyệt bị chặn — chỉ giữ trong phiên tab */ }
  }

  return {
    /** Khôi phục đăng nhập trong cùng tab (sessionStorage — đóng tab là đăng xuất) */
    restore() {
      let auth = null;
      try { auth = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null'); } catch { auth = null; }
      if (auth && new Date(auth.expiresAt) <= new Date()) auth = null;
      save(auth);
      apply(auth);
    },

    async login(username, password) {
      const r = await ds.login({ username, password });
      const auth = { token: r.token, expiresAt: r.expires_at, user: r.user };
      save(auth);
      apply(auth);
      return auth.user;
    },

    logout() {
      save(null);
      apply(null);
    },
  };
}
