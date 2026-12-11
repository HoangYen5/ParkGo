#!/usr/bin/env node
/**
 * Kiểm thử toàn bộ SQL trên PostgreSQL + PostGIS nhúng (PGlite, không cần cài đặt).
 *
 *   cd tools && npm install && npm run test:db
 *
 * Bao phủ: tạo schema, nạp seed, topo mạng, xếp hạng ô, cấp chỗ đồng thời,
 * vòng đời FREE→RESERVED→OCCUPIED→FREE, tính phí, tìm đường (đi bộ, xe lăn, sơ tán),
 * khóa/mở khu vực, PHÂN QUYỀN (người dân không đăng nhập / vận hành / quản trị), đăng nhập JWT.
 */
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const DB = resolve(dirname(fileURLToPath(import.meta.url)), '../db');
const FILES = [
  'sql/00_extensions.sql', 'sql/01_indoor_model.sql', 'sql/02_network_model.sql',
  'sql/03_operations.sql', 'sql/04_parking_logic.sql', 'sql/05_api.sql', 'sql/06_security.sql', 'sql/07_reporting.sql',
  'seed/10_seed_building.sql', 'seed/20_seed_demo_ops.sql', 'seed/30_seed_staff.sql',
];

const db = await PGlite.create({ extensions: { postgis, pgcrypto } });
for (const f of FILES) {
  const t = Date.now();
  await db.exec(readFileSync(resolve(DB, f), 'utf8'));
  console.log(`✔ ${f} (${Date.now() - t} ms)`);
}

const one = async (sql) => (await db.query(sql)).rows[0];
/** Chạy câu lệnh dưới một role CSDL (mô phỏng PostgREST SET ROLE) */
async function as(role, sql) {
  await db.exec(`SET ROLE ${role}`);
  try { return (await db.query(sql)).rows[0]; } finally { await db.exec('RESET ROLE'); }
}
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    console.error(`  ✘ ${name}\n    ${e.message}`);
    process.exitCode = 1;
  }
}

console.log('\nKiểm thử nghiệp vụ');

await test('Mạng liên thông, không node cô lập', async () => {
  const { r } = await one('SELECT api.topology_report() r');
  assert.equal(r.connected, true);
  assert.equal(r.isolated_nodes, 0);
  assert.equal(r.slots_without_node, 0);
});

await test('Tiền tính chi phí lái xe cho 2 cổng × mọi ô', async () => {
  const { n, slots } = await one('SELECT (SELECT count(*) FROM net.slot_travel_cost)::int n, (SELECT count(*) FROM indoor.parking_slot)::int slots');
  assert.equal(n, slots * 2);
});

await test('Xe điện được ưu tiên ô sạc EV', async () => {
  const { r } = await one("SELECT api.vehicle_entry('RFID-0002','G1','L07-U05') r");
  assert.equal(r.status, 'RESERVED');
  const { slot_type: t } = await one(`SELECT slot_type FROM indoor.parking_slot WHERE slot_id = '${r.slot_id}'`);
  assert.equal(t, 'EV');
});

await test('[Người dân] Khách vãng lai gửi xe chỉ bằng biển số, nhận mã vé', async () => {
  const { r } = await as('web_anon', "SELECT api.check_in('59A-111.11','G2') r");
  assert.equal(r.status, 'RESERVED');
  assert.equal(r.owner_kind, 'VISITOR');
  assert.match(r.ticket_code, /^[A-Z2-9]{6}$/);
  assert.equal(r.owner_name, undefined); // không lộ thông tin cá nhân
});

await test('[Người dân] Cư dân phải có họ tên, SĐT, căn hộ', async () => {
  await assert.rejects(as('web_anon', "SELECT api.check_in('59A-222.22','G1', owner_kind => 'RESIDENT')"), /họ tên và số điện thoại/);
  const { r } = await as('web_anon', "SELECT api.check_in('59A-222.22','G1', owner_kind => 'RESIDENT', owner_name => 'Võ Thị Hoa', owner_phone => '0987654321', apartment => 'L07-U05') r");
  assert.equal(r.owner_kind, 'RESIDENT');
  assert.equal(r.destination_space_id, 'L07-U05'); // tự chỉ đường về căn hộ
});

