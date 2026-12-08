-- =====================================================================
-- Dữ liệu vận hành mẫu: xe đăng ký, phiên gửi xe cho các ô đang OCCUPIED/RESERVED,
-- lịch sử vào/ra 24h để biểu đồ Dashboard có dữ liệu.
-- Chạy SAU 10_seed_building.sql
-- =====================================================================
BEGIN;

-- Xe cư dân minh họa (CAR_001 = kịch bản trong tài liệu) — cư dân có đủ họ tên, SĐT, căn hộ
INSERT INTO ops.vehicle (vehicle_id, rfid_tag, plate, vehicle_type, owner_kind, owner_name, owner_phone, apartment_space_id) VALUES
    ('CAR_001', 'RFID-0001', '51K-889.26', 'CAR', 'RESIDENT', 'Nguyễn Văn An',  '0901234567', 'L07-U05'),
    ('CAR_002', 'RFID-0002', '61A-123.45', 'EV',  'RESIDENT', 'Trần Thị Bình',  '0912345678', 'L09-U12'),
    ('CAR_003', 'RFID-0003', '51H-456.78', 'SUV', 'RESIDENT', 'Lê Minh Châu',   '0923456789', 'L03-U20'),
    ('CAR_004', 'RFID-0004', '61C-777.01', 'ACCESSIBLE', 'RESIDENT', 'Phạm Quốc Dũng', '0934567890', 'L02-U06')
ON CONFLICT DO NOTHING;

-- Mỗi ô đang có xe/giữ chỗ → một xe cư dân + phiên tương ứng
WITH busy AS (
    SELECT slot_id, status, row_number() OVER (ORDER BY slot_id) AS rn
    FROM indoor.parking_slot WHERE status IN ('OCCUPIED', 'RESERVED')
), v AS (
    -- 2/3 cư dân (có thẻ RFID, thông tin chủ xe), 1/3 khách vãng lai (chỉ biển số)
    INSERT INTO ops.vehicle (vehicle_id, rfid_tag, plate, vehicle_type, owner_kind, owner_name, owner_phone, apartment_space_id)
    SELECT 'RES_' || lpad(rn::text, 4, '0'),
           CASE WHEN rn % 3 <> 0 THEN 'RFID-R' || lpad(rn::text, 4, '0') END,
           (ARRAY['51K', '51H', '61A', '61C', '51G', '30A'])[1 + rn % 6] || '-' || lpad((100 + rn * 7 % 900)::text, 3, '0') || '.' || lpad((rn * 13 % 100)::text, 2, '0'),
           CASE WHEN rn % 9 = 0 THEN 'EV' ELSE 'CAR' END::ops.vehicle_type,
           CASE WHEN rn % 3 <> 0 THEN 'RESIDENT' ELSE 'VISITOR' END::ops.owner_kind,
           CASE WHEN rn % 3 <> 0 THEN 'Cư dân ' || rn END,
           CASE WHEN rn % 3 <> 0 THEN '09' || lpad((rn * 7919 % 100000000)::text, 8, '0') END,
           CASE WHEN rn % 3 <> 0 THEN 'L' || lpad((2 + rn % 12)::text, 2, '0') || '-U' || lpad((1 + rn % 34)::text, 2, '0') END
    FROM busy
    RETURNING vehicle_id
)
INSERT INTO ops.parking_session (vehicle_id, slot_id, entry_gate, status, entered_at, reserved_at,
                                 reservation_expires_at, parked_at, allocation_strategy, ticket_code)
SELECT 'RES_' || lpad(b.rn::text, 4, '0'), b.slot_id,
       CASE WHEN b.rn % 2 = 0 THEN 'G1' ELSE 'G2' END,
       CASE WHEN b.status = 'OCCUPIED' THEN 'PARKED' ELSE 'RESERVED' END::ops.session_status,
       now() - make_interval(mins => (CASE WHEN b.status = 'OCCUPIED' THEN 20 + (b.rn * 37) % 600 ELSE 3 END)::int),
       now() - make_interval(mins => (CASE WHEN b.status = 'OCCUPIED' THEN 20 + (b.rn * 37) % 600 ELSE 3 END)::int),
       now() + interval '12 minutes',
       CASE WHEN b.status = 'OCCUPIED' THEN now() - make_interval(mins => (15 + (b.rn * 37) % 600)::int) END,
       'NEAREST_TO_GATE', ops.gen_ticket()
