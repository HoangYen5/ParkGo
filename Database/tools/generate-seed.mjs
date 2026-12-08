#!/usr/bin/env node
/**
 * Sinh dữ liệu không gian Indoor GIS từ đặc tả mặt bằng.
 *
 *   node tools/generate-seed.mjs
 *
 * Đầu ra (một nguồn sự thật duy nhất cho cả DB và frontend):
 *   - db/seed/10_seed_building.sql      → nạp vào PostGIS
 *   - frontend/src/data/building.json   → frontend dùng khi chạy chế độ offline (không có API)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUILDING, LEVELS, BASEMENT, SHAFTS, GATES, INTER_LEVEL_RAMPS, TOWER,
  SCALE_PX_PER_M, ORIGIN, GROUND_UNIT_NAMES,
} from './layout/building-layout.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ */
/* Tiện ích hình học                                                    */
/* ------------------------------------------------------------------ */
const r2 = (v) => Math.round(v * 100) / 100;
const toM = ([px, py]) => [r2((px - ORIGIN.x) / SCALE_PX_PER_M), r2((ORIGIN.y - py) / SCALE_PX_PER_M)];
/** Hình chữ nhật pixel [x0,y0,x1,y1] → danh sách đỉnh pixel */
const rectPx = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const polyToM = (pts) => pts.map(toM);
const levelById = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
const inRect = ([x, y], [x0, y0, x1, y1], pad = 0) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const polyArea = (pts) => Math.abs(pts.reduce((s, [x, y], i) => {
  const [x2, y2] = pts[(i + 1) % pts.length];
  return s + x * y2 - x2 * y;
}, 0) / 2);

/** PRNG có seed để dữ liệu demo tái lập được */
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261124);

/* ------------------------------------------------------------------ */
/* Kho dữ liệu                                                          */
/* ------------------------------------------------------------------ */
const spaces = [];
const slots = [];
const nodes = [];
const edges = [];
const devices = [];
const nodeIndex = new Map();

function addSpace({ id, level, cls, name, polyPx, height, props = {} }) {
  const polygon = polyToM(polyPx);
  const space = { id, level, class: cls, name, polygon, height: height ?? levelById[level].height, area: r2(polyArea(polygon)), props };
  spaces.push(space);
  return space;
}

/** Lấy hoặc tạo node theo (tầng, toạ độ pixel). Node trùng vị trí được gộp. */
function node(level, pxPt, type = 'JUNCTION', extra = {}) {
  const [x, y] = toM(pxPt);
  const key = `${level}:${x}:${y}`;
  if (nodeIndex.has(key)) {
    const n = nodeIndex.get(key);
    if (type !== 'JUNCTION' && n.type === 'JUNCTION') Object.assign(n, { type, ...extra });
    return n;
  }
  const lv = levelById[level];
  const n = { id: nodes.length + 1, code: extra.code ?? `${level}-N${nodes.length + 1}`, level, x, y, z: r2(lv.elevation), type, spaceId: null, label: null, ...extra };
  nodes.push(n);
  nodeIndex.set(key, n);
  return n;
}

const edgeKeys = new Set();
function edge(a, b, type, modes) {
  if (a.id === b.id) return;
  const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
  if (edgeKeys.has(key)) return;
  edgeKeys.add(key);
  edges.push({ id: edges.length + 1, from: a.id, to: b.id, type, modes, length: r2(dist3(a, b)), dz: r2(b.z - a.z) });
}

/** Nối các node nằm trên cùng một trục thành chuỗi cạnh liên tiếp */
function chain(list, axis, type, modes) {
  const sorted = [...new Map(list.map((n) => [n.id, n])).values()].sort((p, q) => (axis === 'x' ? p.x - q.x : p.y - q.y));
  for (let i = 0; i < sorted.length - 1; i += 1) edge(sorted[i], sorted[i + 1], type, modes);
}

const ALL = ['DRIVING', 'WALKING', 'ACCESSIBLE'];
const PED = ['WALKING', 'ACCESSIBLE'];