await test('[Người dân] Ba xe vào liên tiếp nhận 3 ô khác nhau (RESERVED chống cấp trùng)', async () => {
  const slots = [];
  for (const p of ['60A-001.01', '60A-002.02', '60A-003.03']) slots.push((await as('web_anon', `SELECT api.check_in('${p}','G2') r`)).r.slot_id);
  assert.equal(new Set(slots).size, 3);
});

await test('[Người dân] Một xe không thể giữ hai chỗ (biển số viết khác vẫn nhận ra)', async () => {
  await assert.rejects(as('web_anon', "SELECT api.check_in('60a 00101','G2')"), /phiên gửi xe hoạt động/);
});

await test('[Người dân] Xem / hủy phiên cần đúng biển số + mã vé', async () => {
  const { t } = await one("SELECT ticket_code t FROM ops.parking_session s JOIN ops.vehicle v USING (vehicle_id) WHERE v.plate = '59A-111.11' AND s.status = 'RESERVED'");
  await assert.rejects(as('web_anon', "SELECT api.my_session('59A-111.11','ZZZZZZ')"), /mã vé không đúng/);
  const { r } = await as('web_anon', `SELECT api.my_session('59a-11111','${t.toLowerCase()}') r`);
  assert.equal(r.plate, '59A-111.11');
  const { c } = await as('web_anon', `SELECT api.cancel_my_reservation('59A-111.11','${t}') c`);
  assert.equal(c.status, 'CANCELLED');
});

await test('[Người dân] Tìm xe theo biển số chỉ trả vị trí, không trả mã vé', async () => {
  const { r } = await as('web_anon', "SELECT api.find_car('51K-889.26') r");
  assert.equal(r.slot_id, 'B2-C-014');
  assert.equal(r.ticket_code, undefined);
});

await test('[Người dân] KHÔNG đọc được nhật ký, bảng gốc, hay gọi hàm vận hành', async () => {
  await assert.rejects(as('web_anon', 'SELECT * FROM api.sessions LIMIT 1'), /permission denied/);
  await assert.rejects(as('web_anon', 'SELECT * FROM ops.vehicle LIMIT 1'), /permission denied/);
  await assert.rejects(as('web_anon', "SELECT api.set_slot_status('B1-A-010','BLOCKED')"), /permission denied/);
  await assert.rejects(as('web_anon', 'SELECT api.staff_users()'), /permission denied/);
  const { n } = await as('web_anon', 'SELECT count(*)::int n FROM api.slot_states');
  assert.ok(n > 400);
});

