/**
 * Sinh bộ sơ đồ phân tích thiết kế ParkGo 3D (draw.io, nhiều trang):
 *   node tools/diagrams/gen-diagrams.mjs  →  docs/diagrams/ParkGo3D_SoDo | _Activity | _Sequence.drawio
 *   (đặc tả từng use case: uc-specs.mjs — mỗi UC một activity + một sequence)
 * Mở bằng draw.io Desktop hoặc https://app.diagrams.net (File → Open).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Page, mxfile, C, col, S } from './drawio.mjs';
import { UCS } from './uc-specs.mjs';
import { activityPage, sequencePage } from './uc-diagrams.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = resolve(ROOT, 'docs/diagrams');

const title = (p, text, x = 40, y = 10, w = 1200) =>
  p.v(`<b>${text}</b>`, x, y, w, 30, 'text;html=1;fontSize=18;align=left;verticalAlign=middle;');

/* ===================================================================== */
/* 1. USE CASE                                                            */
/* ===================================================================== */
function useCase() {
  const p = new Page('1. Use case', 1720, 1160);
  title(p, 'Sơ đồ Use case tổng quát — Hệ thống ParkGo 3D (Indoor GIS bãi đỗ xe nhiều tầng)');

  const actor = (label, x, y, c) => p.v(label, x, y, 36, 70,
    `shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fontSize=12;${col(c)}`);
  const uc = (label, x, y, c, w = 210) => p.v(label, x, y, w, 58, `ellipse;whiteSpace=wrap;html=1;fontSize=11;${col(c)}`);
  const assoc = (a, b) => p.e(a, b, '', 'html=1;endArrow=none;');
  const inc = (a, b) => p.e(a, b, '«include»', 'html=1;endArrow=open;dashed=1;fontSize=10;endSize=8;');
  const ext = (a, b) => p.e(a, b, '«extend»', 'html=1;endArrow=open;dashed=1;fontSize=10;endSize=8;');
  const gen = (child, parent) => p.e(child, parent, '', 'html=1;endArrow=block;endFill=0;endSize=12;');

  // Ranh giới hệ thống + phân hệ
  p.v('<b>Hệ thống ParkGo 3D</b>', 300, 50, 1180, 1080, 'rounded=0;whiteSpace=wrap;html=1;verticalAlign=top;fillColor=none;fontSize=14;');
  p.v('Phân hệ công khai — <b>không cần đăng nhập</b>', 320, 85, 580, 770, `rounded=1;arcSize=2;whiteSpace=wrap;html=1;verticalAlign=top;align=left;spacingLeft=10;dashed=1;fontSize=12;${col(C.public)}opacity=40;`);
  p.v('Phân hệ quản lý — <b>đăng nhập (JWT)</b>', 920, 85, 540, 770, `rounded=1;arcSize=2;whiteSpace=wrap;html=1;verticalAlign=top;align=left;spacingLeft=10;dashed=1;fontSize=12;${col(C.operator)}opacity=40;`);
  p.v('Phân hệ thiết bị IoT — <b>tự động</b>', 320, 875, 1140, 235, `rounded=1;arcSize=3;whiteSpace=wrap;html=1;verticalAlign=top;align=left;spacingLeft=10;dashed=1;fontSize=12;${col(C.device)}opacity=40;`);

  // Tác nhân
  const driver = actor('Người gửi xe', 170, 360, C.public);
  const visitor = actor('Khách vãng lai', 50, 200, C.public);
  const resident = actor('Cư dân', 50, 540, C.resident);
  gen(visitor, driver); gen(resident, driver);
  const op = actor('Nhân viên vận hành<br>(OPERATOR)', 1580, 280, C.operator);
  const ad = actor('Quản trị viên<br>(ADMIN)', 1580, 620, C.admin);
  gen(ad, op);
  const sensor = actor('Cảm biến đỗ xe', 150, 900, C.device);
  const rfid = actor('Đầu đọc RFID<br>/ Barrier', 150, 1000, C.device);

  // Công khai — cột A (chính), cột B (phụ: include/extend)
  const A = 345, B = 660, P = C.public;
  const u01 = uc('UC01 Xem bản đồ 3D/2D theo tầng (LOD)', A, 120, P);
  const u02 = uc('UC02 Gửi xe — tìm &amp; giữ chỗ trống', A, 225, P);
  const u05 = uc('UC05 Chỉ đường tới ô / căn hộ', A, 335, P);
  const u06 = uc('UC06 Xem xe của tôi (mở vé)', A, 445, P);
  const u07 = uc('UC07 Tìm xe theo biển số', A, 555, P);
  const u10 = uc('UC10 Ra bãi &amp; thanh toán', A, 665, P);
  const u11 = uc('UC11 Chỉ đường sơ tán', A, 770, P);
  const u03 = uc('UC03 Nhập biển số, cổng, loại xe', B, 115, P);
  const u04 = uc('UC04 Khai báo chủ xe cư dân<br>(họ tên, SĐT, căn hộ)', B, 200, C.resident);
  const u12 = uc('UC12 Xếp hạng ô trống theo<br>đường đi ngắn nhất', B, 285, P);
  const u13 = uc('UC13 Nhận mã vé điện tử', B, 370, P);
  const u08 = uc('UC08 Hủy giữ chỗ', B, 470, P);
  const u09 = uc('UC09 Xác nhận đã đỗ', B, 560, P);
  const u14 = uc('UC14 Tính phí gửi xe', B, 665, P);
  [u01, u02, u05, u06, u07, u10, u11].forEach((u) => assoc(driver, u));
  inc(u02, u03); ext(u04, u02); inc(u02, u12); inc(u02, u13);
  ext(u08, u06); ext(u09, u06); inc(u10, u14);

  // Quản lý — cột E sát tác nhân (UC chính), cột D (UC mở rộng)
  const D = 940, E = 1225, O = C.operator, AD = C.admin;
  const m01 = uc('UC20 Đăng nhập / đăng xuất', E, 120, O, 205);
  const m02 = uc('UC21 Giám sát bảng điều hành (KPI, bản đồ trạng thái)', E, 210, O, 205);
  const m03 = uc('UC22 Quản lý phiên gửi xe', E, 310, O, 205);
  const m04 = uc('UC23 Đổi trạng thái ô đỗ', E, 400, O, 205);
  const m05 = uc('UC24 Khóa / mở khu vực', E, 490, O, 205);
  const m06 = uc('UC30 Quản lý tài khoản nhân viên', E, 610, AD, 205);
  const m07 = uc('UC31 Quản lý dữ liệu không gian (LOD0–LOD3)', E, 695, AD, 205);
  const m12 = uc('UC33 Kiểm tra topology mạng chỉ đường', E, 780, AD, 205);
  const m08 = uc('UC25 Thống kê lấp đầy theo giờ', D, 190, O, 200);
  const m09 = uc('UC26 Cho xe ra theo biển số', D, 280, O, 200);
  const m10 = uc('UC27 Hủy giữ chỗ hộ khách', D, 365, O, 200);
  const m11 = uc('UC32 Đặt lại mật khẩu / khóa tài khoản', D, 610, AD, 200);
  [m01, m02, m03, m04, m05].forEach((u) => assoc(op, u));
  [m06, m07, m12].forEach((u) => assoc(ad, u));
  ext(m08, m02); ext(m09, m03); ext(m10, m03); ext(m11, m06);
  inc(m02, m01);
  p.v('Mọi use case của phân hệ quản lý đều «include» UC20 Đăng nhập. Quản trị viên kế thừa toàn bộ quyền của nhân viên vận hành.',
    D, 470, 200, 100, S.note);

  // IoT
  const i01 = uc('UC40 Cập nhật trạng thái ô<br>(có xe / trống)', 420, 905, C.device);
  const i02 = uc('UC41 Ghi nhận xe cư dân vào<br>bằng thẻ RFID', 420, 975, C.device);
  const i03 = uc('UC42 Ghi nhận xe ra, mở barrier', 420, 1045, C.device);
  const i04 = uc('UC43 Phát sự kiện thời gian thực<br>(pg_notify slot_status)', 780, 975, C.device);
  const i05 = uc('UC44 Tự động hủy giữ chỗ quá hạn', 1110, 905, C.device);
  assoc(sensor, i01); assoc(rfid, i02); assoc(rfid, i03);
  inc(i01, i04); inc(i03, i04);
  p.v('UC41 dùng lại UC12 (xếp hạng ô trống) để cấp chỗ tự động; UC42 dùng lại UC14 (tính phí).', 1110, 1000, 330, 60, S.note);
  return p;
}

