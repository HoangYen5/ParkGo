import './admin.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { PlanView2D } from '../../gis/PlanView2D.js';
import { EDGE_TYPE_COLOR } from '../../gis/layers/NetworkLayer.js';
import { segmented, selectField, statusBadge } from '../../ui/components/controls.js';
import { toast, withToast, openModal } from '../../ui/components/feedback.js';
import { STATUS_META, SLOT_TYPE_META } from '../../domain/parking/slotStatus.js';
import { formatDistance, formatDuration } from '../../core/format.js';
import { buildFeatureCollection, buildSqlPatch, downloadText } from './exporters.js';
import { ROLE_META } from '../../domain/auth/roles.js';

const TABS = [
  { id: 'spatial', label: 'Dữ liệu không gian', icon: 'push_pin' },
  { id: 'network', label: 'Mạng chỉ đường (LOD0–LOD3)', icon: 'hub' },
  { id: 'users', label: 'Người dùng & phân quyền', icon: 'group' },
];
const LODS = [
  { id: 0, label: 'LOD0: Tòa' }, { id: 1, label: 'LOD1: Tầng' }, { id: 2, label: 'LOD2: Ô đỗ/Phòng' }, { id: 3, label: 'LOD3: IoT' },
];

/**
 * Màn hình "Quản lý dữ liệu tòa nhà" — biên tập CSDL không gian Indoor GIS:
 * cây phân cấp không gian · mặt bằng 2D theo LOD · bảng thuộc tính GIS
 * · kiểm tra topo mạng · thử tìm đường · xuất GeoJSON / bản vá SQL.
 */
