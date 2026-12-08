-- =====================================================================
-- 00. Extension, schema, kiểu dữ liệu dùng chung
-- ---------------------------------------------------------------------
-- Tổ chức CSDL theo 3 mô hình của đề tài:
--   indoor : Mô hình Indoor GIS (Building → Level → Space/CellSpace) + LOD
--   net    : Mô hình mạng (node/edge 3D, đối ngẫu với không gian — IndoorGML)
--   iot    : Thiết bị LOD3 (cảm biến, camera, RFID, barrier)
--   ops    : Nghiệp vụ bãi xe (xe, phiên gửi, nhật ký trạng thái, khóa khu vực)
--   api    : Lớp công khai cho PostgREST (view + RPC), frontend chỉ gọi schema này
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- băm mật khẩu (bcrypt), ký JWT (HMAC), sinh mã vé

-- pgRouting là tùy chọn: nếu có sẽ dùng pgr_dijkstra, nếu không có sẽ dùng
-- Dijkstra viết bằng PL/pgSQL (net.dijkstra_plpgsql) — kết quả giống nhau.
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pgrouting;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pgRouting không khả dụng → dùng Dijkstra PL/pgSQL';
END $$;

CREATE SCHEMA IF NOT EXISTS indoor;
CREATE SCHEMA IF NOT EXISTS net;
CREATE SCHEMA IF NOT EXISTS iot;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS api;
CREATE SCHEMA IF NOT EXISTS auth;

COMMENT ON SCHEMA indoor IS 'Mô hình Indoor GIS: tòa nhà, tầng, không gian trong nhà, ô đỗ, tài nguyên LOD';
COMMENT ON SCHEMA net    IS 'Mô hình mạng 3D đa tầng: node, edge, chi phí theo phương thức di chuyển';
COMMENT ON SCHEMA iot    IS 'Thiết bị IoT (LOD3) và sự kiện cảm biến';
COMMENT ON SCHEMA ops    IS 'Nghiệp vụ vận hành bãi đỗ xe';
COMMENT ON SCHEMA api    IS 'API cho PostgREST — quyền gọi từng hàm theo vai trò (xem 06_security.sql)';
COMMENT ON SCHEMA auth   IS 'Tài khoản bộ phận quản lý, đăng nhập, JWT';

-- Kiểu liệt kê ----------------------------------------------------------
DO $$
BEGIN
    CREATE TYPE indoor.slot_status AS ENUM ('FREE', 'RESERVED', 'OCCUPIED', 'BLOCKED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE TYPE indoor.slot_type AS ENUM ('STANDARD', 'EV', 'ACCESSIBLE', 'WIDE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE TYPE net.travel_mode AS ENUM ('DRIVING', 'WALKING', 'ACCESSIBLE', 'EVACUATION');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE TYPE ops.session_status AS ENUM ('RESERVED', 'PARKED', 'COMPLETED', 'CANCELLED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE TYPE ops.vehicle_type AS ENUM ('CAR', 'EV', 'ACCESSIBLE', 'SUV');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE TYPE ops.owner_kind AS ENUM ('RESIDENT', 'VISITOR');   -- cư dân | khách vãng lai
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE TYPE auth.staff_role AS ENUM ('OPERATOR', 'ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Vai trò truy cập (PostgREST chuyển SET ROLE theo claim "role" trong JWT) --
--   web_anon   người dân / khách: KHÔNG đăng nhập — xem bản đồ, tìm chỗ, gửi xe, chỉ đường
--   operator   nhân viên vận hành (đăng nhập) — điều hành bãi, cảm biến, barrier, khóa khu vực
--   gis_admin  quản trị hệ thống (đăng nhập) — dữ liệu không gian + quản lý tài khoản
-- Kế thừa: gis_admin ⊃ operator ⊃ web_anon
DO $$
BEGIN
    CREATE ROLE web_anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE ROLE operator NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
    CREATE ROLE gis_admin NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT web_anon TO operator;
GRANT operator TO gis_admin;

-- Role đăng nhập của PostgREST (mật khẩu đặt khi triển khai — xem db/init/00_init.sh)
DO $$
BEGIN
    CREATE ROLE authenticator LOGIN NOINHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT web_anon, operator, gis_admin TO authenticator;
