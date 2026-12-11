-- =====================================================================
-- 05. API (PostgREST)  —  frontend chỉ làm việc với schema api
--   GET  /<view>               đọc dữ liệu (lọc bằng cú pháp PostgREST)
--   POST /rpc/<function>       gọi nghiệp vụ (tham số JSON theo tên)
-- Ba nhóm quyền (phân quyền chi tiết ở 06_security.sql):
--   CÔNG KHAI (web_anon)  : bản đồ, tìm chỗ, gửi xe bằng biển số, chỉ đường, sơ tán
--   VẬN HÀNH  (operator)  : dashboard, nhật ký vào/ra kèm thông tin chủ xe, cảm biến, barrier
--   QUẢN TRỊ  (gis_admin) : dữ liệu GIS, topology, tài khoản nhân viên
-- Hình dạng JSON của api.building_model() trùng với frontend/src/data/building.json
-- =====================================================================

-- Tiện ích chuyển hình học → mảng toạ độ JSON --------------------------------
CREATE OR REPLACE FUNCTION indoor.ring_json(p_geom geometry)
RETURNS json LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT json_agg(json_build_array(round(ST_X(dp.geom)::numeric, 2), round(ST_Y(dp.geom)::numeric, 2)) ORDER BY dp.path[1])
    FROM ST_DumpPoints(ST_ExteriorRing(p_geom)) dp
    WHERE dp.path[1] < ST_NPoints(ST_ExteriorRing(p_geom))
$$;

CREATE OR REPLACE FUNCTION indoor.xy_json(p_geom geometry)
RETURNS json LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT json_build_array(round(ST_X(p_geom)::numeric, 2), round(ST_Y(p_geom)::numeric, 2))
$$;

-- =====================================================================
-- VIEW
-- =====================================================================

-- [CÔNG KHAI] Trạng thái ô đỗ — KHÔNG kèm biển số (frontend poll định kỳ) -----
CREATE OR REPLACE VIEW api.slot_states AS
SELECT ps.slot_id AS id, ps.level_id AS level, ps.status, ps.slot_type AS type, ps.status_changed_at AS changed_at,
       d.status AS sensor_status
FROM indoor.parking_slot ps
LEFT JOIN iot.device d ON d.slot_id = ps.slot_id;

-- [VẬN HÀNH] Trạng thái ô + xe đang chiếm (biển số, loại khách) ---------------
CREATE OR REPLACE VIEW api.slot_occupancy AS
SELECT ps.slot_id AS id, ps.level_id AS level, ps.status, ps.slot_type AS type, ps.status_changed_at AS changed_at,
       d.status AS sensor_status, s.session_id, v.plate, v.owner_kind
FROM indoor.parking_slot ps
LEFT JOIN ops.parking_session s ON s.slot_id = ps.slot_id AND s.status IN ('RESERVED', 'PARKED')
LEFT JOIN ops.vehicle v ON v.vehicle_id = s.vehicle_id
LEFT JOIN iot.device d ON d.slot_id = ps.slot_id;

-- [CÔNG KHAI] Thống kê theo tầng ----------------------------------------------------------
CREATE OR REPLACE VIEW api.level_stats AS
SELECT l.level_id AS id, l.name, l.short_name, l.ordinal,
       count(ps.slot_id)                                        AS total,
       count(*) FILTER (WHERE ps.status = 'FREE')                AS free,
       count(*) FILTER (WHERE ps.status = 'RESERVED')            AS reserved,
       count(*) FILTER (WHERE ps.status = 'OCCUPIED')            AS occupied,
       count(*) FILTER (WHERE ps.status = 'BLOCKED')             AS blocked,
       count(*) FILTER (WHERE ps.status = 'FREE' AND ps.slot_type = 'EV')         AS free_ev,
       count(*) FILTER (WHERE ps.status = 'FREE' AND ps.slot_type = 'ACCESSIBLE') AS free_accessible,
       round(100.0 * count(*) FILTER (WHERE ps.status IN ('OCCUPIED', 'RESERVED')) / NULLIF(count(ps.slot_id), 0), 1) AS occupancy_pct