/* ===================================================================== */
/* 2. ACTIVITY — luồng gửi xe 8 bước                                     */
/* ===================================================================== */
function lanes(p, names, x0, y0, widths, h) {
  let x = x0;
  const centers = [];
  names.forEach(([n, c], i) => {
    p.v(`<b>${n}</b>`, x, y0, widths[i], h, `swimlane;startSize=34;html=1;fontSize=13;${col(c)}swimlaneFillColor=#ffffff;`);
    centers.push(x + widths[i] / 2);
    x += widths[i];
  });
  return centers;
}
const act = (p, label, cx, y, c = C.white, w = 300, h = 58) => p.v(label, cx - w / 2, y, w, h, `${S.action}${col(c)}`);
const dec = (p, label, cx, y, w = 170, h = 76) => p.v(label, cx - w / 2, y, w, h, 'rhombus;whiteSpace=wrap;html=1;fontSize=11;fillColor=#ffffff;strokeColor=#000000;');
const start = (p, cx, y) => p.v('', cx - 15, y, 30, 30, 'ellipse;html=1;fillColor=#000000;strokeColor=#000000;');
const stop = (p, cx, y) => p.v('', cx - 17, y, 34, 34, 'ellipse;html=1;shape=endState;fillColor=#000000;strokeColor=#000000;');
const bar = (p, x, y, w) => p.v('', x, y, w, 8, 'shape=line;html=1;strokeWidth=8;fillColor=none;strokeColor=#000000;');
const step = (n) => `<b style="color:#b85450">Bước ${n}</b><br>`;