/* ------------------------------------------------------------------ */
/* 1. Tầng hầm: ô đỗ + làn xe                                           */
/* ------------------------------------------------------------------ */
function buildBasement(level) {
  const lv = levelById[level];
  addSpace({ id: `${level}-FLOOR`, level, cls: 'PARKING_FLOOR', name: lv.name, polyPx: BASEMENT.outline, height: lv.height });

  // Lõi thang
  for (const core of BASEMENT.cores) {
    addSpace({ id: `${level}-CORE-${core.id}`, level, cls: 'CORE', name: `Lõi thang ${core.id}`, polyPx: rectPx(core.rect) });
  }

  // Làn xe (aisle) — không gian di chuyển
  BASEMENT.aisles.forEach((ay, i) => {
    const h = BASEMENT.aisleHalfWidthPx;
    addSpace({ id: `${level}-AISLE-${i + 1}`, level, cls: 'DRIVE_AISLE', name: `Làn xe ${i + 1}`, polyPx: rectPx([BASEMENT.lanes.left, ay - h, BASEMENT.lanes.right, ay + h]), height: 0.05 });
  });
  for (const side of ['left', 'right']) {
    const x = BASEMENT.lanes[side];
    const h = BASEMENT.lanes.halfWidthPx;
    addSpace({ id: `${level}-LANE-${side === 'left' ? 'W' : 'E'}`, level, cls: 'DRIVE_AISLE', name: side === 'left' ? 'Đường vòng Tây' : 'Đường vòng Đông', polyPx: rectPx([x - h, BASEMENT.lanes.y0, x + h, BASEMENT.lanes.y1]), height: 0.05 });
  }

  const aisleNodes = Object.fromEntries(BASEMENT.aisles.map((y) => [y, []]));
  const laneNodes = { left: [], right: [] };

  for (const y of BASEMENT.aisles) {
    const l = node(level, [BASEMENT.lanes.left, y]);
    const r = node(level, [BASEMENT.lanes.right, y]);
    aisleNodes[y].push(l, r);
    laneNodes.left.push(l);
    laneNodes.right.push(r);
  }
  laneNodes.left.push(node(level, [BASEMENT.lanes.left, BASEMENT.lanes.y0]), node(level, [BASEMENT.lanes.left, BASEMENT.lanes.y1]));
  laneNodes.right.push(node(level, [BASEMENT.lanes.right, BASEMENT.lanes.y0]), node(level, [BASEMENT.lanes.right, BASEMENT.lanes.y1]));

  // Ô đỗ
  const cols = BASEMENT.bayColumns;
  for (const row of BASEMENT.rows) {
    let seq = 0;
    for (let b = 0; b < cols.length - 1; b += 1) {
      const w = (cols[b + 1] - cols[b]) / 3;
      for (let k = 0; k < 3; k += 1) {
        const x0 = cols[b] + k * w;
        const x1 = x0 + w;
        const c = [(x0 + x1) / 2, (row.y0 + row.y1) / 2];
        if (BASEMENT.cores.some((core) => inRect(c, core.rect, 4))) continue;
        seq += 1;
        const code = `${level}-${row.zone}-${String(seq).padStart(3, '0')}`;
        const nearCore = BASEMENT.cores.some((core) => inRect(c, core.rect, w * 1.1));
        let slotType = 'STANDARD';
        if (BASEMENT.specialSlots.EV[row.zone]?.includes(seq)) slotType = 'EV';
        else if (BASEMENT.specialSlots.WIDE[row.zone]?.includes(seq)) slotType = 'WIDE';
        else if (nearCore) slotType = 'ACCESSIBLE';

        const space = addSpace({ id: code, level, cls: 'PARKING_SLOT', name: `Ô đỗ ${code}`, polyPx: rectPx([x0 + 3, row.y0 + 3, x1 - 3, row.y1 - 3]), height: 0.02 });
        const slotNode = node(level, c, 'SLOT', { code: `${code}`, label: code });
        slotNode.spaceId = space.id;
        const access = node(level, [c[0], row.aisleY]);
        aisleNodes[row.aisleY].push(access);
        edge(access, slotNode, 'SLOT_ACCESS', ALL);

        const occupancy = level === 'B1' ? 0.72 : 0.58;
        const roll = rand();
        let status = roll < occupancy ? 'OCCUPIED' : roll < occupancy + 0.04 ? 'RESERVED' : 'FREE';
        if (code === 'B2-C-014') status = 'FREE'; // dành cho kịch bản demo CAR_001 (20_seed_demo_ops.sql)
        const [cx, cy] = toM(c);
        const sensorId = `SENS-${code}`;
        slots.push({
          id: code, code, level, zone: row.zone, number: seq, type: slotType, status,
          center: [cx, cy], polygon: space.polygon, width: r2(w / SCALE_PX_PER_M), depth: r2((row.y1 - row.y0) / SCALE_PX_PER_M),
          heading: row.aisleY < row.y0 ? 90 : 270, nodeId: slotNode.id, sensorId,
        });
        devices.push({ id: sensorId, type: 'ULTRASONIC_SENSOR', level, position: [cx, cy, r2(levelById[level].elevation + 2.9)], slotId: code, status: rand() < 0.01 ? 'OFFLINE' : 'ONLINE' });
      }
    }
  }

  // Lõi thang ↔ lối đi bộ (vạch sang đường)
  for (const core of BASEMENT.cores) {
    const lobby = node(level, core.lobby, 'LOBBY', { code: `${level}-LOBBY-${core.id}`, label: `Sảnh thang ${core.id}` });
    lobby.spaceId = `${level}-CORE-${core.id}`;
    const aisleY = BASEMENT.aisles.reduce((best, y) => (Math.abs(y - core.lobby[1]) < Math.abs(best - core.lobby[1]) ? y : best));
    const cross = node(level, [core.crosswalkX, aisleY]);
    aisleNodes[aisleY].push(cross);
    edge(lobby, cross, 'CROSSWALK', PED);
  }

  // Ramp (đầu ramp nối vào đường vòng)
  const rampEnds = [
    ...GATES.filter((g) => g.rampTo.level === level).map((g) => g.rampTo),
    ...INTER_LEVEL_RAMPS.flatMap((r) => [r.upper, r.lower]).filter((e) => e.level === level),
  ];
  for (const end of rampEnds) {
    const side = end.laneAt[0] === BASEMENT.lanes.left ? 'left' : 'right';
    const ln = node(level, end.laneAt);
    laneNodes[side].push(ln);
    const rn = node(level, end.at, 'RAMP_END');
    edge(rn, ln, 'LANE', ['DRIVING']);
  }

  for (const y of BASEMENT.aisles) chain(aisleNodes[y], 'x', 'AISLE', ALL);
  chain(laneNodes.left, 'y', 'LANE', ALL);
  chain(laneNodes.right, 'y', 'LANE', ALL);
}