export default function AdminPage() {
  const model = appStore.get().model;
  const state = {
    tab: 'spatial',
    level: appStore.get().activeLevel,
    lod: 2,
    selection: null,
    hidden: new Set(),  // đang ẩn trên giao diện (kể cả đã xóa trong CSDL)
    deleted: new Set(), // xóa chờ lưu
    edits: new Map(), // spaceId → { name }
    route: null,
    filter: '',
    expanded: new Set([appStore.get().activeLevel]),
  };

  const plan = new PlanView2D({
    onSelect: (sel) => { state.selection = sel?.kind === 'level' ? null : sel; plan.select(state.selection, model); drawInspector(); drawTree(); },
    onPointer: (p) => { coords.textContent = `X: ${p.x.toFixed(2)} m / Y: ${p.y.toFixed(2)} m`; },
  });
  const coords = h('span.mono', 'X: – / Y: –');
  const scaleEl = h('span.mono');
  const topoChip = h('span.chip.topo-chip', icon('progress_activity'), 'Topology…');
  const tree = h('nav.tree');
  const inspector = h('aside.inspector');
  const tabsCtl = segmented(TABS, state.tab, (v) => { state.tab = v; state.route = null; state.selection = null; layout(); });
  const lodCtl = segmented(LODS, state.lod, (v) => { state.lod = v; drawPlan(); }, { ariaLabel: 'Mức chi tiết' });
  const levelSelect = selectField('Tầng', model.levels.map((l) => ({ value: l.id, label: l.name })), state.level, (v) => setLevel(v));
  const fileInput = h('input', { type: 'file', accept: '.geojson,.json', hidden: true, onchange: importGeoJson });
  const center = h('section.editor', h('div.editor__canvas', plan.svg), h('footer.editor__status', coords, scaleEl, h('span', 'Bắt dính 5 cm'), h('span', 'SRID 0 · hệ cục bộ (m)')));
  const main = h('div.admin-main');

  const el = h('div.page.page--admin',
    h('header.admin-top',
      h('div.admin-title', h('h1', 'Quản lý dữ liệu tòa nhà'), h('p.muted', `${model.building.name} · CSDL không gian Indoor GIS`)),
      tabsCtl.el),
    h('div.admin-toolbar',
      h('div.toolbar-group', h('span.toolbar-label', icon('layers'), 'Mức chi tiết'), lodCtl.el),
      h('div.toolbar-group',
        h('button.btn.btn--sm.btn--outline', { onclick: () => fileInput.click() }, icon('upload_file'), 'Import CAD / GeoJSON / IFC'),
        h('button.btn.btn--sm.btn--outline', { onclick: exportGeoJson }, icon('download'), 'Xuất GeoJSON'),
        h('button.btn.btn--sm.btn--primary', { onclick: saveChanges }, icon('save', 'fill'), 'Lưu thay đổi'),
        topoChip, fileInput)),
    main);

  /* ------------------------------ bố cục ------------------------------ */
  function layout() {
    if (state.tab === 'users') return render(main, UsersView());
    render(main, h('div.admin-grid', h('div.admin-left', levelSelect, h('input.input.tree-search', { placeholder: 'Tìm đối tượng…', value: state.filter, oninput: (e) => { state.filter = e.target.value; drawTree(); } }), tree), center, inspector));
    requestAnimationFrame(() => {
      const lvl = model.levelById.get(state.level);
      plan.fit(lvl.kind === 'PARKING' ? model.building.podium : model.building.footprint);
      drawPlan();
    });
    drawTree();
    drawInspector();
  }

  function setLevel(id) {
    state.level = id;
    state.selection = null;
    state.expanded.add(id);
    appStore.set({ activeLevel: id });
    const lvl = model.levelById.get(id);
    plan.fit(lvl.kind === 'PARKING' ? model.building.podium : model.building.footprint);
    drawPlan();
    drawTree();
    drawInspector();
  }

  function drawPlan() {
    plan.draw({ model, levelId: state.level, lod: state.lod, slotStates: appStore.get().slotStates, showNetwork: state.tab === 'network', hidden: state.hidden });
    plan.select(state.selection, model);
    if (state.route) plan.drawRoute(state.route.points, state.level);
    scaleEl.textContent = `Tỉ lệ 1:${plan.scaleDenominator}`;
  }

  /* ------------------------------ cây ------------------------------ */
  function drawTree() {
    const q = state.filter.trim().toLowerCase();
    const count = model.spaces.length + model.nodes.length + model.edges.length + model.devices.length;
    const levelNodes = [...model.levels].reverse().map((l) => {
      const open = state.expanded.has(l.id) || !!q;
      const spaces = (model.spacesByLevel.get(l.id) ?? []).filter((s) => !state.hidden.has(s.id) && (!q || s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)));
      if (q && !spaces.length) return null;
      const groups = groupByClass(spaces);
      return h('li',
        h(`button.tree__node${l.id === state.level ? '.is-active' : ''}`, { onclick: () => { state.expanded.has(l.id) ? state.expanded.delete(l.id) : state.expanded.add(l.id); setLevel(l.id); } },
          icon(open ? 'expand_more' : 'chevron_right'), icon(l.kind === 'PARKING' ? 'garage' : 'layers'), h('span', l.name), h('small', spaces.length)),
        open && h('ul', [...groups].map(([cls, list]) => h('li',
          h('div.tree__group', icon(classIcon(cls)), `${cls} (${list.length})`),
          h('ul', list.slice(0, 60).map((s) => h('li', h(`button.tree__leaf${state.selection?.id === s.id ? '.is-selected' : ''}`, {
            onclick: () => {
              const kind = s.class === 'PARKING_SLOT' ? 'slot' : 'space';
              state.selection = { kind, id: s.id };
              if (s.level !== state.level) setLevel(s.level);
              plan.select(state.selection, model);
              drawInspector();
              drawTree();
            },
          }, s.class === 'PARKING_SLOT' ? s.id : s.name))))))));
    }).filter(Boolean);

    render(tree,
      h('div.tree__head', h('b', 'Cây phân cấp không gian'), h('small.muted', `${count.toLocaleString('vi-VN')} thực thể`)),
      h('ul.tree__root', h('li',
        h('div.tree__node.is-root', icon('apartment'), h('span', model.building.name)),
        h('ul', levelNodes))));
  }

  /* --------------------------- bảng thuộc tính --------------------------- */
  function drawInspector() {
    if (state.tab === 'network') return render(inspector, NetworkPanel());
    const sel = state.selection;
    if (!sel) return render(inspector, LevelInfo(state.level));
    if (sel.kind === 'slot') return render(inspector, SlotInspector(sel.id));
    if (sel.kind === 'space') return render(inspector, SpaceInspector(sel.id));
    if (sel.kind === 'node') return render(inspector, NodeInspector(Number(sel.id)));
    if (sel.kind === 'edge') return render(inspector, EdgeInspector(Number(sel.id)));
    if (sel.kind === 'device') return render(inspector, DeviceInspector(sel.id));
    return render(inspector, LevelInfo(state.level));
  }

  function LevelInfo(levelId) {
    const l = model.levelById.get(levelId);
    const spaces = model.spacesByLevel.get(levelId) ?? [];
    return h('div.insp',
      h('div.insp__head', h('small', 'Tầng (LOD1)'), h('h2', l.name)),
      h('dl.kv',
        h('dt', 'Mã tầng'), h('dd.mono', l.id),
        h('dt', 'Thứ tự (ordinal)'), h('dd', l.ordinal),
        h('dt', 'Cao độ sàn'), h('dd', `${l.elevation.toFixed(2)} m`),
        h('dt', 'Chiều cao tầng'), h('dd', `${l.height} m`),
        h('dt', 'Loại'), h('dd', l.kind),
        h('dt', 'Không gian (LOD2)'), h('dd', spaces.length),
        h('dt', 'Node mạng'), h('dd', (model.nodesByLevel.get(levelId) ?? []).length),
        h('dt', 'Thiết bị (LOD3)'), h('dd', (model.devicesByLevel.get(levelId) ?? []).length)),
      h('p.hint', icon('touch_app'), 'Chọn một đối tượng trên mặt bằng hoặc trong cây để xem thuộc tính GIS.'));
  }

  function SlotInspector(slotId) {
    const s = model.slotById.get(slotId);
    const st = appStore.get().slotStates.get(slotId) ?? { status: s.status };
    let next = st.status;
    return h('div.insp',
      h('div.insp__head', h('small', 'Ô đỗ xe (Parking Slot) · LOD2'), h('h2', s.code)),
      h('div.chip-row', statusBadge(STATUS_META[st.status]), h('span.badge.badge--info', icon(SLOT_TYPE_META[s.type].icon), SLOT_TYPE_META[s.type].label)),
      group('Định danh & phân loại', [['Mã đối tượng', s.id], ['Mã GIS', `#ENT-${String(s.nodeId).padStart(6, '0')}`], ['Thực thể', 'indoor.parking_slot'], ['Dãy / số', `${s.zone} / ${s.number}`]]),
      group('Hình học & kích thước', [['Kích thước', `${s.width.toFixed(2)} × ${s.depth.toFixed(2)} m`], ['Diện tích', `${(s.width * s.depth).toFixed(2)} m²`], ['Góc đỗ', `${s.heading.toFixed(1)}°`], ['Cao độ sàn', `${model.levelById.get(s.level).elevation.toFixed(2)} m`], ['Tâm (X, Y)', `${s.center[0].toFixed(2)}, ${s.center[1].toFixed(2)}`]]),
      group('Mạng chỉ đường & IoT', [['Node mạng', `#N-${s.nodeId}`], ['Cảm biến', s.sensorId], ['Trạng thái cảm biến', st.sensor_status ?? 'ONLINE']]),
      selectField('Trạng thái vận hành', Object.entries(STATUS_META).map(([k, m]) => ({ value: k, label: m.label })), st.status, (v) => { next = v; }),
      h('div.insp__actions',
        h('button.btn.btn--primary.btn--sm', { onclick: async () => { await withToast(services.parking.setSlotStatus(slotId, next), 'Đã cập nhật thuộc tính'); drawPlan(); drawInspector(); } }, icon('save'), 'Cập nhật thuộc tính'),
        h('button.btn.btn--outline.btn--sm', { onclick: () => toast('Nhân bản ô: dùng công cụ vẽ trong QGIS rồi import lại (giữ toàn vẹn topo).') }, icon('content_copy'), 'Nhân bản'),
        h('button.btn.btn--ghost.btn--sm.danger-text', { onclick: () => removeFeature(slotId) }, icon('delete'), 'Xóa thực thể')));
  }

  function SpaceInspector(spaceId) {
    const s = model.spaceById.get(spaceId);
    const node = model.nodeOfSpace(spaceId);
    const name = h('input.input', { value: state.edits.get(spaceId)?.name ?? s.name });
    return h('div.insp',
      h('div.insp__head', h('small', `Không gian (CellSpace) · LOD2`), h('h2', s.name)),
      group('Định danh & phân loại', [['Mã đối tượng', s.id], ['Lớp không gian', s.class], ['Tầng', model.levelName(s.level)]]),
      group('Hình học', [['Diện tích', `${s.area.toFixed(2)} m²`], ['Chiều cao', `${s.height} m`], ['Số đỉnh', s.polygon.length], ['Cao độ sàn', `${model.levelById.get(s.level).elevation.toFixed(2)} m`]]),
      group('Mạng (đối ngẫu IndoorGML)', [['Node đại diện', node ? `#N-${node.id} (${node.type})` : '—'], ['Bậc node', node ? model.adjacency.get(node.id).length : '—']]),
      h('label.field', h('span.field__label', 'Tên hiển thị'), name),
      h('div.insp__actions',
        h('button.btn.btn--primary.btn--sm', { onclick: () => { state.edits.set(spaceId, { name: name.value }); s.name = name.value; toast(`Đã sửa — ${state.edits.size} thay đổi chờ lưu`, { type: 'success' }); drawTree(); } }, icon('save'), 'Cập nhật thuộc tính'),
        h('button.btn.btn--ghost.btn--sm.danger-text', { onclick: () => removeFeature(spaceId) }, icon('delete'), 'Xóa thực thể')));
  }

  function NodeInspector(nodeId) {
    const n = model.nodeById.get(nodeId);
    const adj = model.adjacency.get(nodeId);
    return h('div.insp',
      h('div.insp__head', h('small', 'Node mạng (State)'), h('h2', n.label ?? n.code)),
      group('Thuộc tính', [['ID', `#N-${n.id}`], ['Mã', n.code], ['Loại', n.type], ['Không gian', n.spaceId ?? '—'], ['Toạ độ', `${n.x}, ${n.y}, ${n.z}`]]),
      h('div.section-title', `Cạnh kề (${adj.length})`),
      h('ul.edge-list', adj.map(({ edge, other }) => h('li', h('span.edge-swatch', { style: { background: `#${(EDGE_TYPE_COLOR[edge.type] ?? 0x888888).toString(16).padStart(6, '0')}` } }), `${edge.type} → #${other}`, h('small', formatDistance(edge.length))))));
  }

  function EdgeInspector(edgeId) {
    const e = model.edgeById.get(edgeId);
    return h('div.insp',
      h('div.insp__head', h('small', 'Cạnh mạng (Transition)'), h('h2', `#E-${e.id}`)),
      group('Thuộc tính', [['Loại', e.type], ['Từ → đến', `#${e.from} → #${e.to}`], ['Chiều dài 3D', `${e.length} m`], ['Chênh cao', `${e.dz} m`], ['Phương thức', e.modes.join(', ')], ['Đang đóng', e.closed ? 'Có' : 'Không']]));
  }

  function DeviceInspector(id) {
    const d = model.deviceById.get(id);
    return h('div.insp',
      h('div.insp__head', h('small', 'Thiết bị IoT · LOD3'), h('h2', d.id)),
      group('Thuộc tính', [['Loại', d.type], ['Gắn ô', d.slotId ?? '—'], ['Trạng thái', d.status], ['Vị trí (X, Y, Z)', d.position.join(', ')]]));
  }

  /* --------------------------- tab mạng --------------------------- */
  function NetworkPanel() {
    const counts = new Map();
    for (const e of model.edges) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    const demoSlot = model.slotById.get('B2-C-014') ?? model.slots[0];
    const nodeOpts = [
      ...model.gates().map((n) => ({ value: n.id, label: n.label, group: 'Cổng (chỉ lái xe)' })),
      ...model.exits().map((n) => ({ value: n.id, label: n.label, group: 'Lối thoát' })),
      ...model.slots.filter((s, i) => i % 4 === 0 || s.id === demoSlot.id).map((s) => ({ value: s.nodeId, label: s.code, group: 'Ô đỗ' })),
      ...model.destinations().map((s) => ({ value: model.nodeOfSpace(s.id).id, label: s.name, group: model.levelName(s.level) })),
    ];
    const form = { from: demoSlot.nodeId, to: model.nodeOfSpace('L07-U05')?.id ?? nodeOpts.at(-1).value, mode: 'WALKING' };
    const result = h('div');

    const run = async () => {
      try {
        const { raw, plan: p } = await services.routing.route(Number(form.from), [Number(form.to)], form.mode);
        state.route = p;
        const levels = [...new Set(p.points.map((x) => x.level))];
        if (!levels.includes(state.level)) setLevel(levels[0]);
        drawPlan();
        render(result, h('div.card.route-result',
          h('b', `${formatDistance(raw.length_m)} · ${formatDuration(raw.total_cost_s)}`),
          h('small.muted', `${raw.path.length} node · đi qua ${levels.map((l) => model.levelById.get(l).shortName).join(' → ')}`),
          h('ol', p.steps.map((s) => h('li', s.title)))));
      } catch (e) {
        render(result, h('p.danger-text', e.message));
      }
    };

    const box = h('div.insp',
      h('div.insp__head', h('small', 'Mô hình mạng'), h('h2', 'Topology & kiểm thử')),
      h('div.topo', topoReport),
      h('div.section-title', 'Loại cạnh'),
      h('ul.edge-list', [...counts].sort((a, b) => b[1] - a[1]).map(([t, n]) => h('li', h('span.edge-swatch', { style: { background: `#${(EDGE_TYPE_COLOR[t] ?? 0x888888).toString(16).padStart(6, '0')}` } }), t, h('small', n)))),
      h('div.section-title', 'Thử tìm đường (Dijkstra)'),
      selectField('Từ', nodeOpts, form.from, (v) => { form.from = v; }),
      selectField('Đến', nodeOpts, form.to, (v) => { form.to = v; }),
      selectField('Phương thức', [{ value: 'DRIVING', label: 'Lái xe' }, { value: 'WALKING', label: 'Đi bộ' }, { value: 'ACCESSIBLE', label: 'Xe lăn / không bậc' }, { value: 'EVACUATION', label: 'Sơ tán (không thang máy)' }], form.mode, (v) => { form.mode = v; }),
      h('button.btn.btn--primary.btn--sm', { onclick: run }, icon('route'), 'Tính tuyến'),
      result);
    return box;
  }

  /* --------------------------- topo --------------------------- */
  let topoReport = h('p.muted', 'Đang kiểm tra…');
  async function checkTopology() {
    const r = await services.parking.topologyReport();
    const errors = (r.connected ? 0 : 1) + r.isolated_nodes + r.slots_without_node;
    render(topoChip, icon(errors ? 'error' : 'verified', 'fill'), `Topology: ${errors ? `${errors} lỗi` : 'Hợp lệ (0 lỗi)'}`);
    topoChip.classList.toggle('is-ok', !errors);
    topoReport = h('dl.kv',
      h('dt', 'Node'), h('dd', r.nodes), h('dt', 'Cạnh'), h('dd', r.edges),
      h('dt', 'Liên thông'), h('dd', r.connected ? 'Có (1 thành phần)' : 'KHÔNG'),
      h('dt', 'Node cô lập'), h('dd', r.isolated_nodes), h('dt', 'Cạnh đang đóng'), h('dd', r.closed_edges),
      h('dt', 'Engine'), h('dd', r.engine));
    if (state.tab === 'network') drawInspector();
  }

  /* --------------------------- nhập / xuất --------------------------- */
  function exportGeoJson() {
    const fc = buildFeatureCollection(model, state.level, state.lod, appStore.get().slotStates);
    downloadText(`${model.building.code}_${state.level}_LOD${state.lod}.geojson`, JSON.stringify(fc, null, 2), 'application/geo+json');
    toast(`Đã xuất ${fc.features.length} đối tượng (${state.level}, LOD${state.lod})`, { type: 'success' });
  }

  async function saveChanges() {
    if (!state.edits.size && !state.deleted.size) return toast('Không có thay đổi nào cần lưu');
    const summary = `${state.edits.size} sửa thuộc tính · ${state.deleted.size} xóa thực thể`;
    if (appStore.get().dataMode === 'api') {
      const ok = await openModal({
        title: 'Lưu thay đổi',
        body: h('p.muted', `${summary} sẽ được ghi vào CSDL PostGIS trong một giao dịch (lỗi một mục thì không mục nào được lưu).`),
        actions: [{ label: 'Hủy', value: false }, { label: 'Lưu vào CSDL', value: true, variant: 'primary', icon: 'save' }],
      });
      if (!ok) return;
      const edits = [...state.edits].map(([space_id, { name }]) => ({ space_id, name }));
      await withToast(services.parking.saveSpaceEdits({ edits, deletions: [...state.deleted] }),
        (r) => `Đã lưu vào CSDL: ${r.updated} sửa · ${r.deleted} xóa`);
      state.edits.clear();
      state.deleted.clear();
      checkTopology();
      return;
    }
    // Chế độ offline: không có CSDL → xuất bản vá SQL để áp dụng bằng psql
    const sql = buildSqlPatch(state.edits, state.deleted, model);
    const ok = await openModal({
      title: 'Lưu thay đổi',
      body: h('div', h('p.muted', `${summary}. Bản vá SQL sẽ được tải xuống để áp dụng vào PostGIS (psql -f).`), h('pre.sql-preview', sql.slice(0, 900))),
      actions: [{ label: 'Hủy', value: false }, { label: 'Tải bản vá SQL', value: true, variant: 'primary', icon: 'download' }],
    });
    if (ok) downloadText(`patch_${Date.now()}.sql`, sql, 'application/sql');
  }

  async function removeFeature(id) {
    const ok = await openModal({
      title: `Xóa ${id}?`,
      body: h('p.muted', 'Thực thể sẽ bị ẩn trong phiên biên tập và chỉ bị xóa khỏi CSDL khi bấm "Lưu thay đổi".'),
      actions: [{ label: 'Hủy', value: false }, { label: 'Xóa', value: true, variant: 'danger', icon: 'delete' }],
    });
    if (!ok) return;
    state.hidden.add(id);
    state.deleted.add(id);
    state.selection = null;
    drawPlan();
    drawTree();
    drawInspector();
  }

  async function importGeoJson(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const feats = data.features ?? [];
      const byType = new Map();
      feats.forEach((f) => byType.set(f.geometry?.type, (byType.get(f.geometry?.type) ?? 0) + 1));
      await openModal({
        title: `Kiểm tra ${file.name}`,
        body: h('div', h('dl.kv', h('dt', 'Số đối tượng'), h('dd', feats.length), ...[...byType].flatMap(([t, n]) => [h('dt', t ?? '—'), h('dd', n)])),
          h('p.hint', icon('info'), 'Nạp vào CSDL bằng ogr2ogr: ogr2ogr -f PostgreSQL PG:"dbname=parkgo" file.geojson -nln indoor.space_import, sau đó INSERT … SELECT vào indoor.space (trigger sẽ kiểm tra cao độ & hình học).')),
      });
    } catch (err) {
      toast(`File không hợp lệ: ${err.message}`, { type: 'error' });
    }
    e.target.value = '';
  }

  const unsub = appStore.subscribe((s) => s.slotVersion, () => {
    if (state.tab === 'users' || state.lod < 2) return;
    drawPlan();
    if (state.tab === 'spatial' && state.selection?.kind === 'slot') drawInspector();
  });
  layout();
  checkTopology();
  return { el, destroy: unsub };
}

