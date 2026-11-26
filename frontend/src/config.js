/** Cấu hình ứng dụng — đọc từ biến môi trường Vite (.env) */
const env = import.meta.env;

export const CONFIG = Object.freeze({
  apiUrl: (env.VITE_API_URL ?? '').replace(/\/$/, ''),
  pollMs: Number(env.VITE_POLL_MS ?? 3000),
  useGlb: env.VITE_USE_GLB === 'true',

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

  /** Ngưỡng LOD theo khoảng cách camera (m) — khớp indoor.model_asset */
  lod: { lod0From: 260, lod1From: 140, lod3Below: 60 },

  hotline: { sos: '114', management: '0274 3 888 999' },
});

export const IS_API_MODE = CONFIG.apiUrl.length > 0;