/* ------------------------------------------------------------------ */
/* 2. Tầng tháp: căn hộ, hành lang, lõi                                 */
/* ------------------------------------------------------------------ */
function buildTowerFloor(level) {
  const lv = levelById[level];
  const floorNo = lv.ordinal;
  addSpace({ id: `${level}-FLOOR`, level, cls: 'FLOOR', name: lv.name, polyPx: TOWER.footprint, height: lv.height });

  const corridorNodes = Object.fromEntries(TOWER.corridors.map((c) => [c.id, []]));
  const onCorridor = (cid, at) => {
    const c = TOWER.corridors.find((k) => k.id === cid);
    const n = node(level, c.axis === 'v' ? [c.x, at] : [at, c.y]);
    corridorNodes[cid].push(n);
    return n;
  };

  for (const c of TOWER.corridors) {
    const r = c.rect;
    addSpace({ id: `${level}-COR-${c.id}`, level, cls: 'CORRIDOR', name: `Hành lang ${c.id}`, polyPx: rectPx(r), height: 0.05 });
    onCorridor(c.id, c.from);
    onCorridor(c.id, c.to);
  }
  // Giao giữa các hành lang
  onCorridor('W', 254); onCorridor('N', 398);
  onCorridor('E', 254); onCorridor('N', 1603);

  const lobbies = {};
  for (const core of TOWER.cores) {
    const r = core.rect;
    addSpace({ id: `${level}-CORE-${core.id}`, level, cls: 'CORE', name: `Lõi thang ${core.id}`, polyPx: rectPx(r) });
    const lobby = node(level, core.lobby, 'LOBBY', { code: `${level}-LOBBY-${core.id}`, label: `Sảnh thang ${core.id}` });
    lobby.spaceId = `${level}-CORE-${core.id}`;
    lobbies[core.id] = lobby;
    for (const [cid, at] of core.links) edge(lobby, onCorridor(cid, at), 'CORRIDOR', PED);
  }

  TOWER.units.forEach((u, i) => {
    if (u.fromFloor && floorNo < u.fromFloor) return;
    const idx = i + 1;
    const unitNo = `${floorNo}${String(idx).padStart(2, '0')}`;
    const isGround = floorNo === 1;
    const name = isGround ? (GROUND_UNIT_NAMES[idx] ?? `Mặt bằng TM ${idx}`) : `Phòng ${unitNo}`;
    const id = `${level}-U${String(idx).padStart(2, '0')}`;
    const r = u.rect;
    const space = addSpace({ id, level, cls: isGround ? 'COMMERCIAL' : 'UNIT', name, polyPx: rectPx(r), props: { unitNo: isGround ? null : unitNo } });
    // Node đại diện căn (dual graph — IndoorGML State)
    const center = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
    const roomNode = node(level, center, 'ROOM', { code: `${level}-ROOM-${idx}`, label: name });
    roomNode.spaceId = space.id;
    if (u.door.corridor) {
      const c = TOWER.corridors.find((k) => k.id === u.door.corridor);
      const doorPt = c.axis === 'v'
        ? [u.rect[0] > c.x ? u.rect[0] : u.rect[2], u.door.at]
        : [u.door.at, u.rect[1] > c.y ? u.rect[1] : u.rect[3]];
      const door = node(level, doorPt, 'DOOR', { code: `${level}-DOOR-${idx}` });
      edge(roomNode, door, 'ROOM_LINK', PED);
      edge(door, onCorridor(c.id, u.door.at), 'DOOR', PED);
    } else {
      edge(roomNode, lobbies[u.door.core], 'ROOM_LINK', PED);
    }
  });

  for (const c of TOWER.corridors) chain(corridorNodes[c.id], c.axis === 'v' ? 'y' : 'x', 'CORRIDOR', PED);
}

