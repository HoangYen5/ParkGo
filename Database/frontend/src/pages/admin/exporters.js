/** Xuất dữ liệu biên tập: GeoJSON theo LOD và bản vá SQL cho PostGIS */

const ring3 = (poly, z) => [[...poly, poly[0]].map(([x, y]) => [x, y, z])];

export function buildFeatureCollection(model, levelId, lod, slotStates) {
  const level = model.levelById.get(levelId);
  const z = level.elevation;
  const features = [];

  if (lod === 0) {
    features.push({ type: 'Feature', properties: { lod: 0, class: 'BUILDING', id: model.building.id, name: model.building.name, height_m: model.building.height }, geometry: { type: 'Polygon', coordinates: ring3(model.building.footprint, 0) } });
  } else {
    const fp = level.kind === 'PARKING' ? model.building.podium : model.building.footprint;
    features.push({ type: 'Feature', properties: { lod: 1, class: 'LEVEL', id: level.id, name: level.name, elevation_m: z, height_m: level.height }, geometry: { type: 'Polygon', coordinates: ring3(fp, z) } });
  }
  if (lod >= 2) {
    for (const s of model.spacesByLevel.get(levelId) ?? []) {
      const slot = model.slotById.get(s.id);
      features.push({
        type: 'Feature',
        properties: { lod: 2, class: s.class, id: s.id, name: s.name, height_m: s.height, area_m2: s.area, ...(slot ? { slot_type: slot.type, status: slotStates.get(s.id)?.status ?? slot.status } : {}) },
        geometry: { type: 'Polygon', coordinates: ring3(s.polygon, z) },
      });
    }
    for (const n of model.nodesByLevel.get(levelId) ?? []) {
      features.push({ type: 'Feature', properties: { layer: 'net.node', id: n.id, code: n.code, node_type: n.type }, geometry: { type: 'Point', coordinates: [n.x, n.y, n.z] } });
    }
    for (const e of model.edges) {
      const a = model.nodeById.get(e.from);
      const b = model.nodeById.get(e.to);
      if (a.level !== levelId && b.level !== levelId) continue;
      features.push({ type: 'Feature', properties: { layer: 'net.edge', id: e.id, edge_type: e.type, modes: e.modes, length_m: e.length }, geometry: { type: 'LineString', coordinates: [[a.x, a.y, a.z], [b.x, b.y, b.z]] } });
    }
  }
  if (lod >= 3) {
    for (const d of model.devicesByLevel.get(levelId) ?? []) {
      features.push({ type: 'Feature', properties: { lod: 3, class: d.type, id: d.id, slot_id: d.slotId, status: d.status }, geometry: { type: 'Point', coordinates: d.position } });
    }
  }
  return { type: 'FeatureCollection', name: `${model.building.code}_${levelId}_LOD${lod}`, crs: { type: 'name', properties: { name: 'LOCAL:0 (metre)' } }, features };
}

export function buildSqlPatch(edits, hidden, model) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const lines = ['-- Bản vá sinh từ màn hình "Quản lý dữ liệu tòa nhà"', `-- ${new Date().toISOString()}`, 'BEGIN;'];
  for (const [id, { name }] of edits) lines.push(`UPDATE indoor.space SET name = ${q(name)} WHERE space_id = ${q(id)};`);
  for (const id of hidden) {
    if (model.slotById.has(id)) lines.push(`DELETE FROM indoor.parking_slot WHERE slot_id = ${q(id)};`);
    lines.push(`DELETE FROM indoor.space WHERE space_id = ${q(id)};`);
  }
  lines.push('SELECT net.refresh_slot_travel_cost();', 'COMMIT;');
  return lines.join('\n');
}

export function downloadText(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
