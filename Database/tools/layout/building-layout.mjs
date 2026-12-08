/**
 * Đặc tả mặt bằng tòa nhà BCONS Green Topaz (số hóa từ Floor_Pic/*.png).
 *
 * Toạ độ trong file này là PIXEL trên ảnh mặt bằng đã thu về 2000×1280
 * (ảnh gốc 4000×2560). Hàm `px()` trong generator chuyển sang hệ toạ độ
 * cục bộ theo mét (SRID 0):  X = (px - ORIGIN_X) / SCALE,  Y = (ORIGIN_Y - py) / SCALE
 *
 * Mọi tầng dùng chung khung camera khi render từ Blender nên các trục thang
 * máy / thang bộ thẳng hàng giữa tầng hầm và tầng tháp.
 */

export const PIXEL_FRAME = { width: 2000, height: 1280 };
export const SCALE_PX_PER_M = 17; // ô đỗ ≈ 42px ≈ 2.5 m
export const ORIGIN = { x: 105, y: 1200 };

export const BUILDING = {
  id: 'BLD_GREEN_TOPAZ',
  code: 'GT',
  name: 'BCONS Green Topaz',
  address: 'Dĩ An, Bình Dương',
  // Điểm neo địa lý (WGS84) của gốc toạ độ cục bộ — dùng để đặt mô hình lên bản đồ nền.
  anchor: { lon: 106.7656, lat: 10.8935, rotationDeg: 0 },
};

/* ------------------------------------------------------------------ */
/* Tầng (LOD1)                                                          */
/* ------------------------------------------------------------------ */
const towerFloors = Array.from({ length: 13 }, (_, i) => {
  const n = i + 1;
  return {
    id: `L${String(n).padStart(2, '0')}`,
    name: `Tầng ${n}`,
    shortName: String(n),
    ordinal: n,
    elevation: n === 1 ? 0 : 4.5 + (n - 2) * 3.3,
    height: n === 1 ? 4.5 : 3.3,
    kind: n === 1 ? 'LOBBY' : 'RESIDENTIAL',
    plan: `mat-bang-tang-${String(n).padStart(2, '0')}`,
  };
});

export const LEVELS = [
  { id: 'B2', name: 'Tầng hầm B2', shortName: 'B2', ordinal: -2, elevation: -6.5, height: 3.2, kind: 'PARKING', plan: 'mat-bang-tang-B2' },
  { id: 'B1', name: 'Tầng hầm B1', shortName: 'B1', ordinal: -1, elevation: -3.3, height: 3.3, kind: 'PARKING', plan: 'mat-bang-tang-B1' },
  ...towerFloors,
  { id: 'RF', name: 'Mái', shortName: 'RF', ordinal: 14, elevation: 4.5 + 12 * 3.3, height: 1.2, kind: 'ROOF', plan: 'mat-bang-tang-ROOF' },
];

