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
   * Ngưỡng LOD (theo CityGML) theo ĐỘ CAO CAMERA so với mặt đất (m). Tòa nhà cao ~45 m, khối đế 105 × 66 m:
   *   0–100 m   LOD4 nội thất   — cắt mở tầng đang xem: ô đỗ, phòng, tuyến đường
   *   100–180 m LOD3 kiến trúc  — vật liệu thật, ban công, chi tiết mặt ngoài
   *   180–300 m LOD2 có mái     — hình khối, mái, sân (một màu)
   *   300–450 m LOD1 khối       — đùn footprint, mái phẳng
   *   > 450 m   LOD0 dấu chân   — footprint tháp + khối đế vẽ phẳng
   * devicesBelow: thiết bị IoT chỉ hiện khi camera gần điểm nhìn hơn (khoảng cách, m).
   */
  lod: { interiorBelow: 100, detailBelow: 180, shapeBelow: 300, blockBelow: 450, hysteresis: 8, devicesBelow: 60 },

  hotline: { sos: '114', management: '0274 3 888 999' },
});

export const IS_API_MODE = CONFIG.apiUrl.length > 0;
