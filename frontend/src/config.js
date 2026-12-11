/** Cấu hình ứng dụng — đọc từ biến môi trường Vite (.env) */
const env = import.meta.env;

export const CONFIG = Object.freeze({
  apiUrl: (env.VITE_API_URL ?? '').replace(/\/$/, ''),
  pollMs: Number(env.VITE_POLL_MS ?? 3000),

  /** Dữ liệu demo (khớp db/seed/20_seed_demo_ops.sql, 30_seed_staff.sql) — chỉ hiện gợi ý ở chế độ offline */
  demo: {
    ticket: { plate: '51K-889.26', ticket: 'AN705K' },
    staff: [
      { username: 'vanhanh', password: 'VanHanh@2026', role: 'Vận hành' },
      { username: 'admin', password: 'Admin@2026', role: 'Quản trị' },
    ],
  },
  defaultDestination: 'L07-U05',
  defaultGate: 'G1',
  holdMinutes: 15,

  /**
   * Ngưỡng LOD theo ĐỘ CAO CAMERA so với mặt đất (m). Tòa nhà cao ~45 m, khối đế 105 × 66 m:
   *   0–100 m   LOD3 chi tiết   — nhìn rõ từng tầng, nội thất, ô đỗ
   *   100–250 m LOD2 hình dáng  — cả tòa nhà lọt khung hình, đọc được hình khối, mái, sân
   *   > 250 m   LOD1 khối hộp   — nhìn tổng thể khu đất / bản đồ khu vực
   * devicesBelow: thiết bị IoT chỉ hiện khi camera gần điểm nhìn hơn (khoảng cách, m).
   */
  lod: { detailBelow: 100, shapeBelow: 250, hysteresis: 8, devicesBelow: 60 },

  hotline: { sos: '114', management: '0274 3 888 999' },
});

export const IS_API_MODE = CONFIG.apiUrl.length > 0;