/* ------------------------------------------------------------------ */
/* Tầng hầm                                                             */
/* ------------------------------------------------------------------ */
export const BASEMENT = {
  outline: [[105, 80], [1890, 80], [1890, 1200], [105, 1200]],
  /** Ranh cột lưới: mỗi nhịp 3 ô đỗ */
  bayColumns: [350, 477, 604, 730, 857, 984, 1110, 1237, 1363, 1490, 1617],
  /** Dãy ô đỗ: y0..y1 là chiều sâu ô, aisleY là làn xe mà ô quay mặt vào */
  rows: [
    { zone: 'A', y0: 130, y1: 210, aisleY: 280 },
    { zone: 'B', y0: 310, y1: 388, aisleY: 280 },
    { zone: 'C', y0: 388, y1: 470, aisleY: 540 },
    { zone: 'D', y0: 570, y1: 648, aisleY: 540 },
    { zone: 'E', y0: 648, y1: 730, aisleY: 800 },
    { zone: 'F', y0: 830, y1: 908, aisleY: 800 },
    { zone: 'G', y0: 908, y1: 990, aisleY: 1058 },
    { zone: 'H', y0: 1090, y1: 1165, aisleY: 1058 },
  ],
  aisles: [280, 540, 800, 1058],
  aisleHalfWidthPx: 45,
  lanes: { left: 265, right: 1705, y0: 130, y1: 1165, halfWidthPx: 40 },
  /** Lõi giao thông đứng (thang máy + thang bộ) — chiếm chỗ của ô đỗ */
  cores: [
    { id: 'A', rect: [480, 305, 660, 470], lobby: [570, 320], crosswalkX: 570 },
    { id: 'B', rect: [1373, 305, 1520, 485], lobby: [1447, 320], crosswalkX: 1447 },
    { id: 'C', rect: [1298, 790, 1520, 990], lobby: [1409, 820], crosswalkX: 1409 },
  ],
  /** Loại ô đặc biệt (theo zone + số thứ tự) */
  specialSlots: {
    EV: { A: [1, 2, 3, 4, 5, 6], H: [1, 2, 3, 4] },
    WIDE: { H: [27, 28, 29, 30], D: [1, 2] },
  },
};

/* ------------------------------------------------------------------ */
/* Trục thang (dùng chung mọi tầng, B2 → L13)                           */
/* ------------------------------------------------------------------ */
export const SHAFTS = [
  { id: 'A', elevator: [570, 390], stair: [630, 415], label: 'Lõi A (Tây Bắc)' },
  { id: 'B', elevator: [1447, 395], stair: [1400, 430], label: 'Lõi B (Đông Bắc)' },
  { id: 'C', elevator: [1409, 880], stair: [1325, 920], label: 'Lõi C (Đông Nam)' },
];

/* ------------------------------------------------------------------ */
/* Ramp & cổng                                                          */
/* ------------------------------------------------------------------ */
export const GATES = [
  { id: 'G1', name: 'Cổng G1 (Đông)', level: 'L01', at: [1820, 1215], rampTo: { level: 'B1', at: [1820, 875], laneAt: [1705, 875] }, rampRect: [1770, 875, 1870, 1200] },
  { id: 'G2', name: 'Cổng G2 (Tây)', level: 'L01', at: [170, 65], rampTo: { level: 'B1', at: [170, 420], laneAt: [265, 420] }, rampRect: [120, 80, 220, 420] },
];

export const INTER_LEVEL_RAMPS = [
  { id: 'RW', name: 'Ramp Tây B1↔B2', upper: { level: 'B1', at: [172, 500], laneAt: [265, 500] }, lower: { level: 'B2', at: [172, 827], laneAt: [265, 827] }, rect: [122, 502, 222, 827] },
  { id: 'RE', name: 'Ramp Đông B1↔B2', upper: { level: 'B1', at: [1818, 435], laneAt: [1705, 435] }, lower: { level: 'B2', at: [1818, 762], laneAt: [1705, 762] }, rect: [1768, 437, 1868, 762] },
];

