-- =====================================================================
-- 03. VẬN HÀNH: xe, phiên gửi xe, IoT, nhật ký trạng thái, khóa khu vực
-- =====================================================================

-- IoT (LOD3) -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS iot.device (
    device_id     text PRIMARY KEY,
    device_type   text NOT NULL CHECK (device_type IN ('ULTRASONIC_SENSOR', 'IR_SENSOR', 'ANPR_CAMERA', 'RFID_READER', 'BARRIER', 'LED_SIGN')),
    level_id      text NOT NULL REFERENCES indoor.level(level_id) ON DELETE CASCADE,
    slot_id       text REFERENCES indoor.parking_slot(slot_id) ON DELETE SET NULL,
    status        text NOT NULL DEFAULT 'ONLINE' CHECK (status IN ('ONLINE', 'OFFLINE', 'MAINTENANCE')),
    last_seen_at  timestamptz NOT NULL DEFAULT now(),
    geom          geometry(PointZ, 0) NOT NULL
);
COMMENT ON TABLE iot.device IS 'LOD3 – thiết bị IoT đặt trong không gian 3D';
CREATE INDEX IF NOT EXISTS device_geom_gix ON iot.device USING gist (geom);
CREATE UNIQUE INDEX IF NOT EXISTS device_slot_uidx ON iot.device (slot_id) WHERE slot_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS iot.sensor_event (
    event_id     bigserial PRIMARY KEY,
    device_id    text NOT NULL REFERENCES iot.device(device_id) ON DELETE CASCADE,
    slot_id      text REFERENCES indoor.parking_slot(slot_id) ON DELETE SET NULL,
    occupied     boolean NOT NULL,
    distance_cm  real,
    observed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sensor_event_slot_time_idx ON iot.sensor_event (slot_id, observed_at DESC);

-- Xe & phiên gửi xe ------------------------------------------------------
-- Chuẩn hóa biển số để so khớp: '51K-889.26' / '51k 88926' → '51K88926'
CREATE OR REPLACE FUNCTION ops.plate_key(p_plate text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT upper(regexp_replace(coalesce(p_plate, ''), '[^0-9A-Za-z]', '', 'g'))
$$;

-- Phương tiện: định danh chính là BIỂN SỐ.
--   Khách vãng lai: chỉ cần biển số.
--   Cư dân        : biển số + thông tin chủ xe (họ tên, số điện thoại, căn hộ).
CREATE TABLE IF NOT EXISTS ops.vehicle (
    vehicle_id          text PRIMARY KEY,                 -- mặc định = plate_key; dữ liệu mẫu: CAR_001…
    plate               text NOT NULL,
    plate_key           text GENERATED ALWAYS AS (ops.plate_key(plate)) STORED,
    vehicle_type        ops.vehicle_type NOT NULL DEFAULT 'CAR',
    owner_kind          ops.owner_kind NOT NULL DEFAULT 'VISITOR',
    owner_name          text,
    owner_phone         text,
    apartment_space_id  text REFERENCES indoor.space(space_id) ON DELETE SET NULL,
    rfid_tag            text UNIQUE,                      -- thẻ cư dân (tùy chọn)
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT vehicle_plate_valid CHECK (length(ops.plate_key(plate)) BETWEEN 5 AND 12),
    CONSTRAINT vehicle_resident_info CHECK (
        owner_kind = 'VISITOR'
        OR (nullif(btrim(owner_name), '') IS NOT NULL
            AND owner_phone ~ '^[0-9+ .-]{9,15}$'
            AND apartment_space_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_plate_key_uidx ON ops.vehicle (plate_key);
COMMENT ON TABLE ops.vehicle IS 'Phương tiện; cư dân bắt buộc có họ tên, SĐT, căn hộ — khách vãng lai chỉ cần biển số';

CREATE TABLE IF NOT EXISTS ops.parking_session (
    session_id              bigserial PRIMARY KEY,
    vehicle_id              text NOT NULL REFERENCES ops.vehicle(vehicle_id),
    slot_id                 text REFERENCES indoor.parking_slot(slot_id),
    entry_gate              text NOT NULL,
    exit_gate               text,
    destination_space_id    text REFERENCES indoor.space(space_id),
    status                  ops.session_status NOT NULL DEFAULT 'RESERVED',
    entered_at              timestamptz NOT NULL DEFAULT now(),
    reserved_at             timestamptz,
    reservation_expires_at  timestamptz,
    parked_at               timestamptz,
    left_slot_at            timestamptz,
    exited_at               timestamptz,
    fee_vnd                 integer,
    allocation_strategy     text,
    ticket_code             text          -- mã vé 6 ký tự giao cho người gửi (thay cho đăng nhập)
);
CREATE UNIQUE INDEX IF NOT EXISTS session_active_ticket_uidx ON ops.parking_session (ticket_code) WHERE status IN ('RESERVED', 'PARKED');
-- Mỗi xe chỉ có 1 phiên đang hoạt động; mỗi ô chỉ gắn 1 phiên đang hoạt động
CREATE UNIQUE INDEX IF NOT EXISTS session_active_vehicle_uidx ON ops.parking_session (vehicle_id) WHERE status IN ('RESERVED', 'PARKED');
CREATE UNIQUE INDEX IF NOT EXISTS session_active_slot_uidx    ON ops.parking_session (slot_id)    WHERE status IN ('RESERVED', 'PARKED');
CREATE INDEX IF NOT EXISTS session_entered_idx ON ops.parking_session (entered_at DESC);

-- Nhật ký đổi trạng thái ô (phục vụ biểu đồ lấp đầy, truy vết) -------------
CREATE TABLE IF NOT EXISTS ops.slot_status_log (
    log_id      bigserial PRIMARY KEY,
    slot_id     text NOT NULL REFERENCES indoor.parking_slot(slot_id) ON DELETE CASCADE,
    old_status  indoor.slot_status,
    new_status  indoor.slot_status NOT NULL,
    source      text NOT NULL DEFAULT 'SYSTEM',   -- ALLOCATOR | SENSOR | OPERATOR | EXIT | EXPIRY | LOCK
    session_id  bigint REFERENCES ops.parking_session(session_id) ON DELETE SET NULL,
    changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS slot_status_log_time_idx ON ops.slot_status_log (changed_at DESC);
CREATE INDEX IF NOT EXISTS slot_status_log_slot_time_idx ON ops.slot_status_log (slot_id, changed_at DESC);

-- Khóa khu vực (bảo trì, cách ly) -----------------------------------------
CREATE TABLE IF NOT EXISTS ops.zone_lock (
    lock_id       bigserial PRIMARY KEY,
    level_id      text NOT NULL REFERENCES indoor.level(level_id),
    reason        text NOT NULL,
    geom          geometry(Polygon, 0) NOT NULL,
    locked_from   timestamptz NOT NULL DEFAULT now(),
    locked_until  timestamptz,
    released_at   timestamptz,
    created_by    text NOT NULL DEFAULT coalesce(current_setting('request.jwt.claims', true)::json->>'username', current_user)
);
CREATE INDEX IF NOT EXISTS zone_lock_geom_gix ON ops.zone_lock USING gist (geom);

-- Bảng giá đơn giản: block đầu + block tiếp theo (theo giờ) ----------------
CREATE TABLE IF NOT EXISTS ops.tariff (
    vehicle_type      ops.vehicle_type PRIMARY KEY,
    block_minutes     integer NOT NULL DEFAULT 60,
    first_block_vnd   integer NOT NULL,
    next_block_vnd    integer NOT NULL,
    free_minutes      integer NOT NULL DEFAULT 10
);
INSERT INTO ops.tariff (vehicle_type, first_block_vnd, next_block_vnd) VALUES
    ('CAR', 15000, 10000), ('EV', 15000, 10000), ('ACCESSIBLE', 0, 0), ('SUV', 20000, 12000)
ON CONFLICT (vehicle_type) DO NOTHING;

-- Trigger: ghi log + phát NOTIFY mỗi khi trạng thái ô đổi ------------------
CREATE OR REPLACE FUNCTION ops.trg_slot_status_changed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        NEW.status_changed_at := now();
        INSERT INTO ops.slot_status_log (slot_id, old_status, new_status, source, session_id)
        VALUES (NEW.slot_id, OLD.status, NEW.status,
                COALESCE(current_setting('ops.change_source', true), 'SYSTEM'),
                NULLIF(current_setting('ops.session_id', true), '')::bigint);
        -- Kênh realtime: một gateway (WebSocket/SSE) có thể LISTEN slot_status
        PERFORM pg_notify('slot_status', json_build_object(
            'slot_id', NEW.slot_id, 'level_id', NEW.level_id,
            'old', OLD.status, 'new', NEW.status, 'at', now())::text);
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS slot_status_changed ON indoor.parking_slot;
CREATE TRIGGER slot_status_changed BEFORE UPDATE OF status ON indoor.parking_slot
FOR EACH ROW EXECUTE FUNCTION ops.trg_slot_status_changed();