FROM indoor.level l
JOIN indoor.parking_slot ps ON ps.level_id = l.level_id
GROUP BY l.level_id
ORDER BY l.ordinal;

-- [VẬN HÀNH] KPI tổng quan cho Dashboard ---------------------------------------------------
CREATE OR REPLACE VIEW api.dashboard_kpi AS
SELECT
    (SELECT count(*) FROM indoor.parking_slot)                                   AS total_slots,
    (SELECT count(*) FROM indoor.parking_slot WHERE status = 'FREE')             AS free_slots,
    (SELECT count(*) FROM indoor.parking_slot WHERE status = 'OCCUPIED')         AS occupied_slots,
    (SELECT count(*) FROM indoor.parking_slot WHERE status = 'RESERVED')         AS reserved_slots,
    (SELECT count(*) FROM indoor.parking_slot WHERE status = 'BLOCKED')          AS blocked_slots,
    (SELECT count(*) FROM ops.parking_session WHERE entered_at >= date_trunc('day', now()))  AS entries_today,
    (SELECT count(*) FROM ops.parking_session WHERE exited_at  >= date_trunc('day', now()))  AS exits_today,
    (SELECT COALESCE(sum(fee_vnd), 0) FROM ops.parking_session WHERE exited_at >= date_trunc('day', now())) AS revenue_today_vnd,
    (SELECT count(*) FROM iot.device WHERE status <> 'ONLINE')                    AS devices_offline;

-- [VẬN HÀNH] Lượt vào/ra kèm thông tin chủ xe (dữ liệu cá nhân — chỉ nhân viên) ----
CREATE OR REPLACE VIEW api.sessions AS
SELECT s.session_id, s.vehicle_id, v.plate, v.rfid_tag, v.vehicle_type,
       v.owner_kind, v.owner_name, v.owner_phone, v.apartment_space_id, apt.name AS apartment_name,
       s.slot_id, ps.level_id, s.entry_gate, s.exit_gate, s.status,
       s.destination_space_id, sp.name AS destination_name,
       s.entered_at, s.reserved_at, s.reservation_expires_at, s.parked_at, s.left_slot_at, s.exited_at,
       COALESCE(s.fee_vnd, ops.calc_fee(v.vehicle_type, s.entered_at, now())) AS fee_vnd,
       s.allocation_strategy
FROM ops.parking_session s
JOIN ops.vehicle v USING (vehicle_id)
LEFT JOIN indoor.parking_slot ps ON ps.slot_id = s.slot_id
LEFT JOIN indoor.space sp ON sp.space_id = s.destination_space_id
LEFT JOIN indoor.space apt ON apt.space_id = v.apartment_space_id;

-- [VẬN HÀNH] Danh bạ phương tiện (cư dân + vãng lai)
CREATE OR REPLACE VIEW api.vehicles AS
SELECT v.vehicle_id, v.plate, v.vehicle_type, v.owner_kind, v.owner_name, v.owner_phone,
       v.apartment_space_id, apt.name AS apartment_name, v.rfid_tag, v.created_at, v.updated_at
FROM ops.vehicle v
LEFT JOIN indoor.space apt ON apt.space_id = v.apartment_space_id;

-- [VẬN HÀNH] Lấp đầy theo giờ (24h gần nhất) — dựng lại từ nhật ký trạng thái ------------------
CREATE OR REPLACE VIEW api.occupancy_hourly AS
WITH hours AS (
    SELECT generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') AS h
), last_state AS (
    SELECT h.h, ps.slot_id,
           COALESCE((SELECT l.new_status FROM ops.slot_status_log l
                     WHERE l.slot_id = ps.slot_id AND l.changed_at <= h.h + interval '59 minutes'
                     ORDER BY l.changed_at DESC LIMIT 1), ps.status) AS status
    FROM hours h CROSS JOIN indoor.parking_slot ps
)
SELECT h AS hour,
       round(100.0 * count(*) FILTER (WHERE status IN ('OCCUPIED', 'RESERVED')) / count(*), 1) AS occupancy_pct
