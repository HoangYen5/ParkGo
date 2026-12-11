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
   * Ngưỡng LOD theo ĐỘ CAO CAMERA so với mặt đất (m) — 4 mức LOD của nhóm (tòa nhà cao ~45 m):
   *   0–100 m   LOD3 — ô đỗ, cửa, cột, thiết bị và chi tiết cần thiết (dẫn đường cục bộ, vận hành)
   *   100–180 m LOD2 — mặt bằng tầng, vùng đỗ, hành lang, lối dốc (quản lý, phân tích mạng)
   *   180–300 m LOD1 — khối công trình và khối tầng đơn giản (cấu trúc chiều đứng)
   *   > 300 m   LOD0 — dấu chân công trình và phạm vi khu đất (định vị tổng thể)
   * devicesBelow: thiết bị IoT chỉ hiện khi camera gần điểm nhìn hơn (khoảng cách, m).
   */
  lod: { detailBelow: 100, planBelow: 180, blockBelow: 300, hysteresis: 8, devicesBelow: 60 },

  hotline: { sos: '114', management: '0274 3 888 999' },
});

export const IS_API_MODE = CONFIG.apiUrl.length > 0;
