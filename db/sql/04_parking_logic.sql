-- =====================================================================
-- 04. NGHIỆP VỤ BÃI XE — vòng đời ô đỗ  FREE → RESERVED → OCCUPIED → FREE
-- ---------------------------------------------------------------------
--  Bước 1  Xe vào:   ops.vehicle_entry()      (RFID → nhận diện xe, mở barrier)
--  Bước 2–3 Cấp chỗ: ops.allocate_slot()      (chọn ô tối ưu + khóa dòng, FREE→RESERVED)
--  Bước 4–5 Chỉ đường: api.route_* (05_api.sql)
--  Bước 6  Đỗ xong:  iot.ingest_sensor() → ops.confirm_parked()   (RESERVED→OCCUPIED)
--  Bước 7  Xe ra:    ops.vehicle_exit()       (tính phí, hoàn tất phiên)
--  Bước 8  Trả chỗ:  ops.slot_vacated() / vehicle_exit()          (OCCUPIED→FREE)
--
-- Chống cấp trùng khi nhiều xe vào cùng lúc: SELECT … FOR UPDATE SKIP LOCKED
-- + chỉ mục unique "một phiên hoạt động / ô".
-- =====================================================================

-- Ghi ngữ cảnh thay đổi để trigger log biết nguồn ------------------------
CREATE OR REPLACE FUNCTION ops.set_change_context(p_source text, p_session_id bigint DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
    SELECT set_config('ops.change_source', p_source, true),
           set_config('ops.session_id', COALESCE(p_session_id::text, ''), true);
$$;

-- Thứ tự ưu tiên loại ô theo loại xe --------------------------------------
CREATE OR REPLACE FUNCTION ops.compatible_slot_types(p_vehicle_type ops.vehicle_type)
RETURNS indoor.slot_type[] LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE p_vehicle_type
        WHEN 'EV'         THEN ARRAY['EV', 'STANDARD', 'WIDE']::indoor.slot_type[]
        WHEN 'ACCESSIBLE' THEN ARRAY['ACCESSIBLE', 'STANDARD']::indoor.slot_type[]
        WHEN 'SUV'        THEN ARRAY['WIDE', 'STANDARD']::indoor.slot_type[]
        ELSE                   ARRAY['STANDARD', 'WIDE']::indoor.slot_type[]
    END
$$;

-- Tính phí -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.calc_fee(p_vehicle_type ops.vehicle_type, p_from timestamptz, p_to timestamptz)
-- SECURITY DEFINER: view api.sessions gọi hàm này với role operator (không có quyền đọc ops.tariff)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT CASE
        WHEN mins <= t.free_minutes THEN 0
        ELSE t.first_block_vnd + (ceil(mins / t.block_minutes)::integer - 1) * t.next_block_vnd
    END
    FROM ops.tariff t,
         LATERAL (SELECT ceil(extract(epoch FROM (p_to - p_from)) / 60.0) AS mins) m
    WHERE t.vehicle_type = p_vehicle_type
$$;

-- Node đại diện của một không gian đích (phòng/căn) -------------------------
CREATE OR REPLACE FUNCTION net.node_of_space(p_space_id text)
RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT node_id FROM net.node
    WHERE space_id = p_space_id
    ORDER BY CASE node_type WHEN 'ROOM' THEN 0 WHEN 'SLOT' THEN 0 WHEN 'LOBBY' THEN 1 ELSE 2 END
    LIMIT 1
$$;

-- Xếp hạng ô trống (KHÔNG giữ chỗ) — dùng cho danh sách gợi ý --------------
--   score (giây) = thời gian lái từ cổng
--                + thời gian đi bộ từ ô tới điểm đến (nếu có)
--                + phạt khi loại ô không phải ưu tiên số 1 (60 s / bậc)
--                + phạt khi khác tầng ưu tiên (120 s)
CREATE OR REPLACE FUNCTION ops.rank_free_slots(
    p_gate_code            text,
    p_vehicle_type         ops.vehicle_type DEFAULT 'CAR',
    p_destination_space_id text DEFAULT NULL,
    p_preferred_level      text DEFAULT NULL,
    p_limit                integer DEFAULT 10)
RETURNS TABLE (slot_id text, level_id text, zone text, slot_type indoor.slot_type,
               drive_cost_s double precision, walk_cost_s double precision, score double precision)
LANGUAGE plpgsql AS $$   -- VOLATILE: Dijkstra dùng bảng tạm
DECLARE
    v_gate  bigint;
    v_dest  bigint;
    v_types indoor.slot_type[] := ops.compatible_slot_types(p_vehicle_type);
BEGIN
    SELECT n.node_id INTO v_gate FROM net.node n WHERE n.code = p_gate_code AND n.node_type = 'GATE';
    IF v_gate IS NULL THEN
        RAISE EXCEPTION 'Không tìm thấy cổng %', p_gate_code USING ERRCODE = 'P0002';
    END IF;
    v_dest := net.node_of_space(p_destination_space_id);

    RETURN QUERY
    WITH walk AS (
        SELECT w.node_id, w.agg_cost FROM net.travel_costs_from(v_dest, 'WALKING') w WHERE v_dest IS NOT NULL
    )
    SELECT ps.slot_id, ps.level_id, ps.zone, ps.slot_type,
           c.drive_cost_s,
           w.agg_cost,
           c.drive_cost_s
             + COALESCE(w.agg_cost, 0)
             + 60 * (array_position(v_types, ps.slot_type) - 1)
             + CASE WHEN p_preferred_level IS NOT NULL AND ps.level_id <> p_preferred_level THEN 120 ELSE 0 END
    FROM indoor.parking_slot ps
    JOIN net.slot_travel_cost c ON c.slot_id = ps.slot_id AND c.gate_node_id = v_gate
    LEFT JOIN walk w ON w.node_id = ps.node_id
    WHERE ps.status = 'FREE'
      AND ps.slot_type = ANY (v_types)
      AND (v_dest IS NULL OR w.agg_cost IS NOT NULL)
    ORDER BY 7
    LIMIT p_limit;
END $$;

-- Hết hạn giữ chỗ -----------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.expire_reservations()
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    v_row record;
    v_n integer := 0;
BEGIN
    FOR v_row IN
        SELECT s.session_id, s.slot_id FROM ops.parking_session s
        WHERE s.status = 'RESERVED' AND s.reservation_expires_at < now()
        FOR UPDATE SKIP LOCKED
    LOOP
        PERFORM ops.set_change_context('EXPIRY', v_row.session_id);
        UPDATE ops.parking_session SET status = 'EXPIRED' WHERE session_id = v_row.session_id;
        UPDATE indoor.parking_slot SET status = 'FREE' WHERE slot_id = v_row.slot_id AND status = 'RESERVED';
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END $$;

-- Mã vé 6 ký tự (bỏ các ký tự dễ nhầm 0/O, 1/I) — người gửi xe dùng mã này
-- cùng biển số để xem / hủy / lấy xe, thay cho việc đăng nhập.
CREATE OR REPLACE FUNCTION ops.gen_ticket()
RETURNS text LANGUAGE sql VOLATILE AS $$
    SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 32) + 1, 1), '' ORDER BY i)
    FROM gen_random_bytes(6) b, generate_series(0, 5) i