FROM last_state GROUP BY h ORDER BY h;

-- [VẬN HÀNH]
CREATE OR REPLACE VIEW api.zone_locks AS
SELECT lock_id, level_id, reason, ST_AsGeoJSON(geom)::json AS geometry, locked_from, locked_until, released_at, created_by
FROM ops.zone_lock;

-- [QUẢN TRỊ] GeoJSON theo LOD (phục vụ QGIS / client GIS khác) ---------------------------------
CREATE OR REPLACE VIEW api.lod_features AS
SELECT lod, feature_id, feature_class, level_id, name, base_z, height_m,
       ST_AsGeoJSON(geom, 3)::json AS geometry
FROM indoor.v_lod_features;

-- =====================================================================
-- RPC
-- =====================================================================

-- [CÔNG KHAI] Toàn bộ mô hình không gian tĩnh (gọi 1 lần khi khởi động frontend) --
CREATE OR REPLACE FUNCTION api.building_model()
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
SELECT json_build_object(
    'building', (SELECT json_build_object(
        'id', b.building_id, 'code', b.code, 'name', b.name, 'address', b.address,
        'anchor', json_build_object('lon', ST_X(b.anchor_wgs84), 'lat', ST_Y(b.anchor_wgs84), 'rotationDeg', b.anchor_rotation_deg),
        'footprint', indoor.ring_json(b.footprint), 'podium', indoor.ring_json(b.podium_footprint),
        'height', b.height_m, 'srid', 0) FROM indoor.building b LIMIT 1),
    'levels', (SELECT json_agg(json_build_object(
        'id', l.level_id, 'name', l.name, 'shortName', l.short_name, 'ordinal', l.ordinal,
        'elevation', l.elevation_m, 'height', l.height_m, 'kind', l.kind, 'floorplan', l.floorplan_uri) ORDER BY l.ordinal)
        FROM indoor.level l),
    'spaces', (SELECT json_agg(json_build_object(
        'id', s.space_id, 'level', s.level_id, 'class', s.space_class, 'name', s.name,
        'polygon', indoor.ring_json(s.geom), 'height', s.height_m, 'area', round(s.area_m2::numeric, 2), 'props', s.properties))
        FROM indoor.space s),
    'slots', (SELECT json_agg(json_build_object(
        'id', ps.slot_id, 'code', ps.slot_id, 'level', ps.level_id, 'zone', ps.zone, 'number', ps.slot_number,
        'type', ps.slot_type, 'status', ps.status, 'center', indoor.xy_json(ps.center),
        'polygon', indoor.ring_json(sp.geom), 'width', ps.width_m, 'depth', ps.depth_m, 'heading', ps.heading_deg,
        'nodeId', ps.node_id, 'sensorId', d.device_id) ORDER BY ps.slot_id)
        FROM indoor.parking_slot ps JOIN indoor.space sp USING (space_id) LEFT JOIN iot.device d ON d.slot_id = ps.slot_id),
    'nodes', (SELECT json_agg(json_build_object(
        'id', n.node_id, 'code', n.code, 'level', n.level_id, 'x', round(ST_X(n.geom)::numeric, 2),
        'y', round(ST_Y(n.geom)::numeric, 2), 'z', round(ST_Z(n.geom)::numeric, 2),
        'type', n.node_type, 'spaceId', n.space_id, 'label', n.label) ORDER BY n.node_id)
        FROM net.node n),
    'edges', (SELECT json_agg(json_build_object(
        'id', e.edge_id, 'from', e.source, 'to', e.target, 'type', e.edge_type, 'modes', e.allowed_modes,
        'length', round(e.length_m::numeric, 2), 'dz', round(e.dz_m::numeric, 2), 'closed', e.is_closed) ORDER BY e.edge_id)
        FROM net.edge e),
    'devices', (SELECT json_agg(json_build_object(
        'id', d.device_id, 'type', d.device_type, 'level', d.level_id, 'slotId', d.slot_id, 'status', d.status,
        'position', json_build_array(round(ST_X(d.geom)::numeric, 2), round(ST_Y(d.geom)::numeric, 2), round(ST_Z(d.geom)::numeric, 2))))
        FROM iot.device d),
    'lod', (SELECT json_agg(json_build_object(
        'level', a.lod, 'uri', a.uri, 'minDistance', a.min_distance_m, 'maxDistance', a.max_distance_m, 'description', a.description) ORDER BY a.lod)
        FROM indoor.model_asset a)
)
$$;