/* ------------------------------------------------------------------ */
/* 3. Kết nối đứng: thang máy, thang bộ, ramp                           */
/* ------------------------------------------------------------------ */
function buildVertical() {
  const served = LEVELS.filter((l) => l.kind !== 'ROOF');
  for (const shaft of SHAFTS) {
    let prevE = null;
    let prevS = null;
    for (const lv of served) {
      const e = node(lv.id, shaft.elevator, 'ELEVATOR', { code: `${lv.id}-E${shaft.id}`, label: `Thang máy ${shaft.id}` });
      const s = node(lv.id, shaft.stair, 'STAIR', { code: `${lv.id}-S${shaft.id}`, label: `Thang bộ ${shaft.id}` });
      const lobby = nodes.find((n) => n.code === `${lv.id}-LOBBY-${shaft.id}`);
      edge(lobby, e, 'ELEVATOR_LINK', PED);
      edge(lobby, s, 'STAIR_LINK', ['WALKING']);
      if (prevE) edge(prevE, e, 'ELEVATOR', PED);
      if (prevS) edge(prevS, s, 'STAIR', ['WALKING']);
      prevE = e; prevS = s;
      // Không gian thang (LOD2)
      const [ex, ey] = shaft.elevator;
      const [sx, sy] = shaft.stair;
      addSpace({ id: `${lv.id}-ELEV-${shaft.id}`, level: lv.id, cls: 'ELEVATOR', name: `Thang máy ${shaft.id}`, polyPx: rectPx([ex - 20, ey - 20, ex + 20, ey + 20]) });
      addSpace({ id: `${lv.id}-STAIR-${shaft.id}`, level: lv.id, cls: 'STAIR', name: `Thang bộ ${shaft.id}`, polyPx: rectPx([sx - 25, sy - 40, sx + 25, sy + 40]) });
    }
  }

  // Cổng + ramp vào hầm
  for (const g of GATES) {
    const gate = node(g.level, g.at, 'GATE', { code: g.id, label: g.name });
    const rampTop = node(g.level, [g.rampTo.at[0], g.at[1] + (g.at[1] > 600 ? -60 : 60)], 'RAMP_END', { code: `${g.id}-RAMP` });
    edge(gate, rampTop, 'GATE_LINK', ['DRIVING']);
    const rampBottom = nodes.find((n) => n.level === g.rampTo.level && n.x === toM(g.rampTo.at)[0] && n.y === toM(g.rampTo.at)[1]);
    edge(rampTop, rampBottom, 'RAMP', ['DRIVING']);
    addSpace({ id: `RAMP-${g.id}`, level: g.rampTo.level, cls: 'RAMP', name: `Ramp ${g.name}`, polyPx: rectPx(g.rampRect), height: 0.05 });
    devices.push({ id: `RFID-${g.id}`, type: 'RFID_READER', level: g.level, position: [...toM(g.at), 1.2], status: 'ONLINE' });
    devices.push({ id: `CAM-${g.id}`, type: 'ANPR_CAMERA', level: g.level, position: [...toM(g.at), 3.0], status: 'ONLINE' });
    devices.push({ id: `BARRIER-${g.id}`, type: 'BARRIER', level: g.level, position: [...toM(g.at), 0.5], status: 'ONLINE' });
  }
  for (const r of INTER_LEVEL_RAMPS) {
    const up = node(r.upper.level, r.upper.at, 'RAMP_END');
    const lo = node(r.lower.level, r.lower.at, 'RAMP_END');
    edge(up, lo, 'RAMP', ['DRIVING']);
    addSpace({ id: `RAMP-${r.id}`, level: r.lower.level, cls: 'RAMP', name: r.name, polyPx: rectPx(r.rect), height: 0.05 });
  }

  // Lối thoát hiểm tầng 1
  for (const ex of TOWER.exits) {
    const stair = nodes.find((n) => n.code === `L01-S${ex.shaft}`);
    const exit = node('L01', ex.at, 'EXIT', { code: ex.id, label: ex.name });
    edge(stair, exit, 'EXIT_LINK', ['WALKING', 'ACCESSIBLE']);
  }
}