function activityParking() {
  const p = new Page('2. Activity tổng quan 8 bước', 1400, 1500);
  title(p, 'Sơ đồ hoạt động — Luồng gửi xe 8 bước (khách vãng lai / cư dân)');
  const [L1, L2, L3] = lanes(p, [['Người gửi xe (web / mobile)', C.public], ['Hệ thống ParkGo (PostgREST + PostGIS)', C.db], ['Thiết bị IoT (barrier, cảm biến)', C.device]],
    20, 50, [440, 480, 420], 1420);
  const a = (l, cx, y, c, w, h) => act(p, l, cx, y, c, w, h);
  const s0 = start(p, L1, 100);
  const a1 = a(`${step(1)}Tới cổng vào, mở trang <i>Gửi xe</i>: nhập biển số, chọn cổng, loại xe, điểm đến`, L1, 150, C.public, 320, 66);
  const d1 = dec(p, 'Chủ xe là cư dân?', L1, 250);
  const a2 = a('Khai báo họ tên, số điện thoại, căn hộ', L1, 360, C.resident);
  const a3 = a('Chuẩn hóa biển số (plate_key), kiểm tra không có phiên đang mở; lưu/cập nhật <i>ops.vehicle</i> (CHECK cư dân)', L2, 350, C.white, 340, 70);
  const a4 = a(`${step(2)}Xếp hạng ô <b>FREE</b> hợp loại xe theo thời gian lái (net.slot_travel_cost) + đi bộ tới điểm đến`, L2, 460, C.white, 340, 70);
  const d2 = dec(p, 'Còn ô phù hợp?', L2, 565);
  const a5 = a('Thông báo bãi đã đầy, gợi ý thử lại sau', L1, 570, C.public, 280);
  const e1 = stop(p, L1, 660);
  const a6 = a(`${step(3)}Khóa ô (FOR UPDATE SKIP LOCKED) → <b>RESERVED</b>; tạo phiên, mã vé 6 ký tự, hạn giữ chỗ`, L2, 680, C.white, 340, 70);
  const f1 = bar(p, L2 - 60, 780, 520);
  const a7 = a(`${step(4)}Tính tuyến lái xe cổng → ô: net.shortest_path (DRIVING) → GeoJSON 3D`, L2, 815, C.white, 340, 62);
  const a8 = a('Mở barrier cổng vào', L3, 815, C.device, 260);
  const a9 = a(`${step(5)}Nhận vé điện tử; xem tuyến 3D, chỉ dẫn từng bước theo tầng`, L1, 815, C.public, 320, 62);
  const a10 = a('Lái xe tới ô và đỗ xe', L1, 920, C.public, 260, 50);
  const a11 = a('Cảm biến siêu âm phát hiện xe (occupied = true)', L3, 920, C.device, 300, 50);
  const a12 = a(`${step(6)}iot.ingest_sensor → confirm_parked: ô → <b>OCCUPIED</b>, phiên → PARKED; ghi log, pg_notify`, L2, 1005, C.white, 340, 70);
  const a13 = a('Đi tới căn hộ / tiện ích (chỉ đường đi bộ). Khi về: <i>Xe của tôi</i> → tìm xe', L1, 1110, C.public, 320, 62);
  const a14 = a(`${step(7)}Ra cổng: nhập biển số + mã vé (cư dân có thể quẹt thẻ RFID)`, L1, 1215, C.public, 320, 62);
  const a15 = a('complete_session: tính phí theo ops.tariff, phiên → COMPLETED', L2, 1215, C.white, 340, 62);
  const a16 = a(`${step(8)}Trả ô về <b>FREE</b>, cập nhật bản đồ trạng thái`, L2, 1320, C.white, 340, 56);
  const a17 = a('Mở barrier cổng ra', L3, 1215, C.device, 260);
  const e2 = stop(p, L2, 1400);
  p.v('Nếu quá hạn giữ chỗ mà xe chưa đỗ: ops.expire_reservations() → phiên EXPIRED, ô trở lại FREE.', L3 - 180, 660, 360, 56, S.note);
  p.v('Người gửi xe cũng có thể Hủy giữ chỗ (UC08) bằng biển số + mã vé.', L3 - 180, 1000, 360, 46, S.note);

  const E = S.arrow;
  p.e(s0, a1, '', E); p.e(a1, d1, '', E);
  p.e(d1, a2, 'Có', E);
  p.e(d1, a3, 'Không', E);
  p.e(a2, a3, '', E);
  p.e(a3, a4, '', E); p.e(a4, d2, '', E);
  p.e(d2, a5, 'Không', E); p.e(a5, e1, '', E);
  p.e(d2, a6, 'Có', E); p.e(a6, f1, '', E);
  p.e(f1, a7, '', E); p.e(f1, a8, '', E);
  p.e(a7, a9, '', E); p.e(a9, a10, '', E);
  p.e(a10, a11, '', E); p.e(a11, a12, '', E);
  p.e(a12, a13, '', E); p.e(a13, a14, '', E);
  p.e(a14, a15, '', E); p.e(a15, a17, '', E); p.e(a15, a16, '', E); p.e(a16, e2, '', E);
  return p;
}

