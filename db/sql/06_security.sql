-- =====================================================================
-- 06. PHÂN QUYỀN & ĐĂNG NHẬP
-- ---------------------------------------------------------------------
--  Ai               | Đăng nhập | Role CSDL  | Được làm gì
--  -----------------+-----------+------------+-----------------------------------------------
--  Người dân / khách| KHÔNG     | web_anon   | xem bản đồ & trạng thái ô, tìm chỗ, chỉ đường,
--                   |           |            | sơ tán; GỬI XE bằng biển số (+ thông tin chủ xe
--                   |           |            | nếu là cư dân); xem/hủy/lấy xe bằng biển số + mã vé
--  Nhân viên vận hành| CÓ       | operator   | + dashboard, nhật ký vào/ra kèm thông tin chủ xe,
--                   |           |            |   cảm biến, mở barrier, đổi trạng thái ô, khóa khu vực
--  Quản trị hệ thống| CÓ        | gis_admin  | + dữ liệu GIS (LOD, topology), quản lý tài khoản nhân viên
--
-- PostgREST: không có JWT → chạy với web_anon; JWT hợp lệ → SET ROLE theo claim "role".
-- JWT ký HS256 bằng pgcrypto; bí mật lưu ở auth.settings và PHẢI trùng PGRST_JWT_SECRET.
-- =====================================================================

-- Cấu hình (1 dòng) -------------------------------------------------------
CREATE TABLE IF NOT EXISTS auth.settings (
    id          boolean PRIMARY KEY DEFAULT true CHECK (id),
    jwt_secret  text NOT NULL CHECK (length(jwt_secret) >= 32),
    token_ttl   interval NOT NULL DEFAULT interval '8 hours'
);
INSERT INTO auth.settings (jwt_secret) VALUES (encode(gen_random_bytes(32), 'hex')) ON CONFLICT DO NOTHING;

-- Tài khoản bộ phận quản lý -----------------------------------------------
CREATE TABLE IF NOT EXISTS auth.staff_user (
    username       text PRIMARY KEY CHECK (username ~ '^[a-z0-9_.]{3,32}$'),
    password_hash  text NOT NULL,                       -- bcrypt (pgcrypto crypt/gen_salt('bf'))
    full_name      text NOT NULL,
    role           auth.staff_role NOT NULL,
    active         boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now(),
    last_login_at  timestamptz
);
COMMENT ON TABLE auth.staff_user IS 'Tài khoản nhân viên — người dân không cần tài khoản';

CREATE OR REPLACE FUNCTION auth.db_role(p_role auth.staff_role)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE p_role WHEN 'ADMIN' THEN 'gis_admin' ELSE 'operator' END
$$;

CREATE OR REPLACE FUNCTION auth.hash_password(p_password text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
    IF length(coalesce(p_password, '')) < 8 THEN
        RAISE EXCEPTION 'Mật khẩu phải có ít nhất 8 ký tự' USING ERRCODE = '22023';
    END IF;
    RETURN crypt(p_password, gen_salt('bf', 10));
END $$;

-- JWT HS256 -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION auth.b64url(p_data bytea)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT translate(rtrim(replace(encode(p_data, 'base64'), E'\n', ''), '='), '+/', '-_')
$$;

CREATE OR REPLACE FUNCTION auth.sign_jwt(p_payload json)
RETURNS text LANGUAGE sql STABLE AS $$
    WITH parts AS (
        SELECT auth.b64url(convert_to('{"alg":"HS256","typ":"JWT"}', 'utf8')) || '.' ||
               auth.b64url(convert_to(p_payload::text, 'utf8')) AS signing_input
    )
    SELECT signing_input || '.' ||
           auth.b64url(hmac(convert_to(signing_input, 'utf8'), convert_to((SELECT jwt_secret FROM auth.settings), 'utf8'), 'sha256'))
    FROM parts
$$;

-- Claim của request hiện tại (do PostgREST đặt sau khi kiểm JWT)
CREATE OR REPLACE FUNCTION auth.current_username()
RETURNS text LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('request.jwt.claims', true), '')::json->>'username'
$$;