$$;

-- BƯỚC 2–3: cấp chỗ + giữ chỗ (FREE → RESERVED) -----------------------------
CREATE OR REPLACE FUNCTION ops.allocate_slot(
    p_vehicle_id           text,
    p_gate_code            text,
    p_destination_space_id text DEFAULT NULL,
    p_preferred_level      text DEFAULT NULL,
    p_slot_id              text DEFAULT NULL,      -- người dùng tự chọn ô cụ thể
    p_hold_minutes         integer DEFAULT 15)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_vehicle ops.vehicle%ROWTYPE;
    v_slot    text;
    v_session bigint;
BEGIN
    PERFORM ops.expire_reservations();

    SELECT * INTO v_vehicle FROM ops.vehicle WHERE vehicle_id = p_vehicle_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Xe % chưa đăng ký', p_vehicle_id USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM ops.parking_session WHERE vehicle_id = p_vehicle_id AND status IN ('RESERVED', 'PARKED')) THEN
        RAISE EXCEPTION 'Xe % đang có phiên gửi xe hoạt động', v_vehicle.plate USING ERRCODE = '23505';
    END IF;

    IF p_slot_id IS NOT NULL THEN
        SELECT ps.slot_id INTO v_slot FROM indoor.parking_slot ps
        WHERE ps.slot_id = p_slot_id AND ps.status = 'FREE'
        FOR UPDATE SKIP LOCKED;
        IF v_slot IS NULL THEN
            RAISE EXCEPTION 'Ô % không còn trống', p_slot_id USING ERRCODE = '40001';
        END IF;
    ELSE
        -- Khóa ô tốt nhất còn trống; ô đang bị transaction khác khóa sẽ bị bỏ qua
        SELECT ps.slot_id INTO v_slot
        FROM indoor.parking_slot ps
        JOIN ops.rank_free_slots(p_gate_code, v_vehicle.vehicle_type, p_destination_space_id, p_preferred_level, 50) r
             ON r.slot_id = ps.slot_id
        WHERE ps.status = 'FREE'
        ORDER BY r.score
        LIMIT 1
        FOR UPDATE OF ps SKIP LOCKED;
        IF v_slot IS NULL THEN
            RAISE EXCEPTION 'Bãi đã hết chỗ phù hợp cho xe %', v_vehicle.plate USING ERRCODE = 'P0001';
        END IF;
    END IF;

    INSERT INTO ops.parking_session (vehicle_id, slot_id, entry_gate, destination_space_id, status,
                                     reserved_at, reservation_expires_at, ticket_code, allocation_strategy)
    VALUES (p_vehicle_id, v_slot, p_gate_code, p_destination_space_id, 'RESERVED',
            now(), now() + make_interval(mins => p_hold_minutes), ops.gen_ticket(),
            CASE WHEN p_slot_id IS NOT NULL THEN 'USER_PICK'
                 WHEN p_destination_space_id IS NOT NULL THEN 'NEAREST_TO_DESTINATION'
                 ELSE 'NEAREST_TO_GATE' END)
    RETURNING session_id INTO v_session;

    PERFORM ops.set_change_context('ALLOCATOR', v_session);
    UPDATE indoor.parking_slot SET status = 'RESERVED' WHERE slot_id = v_slot;
    RETURN v_session;
