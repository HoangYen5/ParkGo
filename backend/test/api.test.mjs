/**
 * Kiểm thử HTTP toàn luồng qua Express → PostgreSQL thật.
 * GHI DỮ LIỆU (tạo xe/phiên) → chỉ chạy trên CSDL thử, không chạy trên CSDL demo:
 *   TEST_DATABASE_URL=postgres://authenticator:...@localhost:5432/parkgo_apitest  npm test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const DB = process.env.TEST_DATABASE_URL;
if (DB) process.env.DATABASE_URL = DB;
const skip = DB ? false : 'đặt TEST_DATABASE_URL để chạy';

let server, base, pool;
before(async () => {
  if (skip) return;
  const { createApp } = await import('../src/app.js');
  ({ pool } = await import('../src/db.js'));
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server?.close(); await pool?.end(); });

async function call(method, path, { body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const slotStatus = async (id) => (await call('GET', '/slots')).data.find((s) => s.id === id)?.status;
const login = async (username, password) => (await call('POST', '/auth/login', { body: { username, password } })).data.token;

test('công khai: health, ô đỗ, thống kê, chỉ đường, OpenAPI', { skip }, async () => {
  assert.equal((await call('GET', '/health')).status, 200);
  const slots = await call('GET', '/slots');
  assert.ok(slots.data.length > 0);
  assert.ok((await call('GET', '/levels/stats')).data.every((l) => typeof l.free === 'number'));
  const r = await call('GET', '/routes?from=1&to=50&mode=WALKING');
  assert.equal(r.status, 200);
  assert.ok(r.data.path.length > 1);
  assert.equal((await call('GET', '/routes?from=abc&to=1')).status, 400);
  const spec = (await call('GET', '/openapi.json')).data;
  assert.ok(Object.keys(spec.paths).length >= 30);
});

test('luồng người dân: gửi xe → giữ chỗ → đỗ → lấy xe ra (CSDL đổi theo)', { skip }, async () => {
  const plate = `59A-9${String(Date.now()).slice(-2)}.${String(Date.now()).slice(-4, -2)}`;
  const t = await call('POST', '/tickets', { body: { plate, gate: 'G1', destination: 'L07-U05' } });
  assert.equal(t.status, 201, JSON.stringify(t.data));
  const { slot_id: slot, ticket_code: ticket } = t.data;
  assert.equal(t.data.status, 'RESERVED');
  assert.equal(await slotStatus(slot), 'RESERVED');

  assert.equal((await call('POST', '/tickets/lookup', { body: { plate, ticket } })).data.slot_id, slot);
  assert.ok((await call('POST', '/tickets/lookup', { body: { plate, ticket: 'SAI000' } })).status >= 400);

  assert.equal((await call('POST', '/tickets/confirm-parking', { body: { plate, ticket } })).data.status, 'PARKED');
  assert.equal(await slotStatus(slot), 'OCCUPIED');

  const out = await call('POST', '/tickets/check-out', { body: { plate, ticket, gate: 'G1' } });
  assert.equal(out.status, 200, JSON.stringify(out.data));
  assert.equal(out.data.status, 'COMPLETED');
  assert.equal(await slotStatus(slot), 'FREE');
});

test('kiểm tra đầu vào & chống SQL injection', { skip }, async () => {
  assert.equal((await call('POST', '/tickets', { body: { gate: 'G1' } })).status, 400); // thiếu biển số
  const inj = await call('POST', '/tickets/lookup', { body: { plate: "x'; DROP TABLE ops.vehicle; --", ticket: "' OR '1'='1" } });
  assert.ok(inj.status >= 400 && inj.status < 500);
  const token = await login('vanhanh', 'VanHanh@2026');
  assert.equal((await call('GET', '/vehicles', { token })).status, 200); // bảng vẫn còn
});

test('phân quyền: người dân / vận hành / quản trị', { skip }, async () => {
  assert.equal((await call('GET', '/sessions')).status, 401);
  assert.equal((await call('GET', '/sessions', { token: 'abc.def.ghi' })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { username: 'vanhanh', password: 'sai-mat-khau' } })).status, 401);

  const op = await login('vanhanh', 'VanHanh@2026');
  const s = await call('GET', '/sessions?limit=5&active=true', { token: op });
  assert.equal(s.status, 200);
  assert.ok(s.data.length <= 5 && s.data.every((x) => ['RESERVED', 'PARKED'].includes(x.status)));
  assert.equal(typeof (await call('GET', '/dashboard/kpi', { token: op })).data, 'object');
  assert.equal((await call('GET', '/auth/me', { token: op })).data.username, 'vanhanh');
  assert.equal((await call('GET', '/staff', { token: op })).status, 403);

  const admin = await login('admin', 'Admin@2026');
  assert.equal((await call('GET', '/staff', { token: admin })).status, 200);
  assert.equal((await call('GET', '/admin/topology', { token: admin })).data.connected, true);
});