FROM busy b;

-- Phiên CAR_001 cố định tại B2-C-014 (khớp kịch bản UI "Xe của tôi")
DO $$
BEGIN
    IF (SELECT status FROM indoor.parking_slot WHERE slot_id = 'B2-C-014') = 'FREE' THEN
        -- Mã vé cố định để demo "Xe của tôi": biển số 51K-889.26 + mã vé AN705K
        INSERT INTO ops.parking_session (vehicle_id, slot_id, entry_gate, status, entered_at, reserved_at, parked_at,
                                         destination_space_id, allocation_strategy, ticket_code)
        VALUES ('CAR_001', 'B2-C-014', 'G1', 'PARKED', now() - interval '2 hours 15 minutes',
                now() - interval '2 hours 15 minutes', now() - interval '2 hours 12 minutes', 'L07-U05', 'NEAREST_TO_DESTINATION', 'AN705K');
        PERFORM ops.set_change_context('SEED');
        UPDATE indoor.parking_slot SET status = 'OCCUPIED' WHERE slot_id = 'B2-C-014';
    END IF;
END $$;

-- Lịch sử 24h: các phiên đã hoàn tất (cho biểu đồ, bảng vào/ra, doanh thu)
-- Khách vãng lai: chỉ có biển số
INSERT INTO ops.vehicle (vehicle_id, plate, vehicle_type, owner_kind)
SELECT 'VIS_' || lpad(g::text, 4, '0'),
       '51F-' || lpad((200 + g * 3)::text, 3, '0') || '.' || lpad((g * 7 % 100)::text, 2, '0'), 'CAR', 'VISITOR'
FROM generate_series(1, 120) g
ON CONFLICT DO NOTHING;

INSERT INTO ops.parking_session (vehicle_id, slot_id, entry_gate, exit_gate, status, entered_at, reserved_at, parked_at, exited_at, fee_vnd, allocation_strategy)
SELECT 'VIS_' || lpad(g::text, 4, '0'),
       (SELECT slot_id FROM indoor.parking_slot ORDER BY slot_id OFFSET (g * 7) % 400 LIMIT 1),
       CASE WHEN g % 2 = 0 THEN 'G1' ELSE 'G2' END, CASE WHEN g % 3 = 0 THEN 'G2' ELSE 'G1' END,
       'COMPLETED',
       t.entered, t.entered, t.entered + interval '3 minutes', t.entered + make_interval(mins => 40 + g % 180),
       ops.calc_fee('CAR', t.entered, t.entered + make_interval(mins => 40 + g % 180)),
       'NEAREST_TO_GATE'
FROM generate_series(1, 120) g,
     LATERAL (SELECT now() - make_interval(mins => 30 + (g * 11) % 1380) - make_interval(mins => 40 + g % 180) AS entered) t;

-- Nhật ký lấp đầy theo giờ: mỗi giờ mỗi ô một trạng thái (đỉnh ~12h30 và ~18h)
INSERT INTO ops.slot_status_log (slot_id, old_status, new_status, source, changed_at)
SELECT ps.slot_id, NULL,
       CASE WHEN (abs(hashtext(ps.slot_id || ':' || h)) % 1000) < 1000 * p.target THEN 'OCCUPIED' ELSE 'FREE' END::indoor.slot_status,
       'SEED', hr + interval '5 minutes'
FROM generate_series(1, 23) h
CROSS JOIN LATERAL (SELECT date_trunc('hour', now()) - make_interval(hours => h) AS hr) t
CROSS JOIN LATERAL (SELECT extract(hour FROM t.hr) AS hod) k
CROSS JOIN LATERAL (SELECT 0.30 + 0.62 * exp(-((k.hod - 12.5) ^ 2) / 8.0) + 0.25 * exp(-((k.hod - 18) ^ 2) / 4.0) AS target) p
CROSS JOIN indoor.parking_slot ps
WHERE ps.status <> 'BLOCKED';

COMMIT;