/* ------------------------------------------------------------------ */
/* Chạy                                                                 */
/* ------------------------------------------------------------------ */
for (const lv of LEVELS) {
  if (lv.kind === 'PARKING') buildBasement(lv.id);
  else if (lv.kind !== 'ROOF') buildTowerFloor(lv.id);
  else addSpace({ id: `${lv.id}-FLOOR`, level: lv.id, cls: 'ROOF', name: lv.name, polyPx: TOWER.footprint, height: lv.height });
}
buildVertical();

// Kiểm tra liên thông đồ thị (topology check)
function components() {
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) { adj.get(e.from).push(e.to); adj.get(e.to).push(e.from); }
  const seen = new Set();
  let count = 0;
  for (const n of nodes) {
    if (seen.has(n.id)) continue;
    count += 1;
    const stack = [n.id];
    while (stack.length) {
      const v = stack.pop();
      if (seen.has(v)) continue;
      seen.add(v);
      stack.push(...adj.get(v));
    }
  }
  return count;
}
const comp = components();

const levelsOut = LEVELS.map(({ plan, ...l }) => ({ ...l, elevation: r2(l.elevation), floorplan: `/floorplans/${plan}.jpg` }));
const building = {
  ...BUILDING,
  footprint: polyToM(TOWER.footprint),
  podium: polyToM(BASEMENT.outline),
  height: r2(LEVELS.at(-1).elevation + LEVELS.at(-1).height),
  srid: 0,
};