END $$;

-- BƯỚC 1: xe vào cổng (RFID) — nhận diện xe rồi cấp chỗ ---------------------
CREATE OR REPLACE FUNCTION ops.vehicle_entry(
    p_rfid_tag             text,
    p_gate_code            text,
    p_destination_space_id text DEFAULT NULL,
    p_preferred_level      text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_vehicle text;
BEGIN
    SELECT vehicle_id INTO v_vehicle FROM ops.vehicle WHERE rfid_tag = p_rfid_tag;
    IF v_vehicle IS NULL THEN
        -- Khách vãng lai: tạo hồ sơ tạm theo thẻ
        INSERT INTO ops.vehicle (vehicle_id, rfid_tag, plate, vehicle_type, owner_kind)
        VALUES ('GUEST_' || p_rfid_tag, p_rfid_tag, 'TẠM-' || p_rfid_tag, 'CAR', 'VISITOR')
        RETURNING vehicle_id INTO v_vehicle;
    END IF;
    RETURN ops.allocate_slot(v_vehicle, p_gate_code, p_destination_space_id, p_preferred_level);
END $$;

-- BƯỚC 6: cảm biến xác nhận xe đã vào ô (RESERVED → OCCUPIED) ----------------
CREATE OR REPLACE FUNCTION ops.confirm_parked(p_slot_id text, p_source text DEFAULT 'SENSOR')
RETURNS indoor.slot_status LANGUAGE plpgsql AS $$
DECLARE
    v_status  indoor.slot_status;
    v_session bigint;
BEGIN
    SELECT status INTO v_status FROM indoor.parking_slot WHERE slot_id = p_slot_id FOR UPDATE;
    IF v_status IS NULL THEN
        RAISE EXCEPTION 'Không có ô %', p_slot_id USING ERRCODE = 'P0002';
    END IF;

    SELECT session_id INTO v_session FROM ops.parking_session
    WHERE slot_id = p_slot_id AND status = 'RESERVED';

    IF v_status = 'RESERVED' AND v_session IS NOT NULL THEN
        UPDATE ops.parking_session SET status = 'PARKED', parked_at = now() WHERE session_id = v_session;
        PERFORM ops.set_change_context(p_source, v_session);
        UPDATE indoor.parking_slot SET status = 'OCCUPIED' WHERE slot_id = p_slot_id;
    ELSIF v_status = 'FREE' THEN
        -- Xe đỗ không qua hệ thống cấp chỗ → vẫn ghi nhận chiếm chỗ
        PERFORM ops.set_change_context(p_source || '_UNPLANNED');
        UPDATE indoor.parking_slot SET status = 'OCCUPIED' WHERE slot_id = p_slot_id;
    END IF;
    RETURN (SELECT status FROM indoor.parking_slot WHERE slot_id = p_slot_id);
END $$;

-- BƯỚC 8: cảm biến báo xe rời ô (OCCUPIED → FREE) ----------------------------
CREATE OR REPLACE FUNCTION ops.slot_vacated(p_slot_id text, p_source text DEFAULT 'SENSOR')
RETURNS indoor.slot_status LANGUAGE plpgsql AS $$
DECLARE
    v_session bigint;
BEGIN
    PERFORM 1 FROM indoor.parking_slot WHERE slot_id = p_slot_id AND status = 'OCCUPIED' FOR UPDATE;
    IF FOUND THEN
        SELECT session_id INTO v_session FROM ops.parking_session WHERE slot_id = p_slot_id AND status = 'PARKED';
        UPDATE ops.parking_session SET left_slot_at = now() WHERE session_id = v_session;
        PERFORM ops.set_change_context(p_source, v_session);
        UPDATE indoor.parking_slot SET status = 'FREE' WHERE slot_id = p_slot_id;
    END IF;
    RETURN (SELECT status FROM indoor.parking_slot WHERE slot_id = p_slot_id);
END $$;

-- Thu nhận dữ liệu cảm biến (IoT gateway gọi qua MQTT→HTTP) -----------------
CREATE OR REPLACE FUNCTION iot.ingest_sensor(p_device_id text, p_occupied boolean, p_distance_cm real DEFAULT NULL)
RETURNS indoor.slot_status LANGUAGE plpgsql AS $$
DECLARE
    v_slot text;
BEGIN
    UPDATE iot.device SET last_seen_at = now(), status = 'ONLINE'
    WHERE device_id = p_device_id RETURNING slot_id INTO v_slot;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Thiết bị % không tồn tại', p_device_id USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO iot.sensor_event (device_id, slot_id, occupied, distance_cm) VALUES (p_device_id, v_slot, p_occupied, p_distance_cm);
    IF v_slot IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN CASE WHEN p_occupied THEN ops.confirm_parked(v_slot) ELSE ops.slot_vacated(v_slot) END;
END $$;

-- BƯỚC 7: xe ra cổng — tính phí, hoàn tất phiên, trả chỗ nếu còn giữ ---------
CREATE OR REPLACE FUNCTION ops.complete_session(p_session_id bigint, p_gate_code text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_session ops.parking_session%ROWTYPE;
    v_type    ops.vehicle_type;
BEGIN
    SELECT * INTO v_session FROM ops.parking_session
    WHERE session_id = p_session_id AND status IN ('RESERVED', 'PARKED') FOR UPDATE;
    IF v_session.session_id IS NULL THEN
        RAISE EXCEPTION 'Phiên gửi xe không còn hoạt động' USING ERRCODE = 'P0002';
    END IF;
    SELECT vehicle_type INTO v_type FROM ops.vehicle WHERE vehicle_id = v_session.vehicle_id;

    UPDATE ops.parking_session
    SET status = 'COMPLETED', exited_at = now(), exit_gate = p_gate_code,
        fee_vnd = ops.calc_fee(v_type, entered_at, now())
    WHERE session_id = p_session_id;

    PERFORM ops.set_change_context('EXIT', p_session_id);
    UPDATE indoor.parking_slot SET status = 'FREE'
    WHERE slot_id = v_session.slot_id AND status IN ('RESERVED', 'OCCUPIED');
    RETURN p_session_id;
END $$;

-- Phiên đang hoạt động của một biển số (NULL nếu không có)
CREATE OR REPLACE FUNCTION ops.active_session_of_plate(p_plate text)
RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT s.session_id FROM ops.parking_session s JOIN ops.vehicle v USING (vehicle_id)
    WHERE v.plate_key = ops.plate_key(p_plate) AND s.status IN ('RESERVED', 'PARKED')
$$;

-- Cổng ra đọc thẻ RFID (thiết bị / nhân viên)
CREATE OR REPLACE FUNCTION ops.vehicle_exit(p_rfid_tag text, p_gate_code text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_session bigint;
BEGIN
    SELECT s.session_id INTO v_session
    FROM ops.parking_session s JOIN ops.vehicle v USING (vehicle_id)
    WHERE v.rfid_tag = p_rfid_tag AND s.status IN ('RESERVED', 'PARKED');
    IF v_session IS NULL THEN
        RAISE EXCEPTION 'Không có phiên gửi xe hoạt động cho thẻ %', p_rfid_tag USING ERRCODE = 'P0002';
    END IF;
    RETURN ops.complete_session(v_session, p_gate_code);
END $$;

-- Cổng ra đọc biển số (camera ANPR / nhân viên) — dùng được cho cả khách vãng lai
CREATE OR REPLACE FUNCTION ops.vehicle_exit_by_plate(p_plate text, p_gate_code text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_session bigint := ops.active_session_of_plate(p_plate);
BEGIN
    IF v_session IS NULL THEN
        RAISE EXCEPTION 'Không có phiên gửi xe hoạt động cho biển số %', p_plate USING ERRCODE = 'P0002';
    END IF;
    RETURN ops.complete_session(v_session, p_gate_code);
END $$;

-- Hủy giữ chỗ chủ động ------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.cancel_reservation(p_session_id bigint)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_slot text;
BEGIN
    UPDATE ops.parking_session SET status = 'CANCELLED'
    WHERE session_id = p_session_id AND status = 'RESERVED' RETURNING slot_id INTO v_slot;
    IF v_slot IS NOT NULL THEN
        PERFORM ops.set_change_context('USER_CANCEL', p_session_id);
        UPDATE indoor.parking_slot SET status = 'FREE' WHERE slot_id = v_slot AND status = 'RESERVED';
    END IF;
END $$;

-- Điều hành viên đổi trạng thái thủ công -----------------------------------
CREATE OR REPLACE FUNCTION ops.set_slot_status(p_slot_id text, p_status indoor.slot_status)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM ops.set_change_context('OPERATOR');
    UPDATE indoor.parking_slot SET status = p_status WHERE slot_id = p_slot_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Không có ô %', p_slot_id USING ERRCODE = 'P0002';
    END IF;
END $$;

-- Khóa / mở khu vực: chặn ô trống + đóng cạnh mạng đi qua vùng ------------
CREATE OR REPLACE FUNCTION ops.lock_zone(p_level_id text, p_polygon_wkt text, p_reason text, p_until timestamptz DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_lock bigint;
    v_geom geometry := ST_SetSRID(ST_GeomFromText(p_polygon_wkt), 0);
BEGIN
    INSERT INTO ops.zone_lock (level_id, reason, geom, locked_until)
    VALUES (p_level_id, p_reason, ST_Force2D(v_geom), p_until) RETURNING lock_id INTO v_lock;

    PERFORM ops.set_change_context('LOCK');
    UPDATE indoor.parking_slot SET status = 'BLOCKED'
    WHERE level_id = p_level_id AND status = 'FREE' AND ST_Intersects(ST_Force2D(center), v_geom);

    UPDATE net.edge e SET is_closed = true
    FROM net.node a
    WHERE a.node_id = e.source AND a.level_id = p_level_id
      AND e.edge_type IN ('AISLE', 'SLOT_ACCESS', 'LANE')
      AND ST_Intersects(ST_Force2D(e.geom), v_geom);

    PERFORM net.refresh_slot_travel_cost();
    RETURN v_lock;
END $$;

CREATE OR REPLACE FUNCTION ops.release_zone(p_lock_id bigint)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_lock ops.zone_lock%ROWTYPE;
BEGIN
    UPDATE ops.zone_lock SET released_at = now() WHERE lock_id = p_lock_id AND released_at IS NULL
    RETURNING * INTO v_lock;
    IF v_lock.lock_id IS NULL THEN
        RETURN;
    END IF;

    PERFORM ops.set_change_context('UNLOCK');
    UPDATE indoor.parking_slot ps SET status = 'FREE'
    WHERE ps.level_id = v_lock.level_id AND ps.status = 'BLOCKED'
      AND ST_Intersects(ST_Force2D(ps.center), v_lock.geom)
      AND NOT EXISTS (SELECT 1 FROM ops.zone_lock z WHERE z.released_at IS NULL AND z.lock_id <> p_lock_id
                      AND ST_Intersects(ST_Force2D(ps.center), z.geom));

    UPDATE net.edge e SET is_closed = false
    FROM net.node a
    WHERE a.node_id = e.source AND a.level_id = v_lock.level_id AND e.is_closed
      AND ST_Intersects(ST_Force2D(e.geom), v_lock.geom)
      AND NOT EXISTS (SELECT 1 FROM ops.zone_lock z WHERE z.released_at IS NULL AND z.lock_id <> p_lock_id
                      AND ST_Intersects(ST_Force2D(e.geom), z.geom));

    PERFORM net.refresh_slot_travel_cost();
END $$;

-- =====================================================================
-- GỬI XE KHÔNG CẦN ĐĂNG NHẬP (người dân / khách)
--   Khách vãng lai: chỉ biển số.  Cư dân: biển số + họ tên + SĐT + căn hộ.
--   Kết quả kèm MÃ VÉ; các thao tác sau (xem, hủy, xác nhận đỗ, lấy xe)
--   yêu cầu đúng cặp biển số + mã vé.
-- =====================================================================
CREATE OR REPLACE FUNCTION ops.check_in(
    p_plate          text,
    p_gate_code      text,
    p_vehicle_type   ops.vehicle_type DEFAULT 'CAR',
    p_owner_kind     ops.owner_kind DEFAULT 'VISITOR',
    p_owner_name     text DEFAULT NULL,
    p_owner_phone    text DEFAULT NULL,
    p_apartment      text DEFAULT NULL,
    p_destination    text DEFAULT NULL,
    p_slot_id        text DEFAULT NULL,
    p_hold_minutes   integer DEFAULT 15)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
    v_key     text := ops.plate_key(p_plate);
    v_vehicle ops.vehicle%ROWTYPE;
BEGIN
    IF length(v_key) NOT BETWEEN 5 AND 12 THEN
        RAISE EXCEPTION 'Biển số "%" không hợp lệ', p_plate USING ERRCODE = '22023';
    END IF;
    IF p_owner_kind = 'RESIDENT' THEN
        IF nullif(btrim(p_owner_name), '') IS NULL OR coalesce(p_owner_phone, '') !~ '^[0-9+ .-]{9,15}$' THEN
            RAISE EXCEPTION 'Cư dân cần nhập họ tên và số điện thoại hợp lệ' USING ERRCODE = '22023';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM indoor.space WHERE space_id = p_apartment AND space_class = 'UNIT') THEN
            RAISE EXCEPTION 'Căn hộ không hợp lệ' USING ERRCODE = '22023';
        END IF;
    END IF;

    SELECT * INTO v_vehicle FROM ops.vehicle WHERE plate_key = v_key FOR UPDATE;
    IF NOT FOUND THEN
        INSERT INTO ops.vehicle (vehicle_id, plate, vehicle_type, owner_kind, owner_name, owner_phone, apartment_space_id)
        VALUES (v_key, upper(btrim(p_plate)), p_vehicle_type, p_owner_kind,
                CASE WHEN p_owner_kind = 'RESIDENT' THEN btrim(p_owner_name) END,
                CASE WHEN p_owner_kind = 'RESIDENT' THEN btrim(p_owner_phone) END,
                CASE WHEN p_owner_kind = 'RESIDENT' THEN p_apartment END)
        RETURNING * INTO v_vehicle;
    ELSE
        -- Cập nhật loại xe; khai báo cư dân thì cập nhật thông tin chủ xe.
        -- Khai báo vãng lai KHÔNG xóa hồ sơ cư dân đã có.
        UPDATE ops.vehicle SET
            vehicle_type       = p_vehicle_type,
            owner_kind         = CASE WHEN p_owner_kind = 'RESIDENT' THEN 'RESIDENT'::ops.owner_kind ELSE owner_kind END,
            owner_name         = CASE WHEN p_owner_kind = 'RESIDENT' THEN btrim(p_owner_name) ELSE owner_name END,
            owner_phone        = CASE WHEN p_owner_kind = 'RESIDENT' THEN btrim(p_owner_phone) ELSE owner_phone END,
            apartment_space_id = CASE WHEN p_owner_kind = 'RESIDENT' THEN p_apartment ELSE apartment_space_id END,
            updated_at         = now()
        WHERE vehicle_id = v_vehicle.vehicle_id
        RETURNING * INTO v_vehicle;
    END IF;

    RETURN ops.allocate_slot(v_vehicle.vehicle_id, p_gate_code,
                             coalesce(p_destination, v_vehicle.apartment_space_id),
                             NULL, p_slot_id, p_hold_minutes);
END $$;

-- Xác thực cặp biển số + mã vé → phiên đang hoạt động
CREATE OR REPLACE FUNCTION ops.session_by_ticket(p_plate text, p_ticket text)
RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_session bigint;
BEGIN
    SELECT s.session_id INTO v_session
    FROM ops.parking_session s JOIN ops.vehicle v USING (vehicle_id)
    WHERE v.plate_key = ops.plate_key(p_plate)
      AND s.ticket_code = upper(btrim(p_ticket))
      AND s.status IN ('RESERVED', 'PARKED');
    IF v_session IS NULL THEN
        RAISE EXCEPTION 'Biển số hoặc mã vé không đúng, hoặc phiên đã kết thúc' USING ERRCODE = '28000';
    END IF;
    RETURN v_session;
END $$;