/* ===================================================================== */
/* 3. CLASS DIAGRAM                                                       */
/* ===================================================================== */
function classDiagram() {
  const p = new Page('3. Class diagram', 1960, 1400);
  title(p, 'Sơ đồ lớp — Mô hình dữ liệu Indoor GIS (CellSpace), mô hình mạng (dual graph), LOD và vận hành');
  const pkg = (name, x, y, w, h, c) => p.v(`<b>${name}</b>`, x, y, w, h,
    `shape=folder;tabWidth=170;tabHeight=24;tabPosition=left;html=1;verticalAlign=top;align=left;spacingLeft=8;spacingTop=2;fontSize=12;${col(c)}opacity=35;`);
  const cls = (n, t, attrs, ops, x, y, w = 270, c = C.white) => p.cls(`<b>${n}</b><br><i style="font-size:10px">${t}</i>`, attrs, ops, x, y, w, c);

  pkg('indoor — Mô hình Indoor GIS + LOD', 20, 50, 930, 700, C.public);
  pkg('net — Mô hình mạng', 970, 50, 620, 450, C.resident);
  pkg('iot — Thiết bị (LOD3)', 970, 520, 620, 230, C.device);
  pkg('ops — Vận hành bãi xe', 20, 770, 1240, 610, C.operator);
  pkg('auth — Phân quyền', 1280, 770, 310, 610, C.admin);
  pkg('Kiểu liệt kê', 1610, 50, 330, 1330, C.system);

  const building = cls('Building', 'indoor.building', [
    '+ building_id: text «PK»', '+ code: text', '+ name: text', '+ address: text',
    '+ anchor_wgs84: Point(4326)', '+ anchor_rotation_deg: float', '+ footprint: PolygonZ «LOD0»', '+ podium_footprint: PolygonZ',
  ], ['+ to_wgs84(geom): geometry', '+ building_model(): json'], 40, 90);
  const asset = cls('ModelAsset', 'indoor.model_asset', [
    '+ asset_id: bigint «PK»', '+ lod: int (0..3)', '+ uri: text', '+ format: text = GLB', '+ min_distance_m / max_distance_m: float',
  ], [], 360, 90);
  const level = cls('Level', 'indoor.level', [
    '+ level_id: text «PK»', '+ name, short_name: text', '+ ordinal: int (B2 = -2 … mái = 14)', '+ elevation_m: float',
    '+ floorplan_uri: text', '+ footprint: PolygonZ «LOD1»',
  ], [], 40, 400);
  const space = cls('Space (CellSpace)', 'indoor.space', [
    '+ space_id: text «PK»', '+ space_class: text (UNIT, CORRIDOR,', '   ELEVATOR, STAIR, RAMP, PARKING_SLOT…)',
    '+ name: text', '+ properties: jsonb', '+ geom: PolygonZ «LOD2»', '+ area_m2: float «generated»',
  ], [], 350, 400, 280);
  const slot = cls('ParkingSlot', 'indoor.parking_slot', [
    '+ slot_id: text «PK» (VD B2-C-014)', '+ zone: text', '+ slot_number: int', '+ slot_type: SlotType', '+ status: SlotStatus',
    '+ heading_deg: float', '+ center: PointZ', '+ status_changed_at: timestamptz',
  ], ['+ rank_free_slots(gate, type, dest)', '+ allocate_slot(vehicle, gate, …)', '+ confirm_parked(slot)', '+ slot_vacated(slot)', '+ set_slot_status(slot, status)'],
  660, 330, 270);

  const node = cls('Node', 'net.node', [
    '+ node_id: bigint «PK»', '+ code: text', '+ node_type: text (JUNCTION, SLOT, ROOM,', '   ELEVATOR, STAIR, DOOR, GATE, EXIT…)',
    '+ label: text', '+ geom: PointZ',
  ], [], 990, 90, 270);
  const edge = cls('Edge', 'net.edge', [
    '+ edge_id: bigint «PK»', '+ edge_type: text (AISLE, RAMP, CORRIDOR,', '   ELEVATOR, STAIR, DOOR…)', '+ allowed_modes: TravelMode[]',
    '+ is_closed: bool', '+ geom: LineStringZ', '+ length_m, dz_m: float «generated»',
  ], ['+ edge_cost(mode): float', '+ shortest_path(src, targets, mode)', '+ travel_costs_from(src, mode)', '+ topology_report(): json'], 1300, 90, 270);
  const stc = cls('SlotTravelCost', 'net.slot_travel_cost', [
    '+ gate_node_id: bigint «PK, FK»', '+ slot_id: text «PK, FK»', '+ drive_cost_s: float',
  ], ['+ refresh_slot_travel_cost()'], 990, 340, 270);

  const device = cls('Device', 'iot.device', [
    '+ device_id: text «PK»', '+ device_type: text (ULTRASONIC_SENSOR,', '   RFID_READER, BARRIER, LED_SIGN…)',
    '+ status: ONLINE | OFFLINE | MAINTENANCE', '+ last_seen_at: timestamptz', '+ geom: PointZ «LOD3»',
  ], ['+ ingest_sensor(device, occupied, cm)'], 990, 560, 290);
  const sev = cls('SensorEvent', 'iot.sensor_event', [
    '+ event_id: bigint «PK»', '+ occupied: bool', '+ distance_cm: real', '+ observed_at: timestamptz',
  ], [], 1320, 560, 250);

  const vehicle = cls('Vehicle', 'ops.vehicle', [
    '+ vehicle_id: text «PK»', '+ plate: text', '+ plate_key: text «unique, generated»', '+ vehicle_type: VehicleType',
    '+ owner_kind: OwnerKind', '+ owner_name: text [cư dân]', '+ owner_phone: text [cư dân]', '+ rfid_tag: text',
  ], ['+ plate_key(plate): text'], 40, 810, 270);
  const session = cls('ParkingSession', 'ops.parking_session', [
    '+ session_id: bigint «PK»', '+ entry_gate, exit_gate: text', '+ status: SessionStatus', '+ ticket_code: text (6 ký tự)',
    '+ entered_at, reserved_at, parked_at, exited_at', '+ reservation_expires_at: timestamptz', '+ fee_vnd: int', '+ allocation_strategy: text',
  ], ['+ check_in(plate, gate, …): json', '+ session_by_ticket(plate, ticket)', '+ complete_session(id, gate)', '+ cancel_reservation(id)', '+ expire_reservations(): int'],
  350, 810, 290);
  const log = cls('SlotStatusLog', 'ops.slot_status_log', [
    '+ log_id: bigint «PK»', '+ old_status, new_status: SlotStatus', '+ source: text (ALLOCATOR, SENSOR,', '   OPERATOR, EXIT, EXPIRY, LOCK)', '+ changed_at: timestamptz',
  ], [], 680, 810, 270);
  const lock = cls('ZoneLock', 'ops.zone_lock', [
    '+ lock_id: bigint «PK»', '+ reason: text', '+ geom: Polygon', '+ locked_from, locked_until, released_at', '+ created_by: text',
  ], ['+ lock_zone(level, wkt, reason)', '+ release_zone(id)'], 680, 1040, 270);
  const tariff = cls('Tariff', 'ops.tariff', [
    '+ vehicle_type: VehicleType «PK»', '+ block_minutes: int', '+ first_block_vnd: int', '+ next_block_vnd: int', '+ free_minutes: int',
  ], ['+ calc_fee(type, from, to): int'], 980, 810, 260);

  const staff = cls('StaffUser', 'auth.staff_user', [
    '+ username: text «PK»', '+ password_hash: text (bcrypt)', '+ full_name: text', '+ role: StaffRole', '+ active: bool', '+ last_login_at: timestamptz',
  ], ['+ login(user, pass): {token}', '+ create_staff(…)', '+ update_staff(…)', '+ reset_staff_password(…)'], 1295, 810, 280);
  const settings = cls('AuthSettings', 'auth.settings', ['+ jwt_secret: text (≥ 32 ký tự)', '+ token_ttl: interval = 8h'],
    ['+ sign_jwt(payload): text', '+ hash_password(pw): text'], 1295, 1150, 280);

  const en = (n, vals, y) => p.cls(`«enumeration»<br><b>${n}</b>`, vals, [], 1640, y, 270, C.system);
  en('SlotStatus', ['FREE', 'RESERVED', 'OCCUPIED', 'BLOCKED'], 90);
  en('SessionStatus', ['RESERVED', 'PARKED', 'COMPLETED', 'CANCELLED', 'EXPIRED'], 260);
  en('TravelMode', ['DRIVING', 'WALKING', 'ACCESSIBLE (xe lăn)', 'EVACUATION (sơ tán)'], 445);
  en('SlotType', ['STANDARD', 'EV', 'ACCESSIBLE', 'WIDE'], 615);
  en('VehicleType', ['CAR', 'EV', 'ACCESSIBLE', 'SUV'], 785);
  en('OwnerKind', ['RESIDENT (cư dân)', 'VISITOR (vãng lai)'], 955);
  en('StaffRole', ['OPERATOR → role operator', 'ADMIN → role gis_admin'], 1095);

  const comp = 'html=1;endArrow=none;startArrow=diamondThin;startFill=1;startSize=14;edgeStyle=orthogonalEdgeStyle;fontSize=11;';
  const asc = 'html=1;endArrow=none;edgeStyle=orthogonalEdgeStyle;fontSize=11;';
  const dep = 'html=1;endArrow=open;dashed=1;endSize=8;edgeStyle=orthogonalEdgeStyle;fontSize=11;';
  const rel = (a, b, style, s, t, label = '', pts = []) => p.ends(p.e(a.id, b.id, label, style, pts), s, t);

  rel(building, level, comp, '1', '1..*', 'có');
  rel(building, asset, comp, '1', '0..4', 'LOD0–3');
  rel(level, space, comp, '1', '*', 'chứa');
  rel(space, slot, asc, '1', '0..1', 'là ô đỗ');
  rel(space, node, asc, '0..1', '*', 'đại diện (dual graph)', [[470, 318], [955, 318], [955, 150]]);
  rel(node, edge, asc, '1', '*', 'source / target');
  rel(slot, node, asc, '1', '1', 'node_id', [[840, 300], [1080, 300]]);
  rel(stc, slot, asc, '*', '1', '');
  rel(device, slot, asc, '*', '0..1', 'gắn với');
  rel(device, sev, comp, '1', '*', 'phát');
  rel(vehicle, session, asc, '1', '*', 'gửi');
  rel(session, slot, asc, '*', '0..1', 'chiếm', [[495, 790], [795, 790]]);
  rel(session, log, asc, '0..1', '*', '');
  rel(session, tariff, dep, '', '', '«use» calc_fee', [[495, 1290], [1110, 1290]]);
  rel(vehicle, space, asc, '*', '0..1', 'căn hộ (cư dân)', [[60, 760], [370, 760]]);
  rel(lock, staff, dep, '', '', 'created_by', [[815, 1330], [1435, 1330]]);
  rel(staff, settings, dep, '', '', '«use»');
  return p;
}