/* ---------------------------- JSON ---------------------------------- */
const json = {
  generatedAt: new Date().toISOString(),
  building, levels: levelsOut, spaces, slots, nodes, edges, devices,
  lod: [
    { level: 0, uri: '/models/building_lod0.glb', minDistance: 260, maxDistance: null, description: 'Khối tòa nhà (footprint + chiều cao)' },
    { level: 1, uri: '/models/building_lod1.glb', minDistance: 140, maxDistance: 260, description: 'Khối tầng' },
    { level: 2, uri: '/models/building_lod2.glb', minDistance: 0, maxDistance: 140, description: 'Chi tiết trong nhà từ Blender' },
    { level: 3, uri: null, minDistance: 0, maxDistance: 60, description: 'Lớp IoT dựng động từ iot.device' },
  ],
};
const jsonPath = resolve(ROOT, 'frontend/src/data/building.json');
mkdirSync(dirname(jsonPath), { recursive: true });
writeFileSync(jsonPath, JSON.stringify(json));

/* ---------------------------- SQL ----------------------------------- */
const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const ring = (poly, z) => [...poly, poly[0]].map(([x, y]) => `${x} ${y} ${z}`).join(', ');
const polyZ = (poly, z) => `ST_GeomFromText('POLYGON Z ((${ring(poly, z)}))', 0)`;
const ptZ = (x, y, z) => `ST_SetSRID(ST_MakePoint(${x}, ${y}, ${z}), 0)`;

function batchInsert(table, cols, rows, size = 200) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) {
    out.push(`INSERT INTO ${table} (${cols.join(', ')}) VALUES\n  ${rows.slice(i, i + size).join(',\n  ')};`);
  }
  return out.join('\n');
}

const nodeById = new Map(nodes.map((n) => [n.id, n]));
const sql = [];
sql.push(`-- =====================================================================
-- SINH TỰ ĐỘNG bởi tools/generate-seed.mjs — KHÔNG sửa tay.
-- Tòa nhà: ${BUILDING.name}
-- ${levelsOut.length} tầng, ${spaces.length} không gian, ${slots.length} ô đỗ,
-- ${nodes.length} node, ${edges.length} cạnh, ${devices.length} thiết bị IoT.
-- Thành phần liên thông của mạng: ${comp}
-- =====================================================================
BEGIN;
SET LOCAL search_path = indoor, net, iot, ops, public;

TRUNCATE ops.slot_status_log, ops.parking_session, ops.vehicle, ops.zone_lock,
         iot.sensor_event, iot.device, net.slot_travel_cost, net.edge, net.node,
         indoor.parking_slot, indoor.space, indoor.level, indoor.model_asset, indoor.building
RESTART IDENTITY CASCADE;
`);

sql.push(`INSERT INTO indoor.building (building_id, code, name, address, anchor_wgs84, anchor_rotation_deg, footprint, podium_footprint, height_m)
VALUES (${q(building.id)}, ${q(building.code)}, ${q(building.name)}, ${q(building.address)},
  ST_SetSRID(ST_MakePoint(${BUILDING.anchor.lon}, ${BUILDING.anchor.lat}), 4326), ${BUILDING.anchor.rotationDeg},
  ${polyZ(building.footprint, 0)}, ${polyZ(building.podium, -6.5)}, ${building.height});
`);

sql.push(batchInsert('indoor.level', ['level_id', 'building_id', 'name', 'short_name', 'ordinal', 'elevation_m', 'height_m', 'kind', 'floorplan_uri', 'footprint'],
  levelsOut.map((l) => `(${q(l.id)}, ${q(building.id)}, ${q(l.name)}, ${q(l.shortName)}, ${l.ordinal}, ${l.elevation}, ${l.height}, ${q(l.kind)}, ${q(l.floorplan)}, ${polyZ(l.kind === 'PARKING' ? building.podium : building.footprint, l.elevation)})`)));

sql.push(batchInsert('indoor.space', ['space_id', 'level_id', 'space_class', 'name', 'height_m', 'properties', 'geom'],
  spaces.map((s) => `(${q(s.id)}, ${q(s.level)}, ${q(s.class)}, ${q(s.name)}, ${s.height}, ${q(JSON.stringify(s.props))}::jsonb, ${polyZ(s.polygon, levelById[s.level].elevation)})`)));