-- =====================================================================
-- RPC CÔNG KHAI — người dân / khách, KHÔNG cần đăng nhập (role web_anon)
-- Mọi RPC là SECURITY DEFINER: web_anon không có quyền trực tiếp trên bảng,
-- chỉ được làm đúng những gì hàm cho phép.
-- =====================================================================

-- Gợi ý ô trống (không giữ chỗ)
CREATE OR REPLACE FUNCTION api.rank_slots(
    gate text, vehicle_type ops.vehicle_type DEFAULT 'CAR', destination text DEFAULT NULL,
    preferred_level text DEFAULT NULL, max_results integer DEFAULT 10)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT COALESCE(json_agg(row_to_json(r)), '[]'::json)
    FROM ops.rank_free_slots(gate, vehicle_type, destination, preferred_level, LEAST(max_results, 50)) r
$$;

-- Thông tin phiên cho NGƯỜI GỬI XE (không có SĐT/họ tên — chỉ những gì họ cần)
CREATE OR REPLACE FUNCTION api.public_session_json(p_session_id bigint)
RETURNS json LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT json_build_object(
        'session_id', s.session_id, 'plate', v.plate, 'vehicle_type', v.vehicle_type, 'owner_kind', v.owner_kind,
        'slot_id', s.slot_id, 'level_id', ps.level_id, 'entry_gate', s.entry_gate, 'exit_gate', s.exit_gate,
        'status', s.status, 'destination_space_id', s.destination_space_id, 'destination_name', sp.name,
        'entered_at', s.entered_at, 'reserved_at', s.reserved_at, 'reservation_expires_at', s.reservation_expires_at,
        'parked_at', s.parked_at, 'exited_at', s.exited_at, 'ticket_code', s.ticket_code,
        'fee_vnd', COALESCE(s.fee_vnd, ops.calc_fee(v.vehicle_type, s.entered_at, now())))
    FROM ops.parking_session s
    JOIN ops.vehicle v USING (vehicle_id)
    LEFT JOIN indoor.parking_slot ps ON ps.slot_id = s.slot_id
    LEFT JOIN indoor.space sp ON sp.space_id = s.destination_space_id
    WHERE s.session_id = p_session_id
$$;

-- GỬI XE: khách vãng lai chỉ cần biển số; cư dân thêm họ tên, SĐT, căn hộ
CREATE OR REPLACE FUNCTION api.check_in(
    plate text, gate text,
    vehicle_type ops.vehicle_type DEFAULT 'CAR',
    owner_kind ops.owner_kind DEFAULT 'VISITOR',
    owner_name text DEFAULT NULL, owner_phone text DEFAULT NULL, apartment text DEFAULT NULL,
    destination text DEFAULT NULL, slot_id text DEFAULT NULL, hold_minutes integer DEFAULT 15)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.public_session_json(ops.check_in(plate, gate, vehicle_type, owner_kind, owner_name, owner_phone,
                                                 apartment, destination, slot_id, LEAST(GREATEST(hold_minutes, 5), 30)))
$$;