/* ===================================================================== */
/* 4. SITEMAP                                                             */
/* ===================================================================== */
function sitemap() {
  const p = new Page('4. Site map', 2100, 1000);
  title(p, 'Site map — Cấu trúc màn hình ParkGo 3D và quyền truy cập');
  const node = (label, x, y, w, h, c, extra = '') => p.v(label, x, y, w, h, `${S.box}fontSize=12;${col(c)}${extra}`);
  const tree = 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=none;';
  const link = 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=open;dashed=1;fontSize=10;strokeColor=#6c8ebf;fontColor=#3d5a80;';

  const root = node('<b>ParkGo 3D</b><br>SPA (Vite + Three.js) — #/route', 870, 50, 300, 56, C.system, 'fontSize=13;');
  const pub = node('<b>Khu công khai</b><br>người gửi xe, khách — <u>không đăng nhập</u>', 520, 150, 420, 52, C.public);
  const mgr = node('<b>Khu quản lý</b><br>bộ phận quản lý — <u>đăng nhập JWT</u>', 1520, 150, 380, 52, C.operator);
  p.e(root, pub, '', tree); p.e(root, mgr, '', tree);

  const W = 210, G = 225, X0 = 30, Y = 260;
  const pages = [
    ['/map', 'Bản đồ', 'Menu: rail + tab', C.public,
      '• Mô hình 3D tòa nhà, LOD theo khoảng cách camera<br>• Mặt bằng 2D từng tầng<br>• Chọn tầng, cắt tầng (cutaway)<br>• Màu trạng thái ô cập nhật 3 giây<br>• Bấm ô / phòng xem thông tin'],
    ['/find', 'Gửi xe', 'Menu: rail + tab', C.public,
      '<b>B1</b> Thông tin xe: biển số; Khách vãng lai | Cư dân (họ tên, SĐT, căn hộ)<br><b>B2</b> Cổng vào, loại xe<br><b>B3</b> Điểm đến<br>• Danh sách ô gợi ý (Dijkstra)<br>• Giữ chỗ → vé điện tử (mã 6 ký tự)'],
    ['/navigate', 'Chỉ đường', 'Menu: rail', C.public,
      '• Lái xe: cổng → ô<br>• Đi bộ: ô → căn hộ (thang máy)<br>• Chế độ xe lăn (ACCESSIBLE)<br>• Chỉ dẫn từng bước, đổi tầng<br>• Xác nhận đã đỗ'],
    ['/my-car', 'Xe của tôi', 'Menu: rail + tab', C.public,
      '<b>Tab Xe đang đỗ</b>: vé đã lưu, vị trí, thời gian, phí tạm tính; Hủy giữ chỗ, Ra bãi<br><b>Tab Tìm biển số</b>: vị trí xe (không lộ chủ xe)<br>• Mở vé bằng biển số + mã vé'],
    ['/more', 'Tiện ích', 'Menu: tab (mobile)', C.public,
      '• Điểm đến mặc định<br>• Lối tắt Sơ tán, Chỉ đường<br>• Đăng nhập bộ phận quản lý<br>• Đăng xuất (nếu đã đăng nhập)'],
    ['/evacuation', 'Sơ tán', 'Mở từ Tiện ích', C.public,
      '• Tuyến tới lối thoát gần nhất<br>• Không dùng thang máy<br>• Né khu vực đang bị khóa'],
    ['/login', 'Đăng nhập quản lý', 'Mở từ Tiện ích / khi bị chặn', C.public,
      '• Tên đăng nhập + mật khẩu<br>• Nhận JWT (hạn 8 giờ)<br>• Quay lại trang được yêu cầu'],
  ];
  const ids = {};
  pages.forEach(([path, name, nav, c, feat], i) => {
    const x = X0 + i * G;
    const id = node(`<b>${name}</b><br><span style="font-family:monospace">${path}</span><br><span style="font-size:10px;color:#555">${nav}</span>`, x, Y, W, 66, c);
    p.e(pub, id, '', tree);
    const f = p.v(feat, x, Y + 100, W, 190, `${S.text}rounded=1;arcSize=4;fillColor=#ffffff;strokeColor=#6c8ebf;spacing=6;`);
    p.e(id, f, '', tree);
    ids[path] = { f, x, w: W };
  });

  const mgrPages = [
    ['/dashboard', 'Điều hành', 'OPERATOR, ADMIN', C.operator,
      '• KPI: tổng ô, trống, giữ chỗ, có xe, doanh thu<br>• Bản đồ trạng thái ô theo tầng<br>• Biểu đồ lấp đầy theo giờ<br>• Danh sách phiên (lọc tầng / trạng thái), chủ xe cư dân<br>• Cho xe ra theo biển số, hủy giữ chỗ<br>• Chi tiết ô: đổi trạng thái<br>• Khóa / mở khu vực'],
    ['/admin', 'Dữ liệu &amp; TK', 'chỉ ADMIN', C.admin,
      '<b>Tab Dữ liệu không gian</b>: bảng LOD, thuộc tính<br><b>Tab Mạng chỉ đường</b>: node / cạnh, topology<br><b>Tab Người dùng &amp; phân quyền</b>: ma trận quyền; tạo / sửa / khóa tài khoản, đặt lại mật khẩu'],
  ];
  mgrPages.forEach(([path, name, who, c, feat], i) => {
    const x = 1610 + i * 240;
    const id = node(`<b>${name}</b><br><span style="font-family:monospace">${path}</span><br><span style="font-size:10px;color:#555">Quyền: ${who}</span>`, x, Y, 220, 66, c);
    p.e(mgr, id, '', tree);
    const f = p.v(feat, x, Y + 100, 220, 230, `${S.text}rounded=1;arcSize=4;fillColor=#ffffff;strokeColor=${c.stroke};spacing=6;`);
    p.e(id, f, '', tree);
    ids[path] = { f, x, w: 220 };
  });

  // Liên kết điều hướng giữa các trang (nối đáy các ô chức năng)
  const go = (a, b, label, y, ea = 0.5, eb = 0.5) => {
    const A = ids[a], B = ids[b];
    p.e(A.f, B.f, label, `${link}exitX=${ea};exitY=1;exitDx=0;exitDy=0;entryX=${eb};entryY=1;entryDx=0;entryDy=0;`,
      [[A.x + A.w * ea, y], [B.x + B.w * eb, y]]);
  };
  go('/find', '/navigate', 'Bắt đầu dẫn đường', 600, 0.35, 0.35);
  go('/find', '/my-car', 'Xem xe của tôi', 640, 0.65, 0.35);
  go('/my-car', '/navigate', 'Chỉ đường tới xe', 600, 0.65, 0.65);
  go('/more', '/evacuation', 'Sơ tán', 600, 0.35, 0.5);
  go('/more', '/login', 'Đăng nhập', 640, 0.65, 0.5);
  go('/login', '/dashboard', 'Đăng nhập thành công', 680, 0.65, 0.5);
  go('/dashboard', '/admin', 'Chuyển tab (ADMIN)', 720, 0.65, 0.5);

  p.v('<b>Chú giải</b><br>■ xanh dương: công khai, không đăng nhập<br>■ cam: cần vai trò OPERATOR (hoặc ADMIN)<br>■ đỏ: chỉ ADMIN<br>— nét liền: cấu trúc phân cấp<br>- - nét đứt: chuyển trang theo thao tác<br>Router guard: trang quản lý khi chưa đăng nhập → /login; OPERATOR vào /admin → báo từ chối.',
    30, 780, 420, 150, S.note);
  return p;
}