sql.push(batchInsert('indoor.parking_slot', ['slot_id', 'space_id', 'level_id', 'zone', 'slot_number', 'slot_type', 'status', 'width_m', 'depth_m', 'heading_deg', 'center'],
  slots.map((s) => `(${q(s.id)}, ${q(s.id)}, ${q(s.level)}, ${q(s.zone)}, ${s.number}, ${q(s.type)}, ${q(s.status)}, ${s.width}, ${s.depth}, ${s.heading}, ${ptZ(s.center[0], s.center[1], levelById[s.level].elevation)})`)));

sql.push(batchInsert('net.node', ['node_id', 'code', 'level_id', 'node_type', 'space_id', 'label', 'geom'],
  nodes.map((n) => `(${n.id}, ${q(n.code)}, ${q(n.level)}, ${q(n.type)}, ${q(n.spaceId)}, ${q(n.label)}, ${ptZ(n.x, n.y, n.z)})`)));

sql.push(batchInsert('net.edge', ['edge_id', 'source', 'target', 'edge_type', 'allowed_modes', 'geom'],
  edges.map((e) => {
    const a = nodeById.get(e.from);
    const b = nodeById.get(e.to);
    return `(${e.id}, ${e.from}, ${e.to}, ${q(e.type)}, ARRAY[${e.modes.map(q).join(',')}]::net.travel_mode[], ST_GeomFromText('LINESTRING Z (${a.x} ${a.y} ${a.z}, ${b.x} ${b.y} ${b.z})', 0))`;
  })));

sql.push(`UPDATE indoor.parking_slot ps SET node_id = n.node_id FROM net.node n WHERE n.node_type = 'SLOT' AND n.space_id = ps.slot_id;`);

sql.push(batchInsert('iot.device', ['device_id', 'device_type', 'level_id', 'slot_id', 'status', 'geom'],
  devices.map((d) => `(${q(d.id)}, ${q(d.type)}, ${q(d.level)}, ${q(d.slotId)}, ${q(d.status)}, ${ptZ(d.position[0], d.position[1], d.position[2])})`)));

sql.push(`INSERT INTO indoor.model_asset (building_id, lod, uri, format, min_distance_m, max_distance_m, description) VALUES
  (${q(building.id)}, 0, '/models/building_lod0.glb', 'GLB', 260, NULL, 'Khối tòa nhà (footprint + chiều cao)'),
  (${q(building.id)}, 1, '/models/building_lod1.glb', 'GLB', 140, 260, 'Khối tầng'),
  (${q(building.id)}, 2, '/models/building_lod2.glb', 'GLB', 0, 140, 'Chi tiết trong nhà từ Blender'),
  (${q(building.id)}, 3, NULL, 'LAYER', 0, 60, 'Lớp IoT dựng động từ iot.device');

SELECT setval(pg_get_serial_sequence('net.node', 'node_id'), (SELECT max(node_id) FROM net.node));
SELECT setval(pg_get_serial_sequence('net.edge', 'edge_id'), (SELECT max(edge_id) FROM net.edge));

-- Tiền tính chi phí lái xe từ mỗi cổng tới mọi ô đỗ (dùng cho cấp chỗ nhanh)
SELECT net.refresh_slot_travel_cost();
COMMIT;
`);

const sqlPath = resolve(ROOT, 'db/seed/10_seed_building.sql');
mkdirSync(dirname(sqlPath), { recursive: true });
writeFileSync(sqlPath, sql.join('\n\n'));

console.log(`✔ ${levelsOut.length} tầng | ${spaces.length} không gian | ${slots.length} ô đỗ | ${nodes.length} node | ${edges.length} cạnh | ${devices.length} thiết bị`);
console.log(`✔ Thành phần liên thông: ${comp}${comp === 1 ? ' (OK)' : ' (CẢNH BÁO: đồ thị bị tách rời)'}`);
console.log(`→ ${sqlPath}\n→ ${jsonPath}`);
