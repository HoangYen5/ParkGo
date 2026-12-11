import pg from 'pg';

/**
 * Kết nối PostgreSQL bằng role `authenticator` (NOINHERIT — tự nó không có quyền gì).
 * Mỗi request chạy trong 1 transaction và SET LOCAL ROLE theo người gọi:
 *   người dân → web_anon · vận hành → operator · quản trị → gis_admin
 * → quyền GRANT trong db/sql/06_security.sql vẫn là lớp bảo vệ cuối cùng (phòng thủ nhiều lớp).
 */
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX ?? 10),
});

const DB_ROLES = new Set(['web_anon', 'operator', 'gis_admin']);
const IDENT = /^[a-z_][a-z0-9_]*$/;

/** Chạy fn(client) trong transaction với role + claim của người gọi */
export async function withRole(auth, fn) {
  const role = auth?.role ?? 'web_anon';
  if (!DB_ROLES.has(role)) throw new Error(`Role không hợp lệ: ${role}`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE ${role}`); // role đã kiểm theo danh sách trắng ở trên
    // auth.current_username() và cột created_by đọc claim này
    await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(auth?.claims ?? {})]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Gọi hàm nghiệp vụ api.<fn>(tên_tham_số => $n, ...) — mọi giá trị đi qua tham số ($1, $2…),
 * không bao giờ ghép chuỗi → chống SQL injection. Tên hàm/tham số do code đặt cứng, không lấy từ người dùng.
 * Tham số undefined bị bỏ qua để dùng DEFAULT của hàm.
 */
export function callApi(auth, fn, args = {}) {
  if (!IDENT.test(fn)) throw new Error(`Tên hàm không hợp lệ: ${fn}`);
  const entries = Object.entries(args).filter(([, v]) => v !== undefined);
  const named = entries.map(([k], i) => {
    if (!IDENT.test(k)) throw new Error(`Tên tham số không hợp lệ: ${k}`);
    return `${k} => $${i + 1}`;
  });
  const values = entries.map(([, v]) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v));
  return withRole(auth, async (c) => (await c.query(`SELECT api.${fn}(${named.join(', ')}) AS r`, values)).rows[0].r);
}

/** Đọc view dạng mảng JSON — Postgres tự tuần tự hóa (số, thời gian, GeoJSON giữ đúng kiểu) */
export function queryJson(auth, sql, params = []) {
  return withRole(auth, async (c) => (await c.query(`SELECT coalesce(json_agg(t), '[]') AS r FROM (${sql}) t`, params)).rows[0].r);
}