-- =====================================================================
-- RPC đăng nhập (công khai) và quản lý tài khoản (quản trị)
-- =====================================================================
CREATE OR REPLACE FUNCTION api.login(username text, password text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user auth.staff_user%ROWTYPE;
    v_exp  timestamptz;
BEGIN
    SELECT * INTO v_user FROM auth.staff_user u WHERE u.username = lower(btrim(login.username)) AND u.active;
    IF v_user.username IS NULL OR v_user.password_hash <> crypt(password, v_user.password_hash) THEN
        RAISE EXCEPTION 'Sai tên đăng nhập hoặc mật khẩu' USING ERRCODE = '28P01';
    END IF;
    UPDATE auth.staff_user SET last_login_at = now() WHERE auth.staff_user.username = v_user.username;
    v_exp := now() + (SELECT token_ttl FROM auth.settings);
    RETURN json_build_object(
        'token', auth.sign_jwt(json_build_object(
            'role', auth.db_role(v_user.role), 'username', v_user.username,
            'staff_role', v_user.role, 'exp', extract(epoch FROM v_exp)::bigint)),
        'expires_at', v_exp,
        'user', json_build_object('username', v_user.username, 'full_name', v_user.full_name, 'role', v_user.role));
END $$;

CREATE OR REPLACE FUNCTION api.me()
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT json_build_object('username', u.username, 'full_name', u.full_name, 'role', u.role)
    FROM auth.staff_user u WHERE u.username = auth.current_username() AND u.active
$$;

CREATE OR REPLACE FUNCTION api.staff_users()
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT COALESCE(json_agg(json_build_object('username', username, 'full_name', full_name, 'role', role,
                                               'active', active, 'created_at', created_at, 'last_login_at', last_login_at)
                             ORDER BY role DESC, username), '[]'::json)
    FROM auth.staff_user
$$;

CREATE OR REPLACE FUNCTION api.create_staff(username text, password text, full_name text, role auth.staff_role)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM auth.staff_user u WHERE u.username = lower(btrim(create_staff.username))) THEN
        RAISE EXCEPTION 'Tên đăng nhập % đã tồn tại', username USING ERRCODE = '23505';
    END IF;
    INSERT INTO auth.staff_user (username, password_hash, full_name, role)
    VALUES (lower(btrim(username)), auth.hash_password(password), btrim(full_name), role);
    RETURN api.staff_users();
END $$;

CREATE OR REPLACE FUNCTION api.update_staff(username text, full_name text DEFAULT NULL, role auth.staff_role DEFAULT NULL, active boolean DEFAULT NULL)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF lower(username) = auth.current_username() AND (active IS FALSE OR role = 'OPERATOR') THEN
        RAISE EXCEPTION 'Không thể tự khóa hoặc tự hạ quyền tài khoản đang đăng nhập' USING ERRCODE = '42501';
    END IF;
    UPDATE auth.staff_user u SET
        full_name = COALESCE(update_staff.full_name, u.full_name),
        role      = COALESCE(update_staff.role, u.role),
        active    = COALESCE(update_staff.active, u.active)
    WHERE u.username = lower(update_staff.username);
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Không có tài khoản %', username USING ERRCODE = 'P0002';
    END IF;
    RETURN api.staff_users();
END $$;

CREATE OR REPLACE FUNCTION api.reset_staff_password(username text, password text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE auth.staff_user u SET password_hash = auth.hash_password(password) WHERE u.username = lower(reset_staff_password.username);
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Không có tài khoản %', username USING ERRCODE = 'P0002';
    END IF;
    RETURN json_build_object('username', lower(username), 'reset', true);
END $$;

-- =====================================================================
-- CẤP QUYỀN — nguyên tắc "tối thiểu": thu hồi hết rồi cấp đúng từng đối tượng
-- =====================================================================
REVOKE ALL ON ALL TABLES    IN SCHEMA indoor, net, iot, ops, auth, api FROM PUBLIC, web_anon, operator, gis_admin;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA net, iot, ops, indoor          FROM PUBLIC, web_anon, operator, gis_admin;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA indoor, net, iot, ops, auth, api FROM PUBLIC, web_anon, operator, gis_admin;
REVOKE ALL ON SCHEMA indoor, net, iot, ops, auth FROM PUBLIC;
GRANT USAGE ON SCHEMA api TO web_anon;            -- operator, gis_admin kế thừa
-- PostgREST ép tham số RPC theo tên kiểu (net.travel_mode, ops.vehicle_type, indoor.slot_status…) dưới role
-- của request → cần USAGE để tra tên. Không mở bảng: quyền bảng/hàm vẫn bị thu hồi ở trên.
GRANT USAGE ON SCHEMA net, ops, indoor TO web_anon;
GRANT USAGE ON SCHEMA auth TO gis_admin;           -- kiểu auth.staff_role của create_staff/update_staff

-- CÔNG KHAI (không đăng nhập)
GRANT SELECT ON api.slot_states, api.level_stats TO web_anon;
GRANT EXECUTE ON FUNCTION
    api.building_model, api.rank_slots, api.route, api.evacuation_route,
    api.check_in, api.my_session, api.cancel_my_reservation, api.confirm_my_parking, api.check_out, api.find_car,
    api.login
TO web_anon;

-- VẬN HÀNH (đăng nhập, role operator)
GRANT SELECT ON api.slot_occupancy, api.dashboard_kpi, api.sessions, api.vehicles,
                api.occupancy_hourly, api.zone_locks TO operator;
GRANT EXECUTE ON FUNCTION
    api.me, api.vehicle_entry, api.vehicle_exit, api.vehicle_exit_by_plate, api.sensor_update,
    api.confirm_parked, api.cancel_reservation, api.set_slot_status, api.lock_zone, api.release_zone,
    ops.calc_fee   -- view api.sessions gọi trực tiếp
TO operator;

-- QUẢN TRỊ (đăng nhập, role gis_admin)
GRANT SELECT ON api.lod_features TO gis_admin;
GRANT EXECUTE ON FUNCTION
    api.topology_report, api.staff_users, api.create_staff, api.update_staff, api.reset_staff_password,
    api.save_space_edits
TO gis_admin;
