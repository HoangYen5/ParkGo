/**
 * BuildingModel — lớp chỉ mục cho mô hình Indoor GIS tĩnh
 * (building → level → space/slot, cùng mạng node/edge).
 * Dữ liệu đầu vào có cùng hình dạng với api.building_model() / building.json.
 */
export class BuildingModel {
  constructor(raw) {
    this.building = raw.building;
    this.levels = [...raw.levels].sort((a, b) => a.ordinal - b.ordinal);
    this.spaces = raw.spaces;
    this.slots = raw.slots;
    this.nodes = raw.nodes;
    this.edges = raw.edges;
    this.devices = raw.devices ?? [];
    this.lod = raw.lod ?? [];

    this.levelById = new Map(this.levels.map((l) => [l.id, l]));
    this.spaceById = new Map(this.spaces.map((s) => [s.id, s]));
    this.slotById = new Map(this.slots.map((s) => [s.id, s]));
    this.nodeById = new Map(this.nodes.map((n) => [n.id, n]));
    this.nodeByCode = new Map(this.nodes.map((n) => [n.code, n]));
    this.edgeById = new Map(this.edges.map((e) => [e.id, e]));
    this.deviceById = new Map(this.devices.map((d) => [d.id, d]));

    this.spacesByLevel = groupBy(this.spaces, (s) => s.level);
    this.slotsByLevel = groupBy(this.slots, (s) => s.level);
    this.nodesByLevel = groupBy(this.nodes, (n) => n.level);
    this.devicesByLevel = groupBy(this.devices, (d) => d.level);

    /** Danh sách kề vô hướng: nodeId → [{ edge, other }] */
    this.adjacency = new Map(this.nodes.map((n) => [n.id, []]));
    for (const e of this.edges) {
      this.adjacency.get(e.from)?.push({ edge: e, other: e.to });
      this.adjacency.get(e.to)?.push({ edge: e, other: e.from });
    }

    const [cx, cy] = centroid(this.building.podium ?? this.building.footprint);
    this.center = { x: cx, y: cy };
  }

  get parkingLevels() { return this.levels.filter((l) => l.kind === 'PARKING'); }
  get towerLevels() { return this.levels.filter((l) => l.kind !== 'PARKING'); }

  gates() { return this.nodes.filter((n) => n.type === 'GATE'); }
  exits() { return this.nodes.filter((n) => n.type === 'EXIT'); }
  gate(code) { return this.nodeByCode.get(code); }

  /** Node đại diện của một không gian (phòng → ROOM, ô → SLOT, lõi → LOBBY) */
  nodeOfSpace(spaceId) {
    const rank = { ROOM: 0, SLOT: 0, LOBBY: 1 };
    return this.nodes
      .filter((n) => n.spaceId === spaceId)
      .sort((a, b) => (rank[a.type] ?? 2) - (rank[b.type] ?? 2))[0] ?? null;
  }

  /** Các điểm đến có thể chọn (căn hộ, mặt bằng TM) */
  destinations() {
    return this.spaces
      .filter((s) => s.class === 'UNIT' || s.class === 'COMMERCIAL')
      .sort((a, b) => this.levelById.get(a.level).ordinal - this.levelById.get(b.level).ordinal || a.name.localeCompare(b.name, 'vi', { numeric: true }));
  }

  levelName(id) { return this.levelById.get(id)?.name ?? id; }

  /** Node mạng gần một điểm nhất trên một tầng (dùng khi tìm lại đường) — bỏ node ô đỗ / phòng */
  nearestNode(levelId, x, y, exclude = ['SLOT', 'ROOM']) {
    let best = null;
    let bestD = Infinity;
    for (const n of this.nodesByLevel.get(levelId) ?? []) {
      if (exclude.includes(n.type)) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  /** Tìm kiếm nhanh theo tên/mã (thanh tìm kiếm bản đồ) */
  search(query, limit = 8) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits = [];
    for (const s of this.slots) if (s.code.toLowerCase().includes(q)) hits.push({ kind: 'slot', id: s.id, label: s.code, level: s.level });
    for (const s of this.spaces) {
      if (s.class === 'PARKING_SLOT') continue;
      if (s.name.toLowerCase().includes(q)) hits.push({ kind: 'space', id: s.id, label: s.name, level: s.level });
    }
    return hits.slice(0, limit);
  }
}

export function groupBy(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const k = keyFn(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

export function centroid(poly) {
  const n = poly.length;
  return poly.reduce(([sx, sy], [x, y]) => [sx + x / n, sy + y / n], [0, 0]);
}