-- Phiên của tôi (biển số + mã vé)
CREATE OR REPLACE FUNCTION api.my_session(plate text, ticket text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.public_session_json(ops.session_by_ticket(plate, ticket))
$$;

CREATE OR REPLACE FUNCTION api.cancel_my_reservation(plate text, ticket text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_session bigint := ops.session_by_ticket(plate, ticket);
BEGIN
    PERFORM ops.cancel_reservation(v_session);
    RETURN api.public_session_json(v_session);
END $$;

-- Người lái xác nhận đã vào ô (khi cảm biến chưa kịp báo)
CREATE OR REPLACE FUNCTION api.confirm_my_parking(plate text, ticket text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_session bigint := ops.session_by_ticket(plate, ticket);
    v_slot    text;
BEGIN
    SELECT s.slot_id INTO v_slot FROM ops.parking_session s WHERE s.session_id = v_session;
    PERFORM ops.confirm_parked(v_slot, 'APP');
    RETURN api.public_session_json(v_session);
END $$;

-- Lấy xe ra (tự phục vụ tại cổng): biển số + mã vé
CREATE OR REPLACE FUNCTION api.check_out(plate text, ticket text, gate text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.public_session_json(ops.complete_session(ops.session_by_ticket(plate, ticket), gate))
$$;

-- Tìm xe theo biển số: chỉ trả VỊ TRÍ, không trả mã vé hay thông tin chủ xe
CREATE OR REPLACE FUNCTION api.find_car(plate text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT json_build_object('plate', v.plate, 'slot_id', s.slot_id, 'level_id', ps.level_id,
                             'status', s.status, 'entered_at', s.entered_at)
    FROM ops.parking_session s
    JOIN ops.vehicle v USING (vehicle_id)
    JOIN indoor.parking_slot ps ON ps.slot_id = s.slot_id
    WHERE s.session_id = ops.active_session_of_plate(find_car.plate)   -- tham số, không phải cột v.plate
$$;

-- Tìm đường: from_node → node gần nhất trong to_nodes
CREATE OR REPLACE FUNCTION api.route(from_node bigint, to_nodes bigint[], mode net.travel_mode DEFAULT 'WALKING')
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH p AS (SELECT * FROM net.shortest_path(from_node, to_nodes, mode))
    SELECT CASE WHEN count(*) = 0 THEN NULL ELSE json_build_object(
        'mode', mode,
        'from', from_node,
        'to', (SELECT p2.node_id FROM p p2 ORDER BY p2.seq DESC LIMIT 1),
        'total_cost_s', round(max(p.agg_cost)::numeric, 1),
        'length_m', round(COALESCE(sum(e.length_m), 0)::numeric, 1),
        'path', json_agg(json_build_object('seq', p.seq, 'node', p.node_id, 'edge', p.edge_id,
                                           'cost', round(p.cost::numeric, 2), 'agg_cost', round(p.agg_cost::numeric, 2)) ORDER BY p.seq),
        'geometry', ST_AsGeoJSON(ST_MakeLine(n.geom ORDER BY p.seq), 2)::json
    ) END
    FROM p
    JOIN net.node n ON n.node_id = p.node_id
    LEFT JOIN net.edge e ON e.edge_id = p.edge_id
$$;

-- Sơ tán: tới lối thoát gần nhất, không dùng thang máy
CREATE OR REPLACE FUNCTION api.evacuation_route(from_node bigint)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.route(from_node, (SELECT array_agg(node_id) FROM net.node WHERE node_type = 'EXIT'), 'EVACUATION')
$$;

-- =====================================================================
-- RPC BỘ PHẬN QUẢN LÝ — cần đăng nhập (role operator; gis_admin kế thừa)
-- =====================================================================

CREATE OR REPLACE FUNCTION api.session_json(p_session_id bigint)
RETURNS json LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT row_to_json(s) FROM api.sessions s WHERE s.session_id = p_session_id
$$;

-- Cổng vào đọc thẻ RFID cư dân (thiết bị)
CREATE OR REPLACE FUNCTION api.vehicle_entry(rfid_tag text, gate text, destination text DEFAULT NULL, preferred_level text DEFAULT NULL)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.session_json(ops.vehicle_entry(rfid_tag, gate, destination, preferred_level))
$$;

-- Cổng ra: theo thẻ RFID hoặc biển số (nhân viên mở barrier thủ công)
CREATE OR REPLACE FUNCTION api.vehicle_exit(rfid_tag text, gate text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.session_json(ops.vehicle_exit(rfid_tag, gate))
$$;

CREATE OR REPLACE FUNCTION api.vehicle_exit_by_plate(plate text, gate text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT api.session_json(ops.vehicle_exit_by_plate(plate, gate))
$$;

CREATE OR REPLACE FUNCTION api.sensor_update(device_id text, occupied boolean, distance_cm real DEFAULT NULL)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT json_build_object('device_id', device_id, 'slot_status', iot.ingest_sensor(device_id, occupied, distance_cm))
$$;

CREATE OR REPLACE FUNCTION api.confirm_parked(slot_id text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT json_build_object('slot_id', slot_id, 'status', ops.confirm_parked(slot_id, 'OPERATOR'))
$$;

CREATE OR REPLACE FUNCTION api.cancel_reservation(session_id bigint)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM ops.cancel_reservation(session_id);
    RETURN api.session_json(session_id);
END $$;

CREATE OR REPLACE FUNCTION api.set_slot_status(slot_id text, status indoor.slot_status)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM ops.set_slot_status(slot_id, status);
    RETURN json_build_object('slot_id', slot_id, 'status', status);
END $$;

CREATE OR REPLACE FUNCTION api.lock_zone(level_id text, polygon_wkt text, reason text)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT json_build_object('lock_id', ops.lock_zone(level_id, polygon_wkt, reason))
$$;

CREATE OR REPLACE FUNCTION api.release_zone(lock_id bigint)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM ops.release_zone(lock_id);
    RETURN json_build_object('lock_id', lock_id, 'released', true);
END $$;

-- =====================================================================
-- RPC QUẢN TRỊ HỆ THỐNG (role gis_admin)
-- =====================================================================
CREATE OR REPLACE FUNCTION api.topology_report()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT net.topology_report() $$;

-- Lưu chỉnh sửa từ màn hình "Quản lý dữ liệu tòa nhà": đổi tên không gian + xóa thực thể, một giao dịch.
--   edits     : [{"space_id": "...", "name": "..."}]
--   deletions : mã không gian / ô đỗ cần xóa (ô đỗ xóa trước, rồi không gian của nó)
CREATE OR REPLACE FUNCTION api.save_space_edits(edits json DEFAULT '[]', deletions text[] DEFAULT '{}')
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    e json;
    d text;
    n_upd integer := 0;
    n_del integer := 0;
BEGIN
    FOR e IN SELECT * FROM json_array_elements(COALESCE(edits, '[]')) LOOP
        IF nullif(trim(e->>'name'), '') IS NULL THEN
            RAISE EXCEPTION 'Tên không gian % không được để trống', e->>'space_id' USING ERRCODE = '22023';
        END IF;
        UPDATE indoor.space SET name = trim(e->>'name') WHERE space_id = e->>'space_id';
        IF NOT FOUND THEN RAISE EXCEPTION 'Không có không gian %', e->>'space_id' USING ERRCODE = 'P0002'; END IF;
        n_upd := n_upd + 1;
    END LOOP;

    FOREACH d IN ARRAY COALESCE(deletions, '{}') LOOP
        BEGIN
            DELETE FROM indoor.parking_slot WHERE slot_id = d;
            DELETE FROM indoor.space WHERE space_id = d;
            IF NOT FOUND THEN RAISE EXCEPTION 'Không có thực thể %', d USING ERRCODE = 'P0002'; END IF;
        EXCEPTION WHEN foreign_key_violation THEN
            RAISE EXCEPTION 'Không xóa được %: đã có lịch sử gửi xe. Hãy khóa ô (BLOCKED) thay vì xóa.', d USING ERRCODE = '23503';
        END;
        n_del := n_del + 1;
    END LOOP;

    IF n_del > 0 THEN PERFORM net.refresh_slot_travel_cost(); END IF;
    RETURN json_build_object('updated', n_upd, 'deleted', n_del);
END $$;