/* ===================================================================== */
/* LUỒNG THEO LOẠI NGƯỜI DÙNG                                            */
/* ===================================================================== */
function userFlows() {
  const p = new Page('5. Luồng theo người dùng', 1900, 1000);
  title(p, 'Luồng hoạt động trên site map theo từng loại người dùng');
  const rows = [
    ['Khách vãng lai<br>(không đăng nhập)', C.public, [
      'Bản đồ<br>/map', 'Gửi xe /find<br>nhập <b>biển số</b>', 'Chọn ô gợi ý<br>→ nhận vé', 'Chỉ đường /navigate<br>cổng → ô',
      'Xác nhận đã đỗ', 'Xe của tôi /my-car<br>tìm xe khi về', 'Ra bãi: biển số<br>+ mã vé, trả phí']],
    ['Cư dân<br>(không đăng nhập)', C.resident, [
      'Gửi xe /find<br>chọn <b>Cư dân</b>', 'Khai báo họ tên,<br>SĐT, căn hộ', 'Điểm đến = căn hộ<br>→ ô gần thang máy', 'Vé + chỉ đường<br>ô → căn hộ',
      'Xe của tôi<br>/my-car', 'Ra bãi: mã vé<br>hoặc thẻ RFID']],
    ['Nhân viên vận hành<br>(OPERATOR)', C.operator, [
      'Tiện ích /more<br>→ Đăng nhập', '/login<br>JWT role operator', 'Điều hành<br>/dashboard: KPI', 'Cho xe ra, hủy giữ chỗ,<br>đổi trạng thái ô', 'Khóa / mở<br>khu vực', 'Đăng xuất']],
    ['Quản trị viên<br>(ADMIN)', C.admin, [
      '/login<br>JWT role gis_admin', 'Điều hành<br>/dashboard', 'Dữ liệu &amp; TK<br>/admin', 'Quản lý tài khoản<br>nhân viên', 'Kiểm tra LOD,<br>topology mạng', 'Đăng xuất']],
  ];
  const RH = 190, X0 = 40, HW = 170, BW = 190, BH = 70, G = 230;
  rows.forEach(([who, c, steps], r) => {
    const y = 60 + r * RH;
    p.v(`<b>${who}</b>`, X0, y, HW + steps.length * G + 30, RH - 20,
      `swimlane;horizontal=0;startSize=${HW};html=1;fontSize=13;${col(c)}swimlaneFillColor=#ffffff;`);
    let prev = null;
    steps.forEach((s, i) => {
      const id = p.v(s, X0 + HW + 20 + i * G, y + (RH - 20 - BH) / 2, BW, BH, `${S.box}fontSize=12;${col(c)}`);
      if (prev) p.e(prev, id, '', 'edgeStyle=orthogonalEdgeStyle;html=1;endArrow=block;endFill=1;');
      prev = id;
    });
    if (r === 2) {
      p.v('Thử mở /admin → <b>403 từ chối</b>', X0 + HW + 20 + 2 * G, y + 128, BW, 32, `${S.box}fontSize=11;fillColor=#ffffff;strokeColor=#b85450;dashed=1;fontColor=#b85450;`);
    }
  });
  p.v('Người gửi xe dùng <b>biển số + mã vé</b> thay cho tài khoản; vé được lưu trên thiết bị (localStorage). Nhân viên dùng JWT lưu trong sessionStorage (hết hạn 8 giờ).',
    40, 60 + 4 * RH + 10, 700, 50, S.note);
  return p;
}

const files = {
  'ParkGo3D_SoDo.drawio': [useCase(), activityParking(), classDiagram(), sitemap(), userFlows()],
  'ParkGo3D_Activity.drawio': UCS.map(activityPage),
  'ParkGo3D_Sequence.drawio': UCS.map(sequencePage),
};
mkdirSync(DIR, { recursive: true });
for (const [name, pages] of Object.entries(files)) {
  writeFileSync(resolve(DIR, name), mxfile(pages));
  console.log(`Đã ghi docs/diagrams/${name} (${pages.length} trang)`);
}