/* ------------------------------------------------------------------ */
/* Tầng tháp (L01 – L13)                                                */
/* ------------------------------------------------------------------ */
export const TOWER = {
  footprint: [
    [205, 70], [1490, 70], [1795, 355], [1795, 1210], [1210, 1210], [1210, 822],
    [1405, 780], [1405, 470], [615, 455], [615, 712], [205, 712],
  ],
  corridors: [
    { id: 'W', axis: 'v', x: 398, from: 70, to: 712, rect: [385, 70, 412, 712] },
    { id: 'N', axis: 'h', y: 254, from: 398, to: 1603, rect: [385, 240, 1615, 268] },
    { id: 'E', axis: 'v', x: 1603, from: 254, to: 1210, rect: [1590, 240, 1615, 1210] },
  ],
  cores: [
    { id: 'A', rect: [412, 268, 615, 455], lobby: [500, 330], links: [['N', 500], ['W', 330]] },
    { id: 'B', rect: [1425, 268, 1590, 470], lobby: [1500, 330], links: [['N', 1500], ['E', 330]] },
    { id: 'C', rect: [1340, 800, 1590, 1020], lobby: [1470, 830], links: [['E', 830]] },
  ],
  /**
   * Căn hộ / phòng: rect + cửa. door.corridor = id hành lang (điểm chiếu lên trục),
   * hoặc door.core = id lõi (nối thẳng vào sảnh thang).
   */
  units: [
    // Cánh Tây (1–5)
    ...[[70, 195], [195, 323], [323, 453], [453, 581], [581, 712]].map(([y0, y1]) => ({ rect: [205, y0, 385, y1], door: { corridor: 'W', at: (y0 + y1) / 2 } })),
    // Căn lớn (6)
    { rect: [412, 453, 610, 712], door: { corridor: 'W', at: 580 } },
    // Dãy Bắc ngoài (7–15)
    ...[412, 522, 633, 743, 855, 965, 1075, 1186, 1296].map((x0, i, a) => {
      const x1 = a[i + 1] ?? 1406;
      return { rect: [x0, 70, x1, 240], door: { corridor: 'N', at: (x0 + x1) / 2 } };
    }),
    // Dãy Bắc trong (16–21)
    ...[615, 743, 873, 1002, 1131, 1278].map((x0, i, a) => {
      const x1 = a[i + 1] ?? 1425;
      return { rect: [x0, 268, x1, 455], door: { corridor: 'N', at: (x0 + x1) / 2 } };
    }),
    // Cánh Đông trong (22–24)
    ...[[470, 573], [573, 677], [677, 780]].map(([y0, y1]) => ({ rect: [1405, y0, 1590, y1], door: { corridor: 'E', at: (y0 + y1) / 2 } })),
    // Cánh Đông ngoài (25–30)
    ...[[470, 592], [592, 716], [716, 838], [838, 960], [960, 1085], [1085, 1210]].map(([y0, y1]) => ({ rect: [1615, y0, 1795, y1], door: { corridor: 'E', at: (y0 + y1) / 2 } })),
    // Góc Đông Nam (31–34)
    { rect: [1210, 822, 1340, 1020], door: { core: 'C' } },
    { rect: [1210, 1020, 1340, 1210], door: { core: 'C' } },
    { rect: [1340, 1020, 1465, 1210], door: { core: 'C' } },
    { rect: [1465, 1020, 1590, 1210], door: { corridor: 'E', at: 1115 } },
    // Căn góc Đông Bắc — chỉ có từ tầng 2 trở lên (35–36)
    { rect: [1406, 70, 1590, 240], door: { corridor: 'N', at: 1500 }, fromFloor: 2 },
    { rect: [1615, 290, 1795, 470], door: { corridor: 'E', at: 380 }, fromFloor: 2 },
  ],
  /** Lối thoát hiểm ra ngoài trời tại tầng 1 (nối với thang bộ) */
  exits: [
    { id: 'EXIT_A', shaft: 'A', at: [630, 500], name: 'Lối thoát A' },
    { id: 'EXIT_B', shaft: 'B', at: [1380, 520], name: 'Lối thoát B' },
    { id: 'EXIT_C', shaft: 'C', at: [1325, 1060], name: 'Lối thoát C' },
  ],
};

/** Phân loại công năng tầng 1 */
export const GROUND_UNIT_NAMES = {
  1: 'Sảnh chính', 6: 'Phòng sinh hoạt cộng đồng', 7: 'Văn phòng BQL', 16: 'Shophouse 1', 17: 'Shophouse 2',
  18: 'Cửa hàng tiện lợi', 19: 'Cafe', 31: 'Phòng kỹ thuật', 32: 'Phòng bảo vệ',
};
