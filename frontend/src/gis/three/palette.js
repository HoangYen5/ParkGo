/** Bảng màu 3D — đồng bộ với design tokens (styles/tokens.css) */
export const PALETTE = Object.freeze({
  background: 0xf1ede4,
  ground: 0xe6e0d3,
  amber: 0xffc107,
  amberDeep: 0xff8f00,
  dark: 0x1f1f1f,
  green: 0x2e7d32,
  red: 0xd32f2f,
  reserved: 0xf9a825,
  blocked: 0x8d877c,
  wall: 0xfbfaf7,
  wallEdge: 0x5f5b53,
  glass: 0xcfd8dc,
  podium: 0x6d675d,
  ev: 0x00acc1,
  accessible: 0x1e88e5,
  evac: 0x00c853,
  walk: 0xffb300,
});

export const STATUS_COLOR = Object.freeze({
  FREE: PALETTE.green,
  RESERVED: PALETTE.reserved,
  OCCUPIED: PALETTE.red,
  BLOCKED: PALETTE.blocked,
});

export const CAR_COLORS = [0xeceff1, 0x263238, 0x90a4ae, 0xb71c1c, 0x1565c0, 0x37474f, 0xf5f5f5, 0x4e342e];