await test('[Đăng nhập] Sai mật khẩu bị từ chối; đúng → JWT HS256 hợp lệ', async () => {
  await assert.rejects(as('web_anon', "SELECT api.login('vanhanh','sai-mat-khau')"), /Sai tên đăng nhập/);
  const { r } = await as('web_anon', "SELECT api.login('VanHanh','VanHanh@2026') r");
  const [h, p, sig] = r.token.split('.');
  const { secret } = await one('SELECT jwt_secret secret FROM auth.settings');
  assert.equal(sig, createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url'));
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(claims.role, 'operator');
  assert.ok(claims.exp > Date.now() / 1000);
  assert.equal(r.user.role, 'OPERATOR');
});

await test('[Vận hành] Xem nhật ký kèm chủ xe, nhưng không quản lý tài khoản', async () => {
  const { n } = await as('operator', "SELECT count(*)::int n FROM api.sessions WHERE owner_kind = 'RESIDENT' AND owner_phone IS NOT NULL");
  assert.ok(n > 0);
  await assert.rejects(as('operator', "SELECT api.create_staff('x1y2z3','12345678','X','OPERATOR')"), /permission denied/);
});

await test('[Quản trị] Tạo / khóa tài khoản nhân viên; tài khoản bị khóa không đăng nhập được', async () => {
  await as('gis_admin', "SELECT api.create_staff('ca2','MatKhau@123','Nhân viên ca 2','OPERATOR')");
  await as('gis_admin', "SELECT api.update_staff('ca2', active => false)");
  await assert.rejects(as('web_anon', "SELECT api.login('ca2','MatKhau@123')"), /Sai tên đăng nhập/);
  const { r } = await as('gis_admin', 'SELECT api.topology_report() r');
  assert.equal(r.connected, true);
});

await test('Cảm biến: RESERVED → OCCUPIED, phiên → PARKED', async () => {
  const { slot_id: s } = await one("SELECT slot_id FROM ops.parking_session WHERE vehicle_id = '60A00101' AND status = 'RESERVED'");
  await db.query(`SELECT api.sensor_update('SENS-${s}', true)`);
  const { status } = await one(`SELECT status FROM indoor.parking_slot WHERE slot_id = '${s}'`);
  const { status: ss } = await one("SELECT status FROM ops.parking_session WHERE vehicle_id = '60A00101' ORDER BY session_id DESC LIMIT 1");
  assert.equal(status, 'OCCUPIED');
  assert.equal(ss, 'PARKED');
});

await test('[Người dân] Lấy xe bằng biển số + mã vé: phí 2g15ph = 35.000đ, ô trả về FREE', async () => {
  const { r } = await as('web_anon', "SELECT api.check_out('51K-889.26','AN705K','G1') r");
  assert.equal(r.status, 'COMPLETED');
  assert.equal(r.fee_vnd, 35000);
  const { status } = await one("SELECT status FROM indoor.parking_slot WHERE slot_id = 'B2-C-014'");
  assert.equal(status, 'FREE');
});

await test('Tìm đường đi bộ B2 → Phòng 705 có dùng thang máy', async () => {
  const { r } = await one("SELECT api.route((SELECT node_id FROM net.node WHERE code='B2-C-014'), ARRAY[(SELECT node_id FROM net.node WHERE code='L07-ROOM-5')], 'WALKING') r");
  assert.ok(r.length_m > 50);
  const { n } = await one(`SELECT count(*)::int n FROM net.edge WHERE edge_type = 'ELEVATOR' AND edge_id = ANY(ARRAY[${r.path.map((p) => p.edge).join(',')}]::bigint[])`);
  assert.ok(n > 0);
});

await test('Sơ tán: không đi qua thang máy, tới một lối EXIT', async () => {
  const { r } = await one("SELECT api.evacuation_route((SELECT node_id FROM net.node WHERE code='L07-ROOM-5')) r");
  const edges = r.path.map((p) => p.edge).filter((e) => e > 0).join(',');
  const { n } = await one(`SELECT count(*)::int n FROM net.edge WHERE edge_type IN ('ELEVATOR','ELEVATOR_LINK') AND edge_id IN (${edges})`);
  const { node_type: t } = await one(`SELECT node_type FROM net.node WHERE node_id = ${r.to}`);
  assert.equal(n, 0);
  assert.equal(t, 'EXIT');
});

await test('Khóa khu vực: ô trống → BLOCKED, mở khóa → FREE', async () => {
  const { r } = await one("SELECT api.lock_zone('B1','POLYGON((0 0, 20 0, 20 20, 0 20, 0 0))','Bảo trì') r");
  const { n } = await one("SELECT count(*)::int n FROM indoor.parking_slot WHERE status = 'BLOCKED'");
  assert.ok(n > 0);
  await db.query(`SELECT api.release_zone(${r.lock_id})`);
  const { m } = await one("SELECT count(*)::int m FROM indoor.parking_slot WHERE status = 'BLOCKED'");
  assert.equal(m, 0);
});

await test('[Báo cáo] View tiếng Việt + toạ độ WGS84 đúng vị trí tòa nhà', async () => {
  const t = await one('SELECT * FROM baocao.tong_quan');
  assert.equal(Number(t.tong_o_do), 424);
  const { lon, lat, srid } = await one('SELECT ST_X(ST_Centroid(hinh_hoc)) lon, ST_Y(ST_Centroid(hinh_hoc)) lat, ST_SRID(hinh_hoc) srid FROM baocao.lod0_toa_nha');
  assert.equal(srid, 4326);
  assert.ok(Math.abs(lon - 106.766) < 0.002 && Math.abs(lat - 10.894) < 0.002, `${lon},${lat}`);
  const { n } = await as('operator', "SELECT count(*)::int n FROM baocao.chi_duong('B2-C-014','L07-ROOM-5','WALKING')");
  assert.ok(n > 5);
  await assert.rejects(as('web_anon', 'SELECT * FROM baocao.xe_dang_gui'), /permission denied/);
});

await test('api.building_model() trả đủ các lớp dữ liệu', async () => {
  const { m } = await one('SELECT api.building_model() m');
  for (const k of ['building', 'levels', 'spaces', 'slots', 'nodes', 'edges', 'devices', 'lod']) assert.ok(m[k], k);
});

// PostgREST ép tham số RPC theo tên kiểu (vd 'WALKING'::net.travel_mode) dưới role của request
await test('[PostgREST] Role của request tra được kiểu tham số RPC', async () => {
  await as('web_anon', "SELECT 'WALKING'::net.travel_mode, 'CAR'::ops.vehicle_type, 'VISITOR'::ops.owner_kind, 'FREE'::indoor.slot_status");
  await as('gis_admin', "SELECT 'OPERATOR'::auth.staff_role");
  await assert.rejects(as('web_anon', "SELECT 'OPERATOR'::auth.staff_role"), /permission denied/);
});

await test('[Vận hành] Đọc đủ cột nhật ký, kể cả phí tạm tính (calc_fee)', async () => {
  const { n } = await as('operator', 'SELECT count(fee_vnd)::int n FROM api.sessions');
  assert.ok(n > 0);
});

await test('[Quản trị] Lưu sửa/xóa không gian vào CSDL; chặn xóa ô có lịch sử; người khác không gọi được', async () => {
  const { id } = await one('SELECT slot_id id FROM indoor.parking_slot ps WHERE NOT EXISTS (SELECT 1 FROM ops.parking_session s WHERE s.slot_id = ps.slot_id) LIMIT 1');
  const { used } = await one('SELECT slot_id used FROM ops.parking_session WHERE slot_id IS NOT NULL LIMIT 1');
  const { r } = await as('gis_admin', `SELECT api.save_space_edits('[{"space_id":"L07-U05","name":"Phòng 705A"}]', ARRAY['${id}']) r`);
  assert.deepEqual(r, { updated: 1, deleted: 1 });
  assert.equal((await one("SELECT name FROM indoor.space WHERE space_id = 'L07-U05'")).name, 'Phòng 705A');
  assert.equal((await one(`SELECT count(*)::int n FROM indoor.space WHERE space_id = '${id}'`)).n, 0);
  // Một mục lỗi → cả lần lưu bị hủy (đổi tên đi kèm không được ghi)
  await assert.rejects(as('gis_admin', `SELECT api.save_space_edits('[{"space_id":"L07-U05","name":"X"}]', ARRAY['${used}'])`), /lịch sử gửi xe/);
  assert.equal((await one("SELECT name FROM indoor.space WHERE space_id = 'L07-U05'")).name, 'Phòng 705A');
  await assert.rejects(as('operator', "SELECT api.save_space_edits('[]', '{}')"), /permission denied/);
  await assert.rejects(as('web_anon', "SELECT api.save_space_edits('[]', '{}')"), /permission denied/);
});

await test('[Báo cáo] View baocao trả số liệu, hình học WGS84 nằm quanh điểm neo; web không đọc được', async () => {
  const { t } = await one('SELECT row_to_json(x) t FROM baocao.tong_quan x');
  assert.equal(t.tong_o_do, (await one('SELECT count(*)::int n FROM indoor.parking_slot')).n);
  const { srid, lon, lat } = await one('SELECT ST_SRID(hinh_hoc) srid, ST_X(ST_Centroid(hinh_hoc)) lon, ST_Y(ST_Centroid(hinh_hoc)) lat FROM baocao.lod2_o_do LIMIT 1');
  assert.equal(srid, 4326);
  assert.ok(Math.abs(lon - 106.7656) < 0.01 && Math.abs(lat - 10.8935) < 0.01, `${lon},${lat}`);
  const { n } = await one("SELECT count(*)::int n FROM baocao.chi_duong('B2-C-014','L07-ROOM-5','WALKING')");
  assert.ok(n > 2);
  await assert.rejects(as('web_anon', 'SELECT * FROM baocao.tong_quan'), /permission denied/);
});

console.log(`\n${passed} kiểm thử đạt${process.exitCode ? ' — CÓ LỖI' : ''}`);