/* ----------------------------------------------------------------------- */

function group(title, rows) {
  return h('section.insp__group', h('div.section-title', title), h('dl.kv', rows.flatMap(([k, v]) => [h('dt', k), h('dd', String(v))])));
}

function groupByClass(spaces) {
  const order = ['PARKING_SLOT', 'UNIT', 'COMMERCIAL', 'CORE', 'ELEVATOR', 'STAIR', 'CORRIDOR', 'DRIVE_AISLE', 'RAMP', 'FLOOR', 'PARKING_FLOOR', 'ROOF'];
  const m = new Map();
  for (const s of spaces) {
    if (!m.has(s.class)) m.set(s.class, []);
    m.get(s.class).push(s);
  }
  return new Map([...m].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])));
}

function classIcon(cls) {
  return { PARKING_SLOT: 'local_parking', UNIT: 'meeting_room', COMMERCIAL: 'storefront', CORE: 'view_in_ar', ELEVATOR: 'elevator', STAIR: 'stairs', CORRIDOR: 'straighten', DRIVE_AISLE: 'add_road', RAMP: 'trending_down' }[cls] ?? 'crop_square';
}

/** Ma trận phân quyền + quản lý tài khoản nhân viên (chỉ quản trị) */
function UsersView() {
  const roles = [
    { role: 'Người dân / khách gửi xe', login: 'Không', db: 'web_anon', perms: ['Xem bản đồ & trạng thái ô (không kèm biển số)', 'Gửi xe: vãng lai chỉ biển số · cư dân + họ tên, SĐT, căn hộ', 'Xem / hủy / lấy xe bằng biển số + mã vé', 'Chỉ đường, tìm xe theo biển số (chỉ vị trí), sơ tán'] },
    { role: 'Nhân viên vận hành', login: 'Có', db: 'operator', perms: ['Mọi quyền của người dân', 'Dashboard, nhật ký vào/ra kèm thông tin chủ xe', 'Cảm biến, mở barrier, đổi trạng thái ô, khóa khu vực'] },
    { role: 'Quản trị hệ thống', login: 'Có', db: 'gis_admin', perms: ['Mọi quyền vận hành', 'Dữ liệu không gian Indoor GIS, mạng, LOD, topology', 'Tạo / khóa / đặt lại mật khẩu tài khoản nhân viên'] },
  ];
  const list = h('div');
  const form = { username: '', fullName: '', password: '', role: 'OPERATOR' };

  async function load() {
    try {
      const users = await services.parking.staffUsers();
      const me = appStore.get().auth?.user?.username;
      render(list, h('table.table',
        h('thead', h('tr', ['Tài khoản', 'Họ tên', 'Vai trò', 'Trạng thái', 'Đăng nhập gần nhất', ''].map((c) => h('th', c)))),
        h('tbody', users.map((u) => h('tr',
          h('td.mono', u.username, u.username === me && h('span.badge.badge--primary', { style: { marginLeft: '6px' } }, 'bạn')),
          h('td', u.full_name),
          h('td', h(`span.badge.${u.role === 'ADMIN' ? 'badge--dark' : 'badge--info'}`, icon(ROLE_META[u.role].icon), ROLE_META[u.role].label)),
          h('td', u.active ? h('span.badge.badge--free', 'Hoạt động') : h('span.badge.badge--blocked', 'Đã khóa')),
          h('td', u.last_login_at ? new Date(u.last_login_at).toLocaleString('vi-VN') : '—'),
          h('td', u.username !== me && h('div.row-actions',
            h('button.btn.btn--sm.btn--ghost', { onclick: () => act(services.parking.updateStaff({ username: u.username, active: !u.active }), u.active ? 'Đã khóa tài khoản' : 'Đã mở khóa') }, icon(u.active ? 'lock' : 'lock_open'), u.active ? 'Khóa' : 'Mở'),
            h('button.btn.btn--sm.btn--ghost', { onclick: () => resetPassword(u.username) }, icon('key'), 'Đặt lại MK'))))))));
    } catch (e) {
      render(list, h('p.danger-text', e.message));
    }
  }

  async function act(promise, msg) {
    await withToast(promise, msg);
    load();
  }

  async function resetPassword(username) {
    const input = h('input.input', { type: 'password', autocomplete: 'new-password', placeholder: 'Tối thiểu 8 ký tự' });
    const ok = await openModal({ title: `Đặt lại mật khẩu: ${username}`, body: h('label.field', h('span.field__label', 'Mật khẩu mới'), input), actions: [{ label: 'Hủy', value: false }, { label: 'Lưu', value: true, variant: 'primary' }] });
    if (ok) act(services.parking.resetStaffPassword({ username, password: input.value }), 'Đã đặt lại mật khẩu');
  }

  const createForm = h('form.card.staff-form', {
    onsubmit: async (e) => {
      e.preventDefault();
      await act(services.parking.createStaff({ ...form }), `Đã tạo tài khoản ${form.username}`);
      e.target.reset();
    },
  },
  h('div.card__title', icon('person_add'), 'Thêm tài khoản nhân viên'),
  h('div.staff-form__grid',
    h('label.field', h('span.field__label', 'Tên đăng nhập'), h('input.input', { required: true, pattern: '[a-z0-9_.]{3,32}', placeholder: 'vd: baove2', oninput: (e) => { form.username = e.target.value; } })),
    h('label.field', h('span.field__label', 'Họ tên'), h('input.input', { required: true, oninput: (e) => { form.fullName = e.target.value; } })),
    h('label.field', h('span.field__label', 'Mật khẩu'), h('input.input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password', oninput: (e) => { form.password = e.target.value; } })),
    selectField('Vai trò', [{ value: 'OPERATOR', label: ROLE_META.OPERATOR.label }, { value: 'ADMIN', label: ROLE_META.ADMIN.label }], form.role, (v) => { form.role = v; })),
  h('button.btn.btn--primary', { type: 'submit' }, icon('add'), 'Tạo tài khoản'));

  load();
  return h('div.users-view',
    h('h2.users-title', icon('policy'), 'Ma trận phân quyền'),
    h('table.table.perm-table',
      h('thead', h('tr', h('th', 'Đối tượng'), h('th', 'Đăng nhập'), h('th', 'Role CSDL'), h('th', 'Được phép'))),
      h('tbody', roles.map((r) => h('tr', h('td', h('b', r.role)), h('td', r.login), h('td.mono', r.db), h('td', h('ul.perm-list', r.perms.map((p) => h('li', p)))))))),
    h('p.hint', icon('shield'), 'Phân quyền được thực thi trong PostgreSQL (GRANT theo role, hàm SECURITY DEFINER, JWT do CSDL ký) — giao diện chỉ ẩn/hiện chức năng. Xem db/sql/06_security.sql.'),
    h('h2.users-title', icon('group'), 'Tài khoản bộ phận quản lý'),
    list,
    createForm);
}
