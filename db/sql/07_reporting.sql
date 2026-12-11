-- =====================================================================
-- 07. SCHEMA "baocao" — VIEW TIẾNG VIỆT ĐỂ TRUY VẤN NHANH (pgAdmin / QGIS)
-- ---------------------------------------------------------------------
-- Mở pgAdmin → parkgo → Schemas → baocao → Views → chuột phải "View/Edit Data".
-- Cột "hinh_hoc" đã đổi sang WGS84 (EPSG:4326) nên:
--   • pgAdmin: bấm biểu tượng con mắt ở cột hinh_hoc → Geometry Viewer có bản đồ nền
--   • QGIS   : Layer → Add PostGIS Layers → schema baocao, chồng lên OpenStreetMap
-- Cột "hinh_hoc_cuc_bo" giữ nguyên hệ toạ độ cục bộ (SRID 0, mét) để đo đạc chính xác.
-- =====================================================================

CREATE SCHEMA IF NOT EXISTS baocao;
COMMENT ON SCHEMA baocao IS 'View tiếng Việt để truy vấn / hiển thị nhanh (WGS84) — chỉ đọc';

-- Chuyển hệ cục bộ (mét, gốc = building.anchor_wgs84) → WGS84 bằng phép affine
-- (xấp xỉ mặt phẳng tiếp tuyến — sai số < 1 cm trong phạm vi tòa nhà ~150 m).
CREATE OR REPLACE FUNCTION indoor.to_wgs84(p_geom geometry)
RETURNS geometry LANGUAGE sql STABLE AS $$
    SELECT ST_SetSRID(ST_Affine(
               ST_SetSRID(p_geom, 0),
               cos(r) / mx, -sin(r) / mx, 0,
               sin(r) / my,  cos(r) / my, 0,
               0, 0, 1,
               ST_X(b.anchor_wgs84), ST_Y(b.anchor_wgs84), 0), 4326)
    FROM indoor.building b,
         LATERAL (SELECT radians(b.anchor_rotation_deg) AS r,
                         111320 * cos(radians(ST_Y(b.anchor_wgs84))) AS mx,
                         110574.0 AS my) k
    LIMIT 1
$$;

-- Tổng quan một dòng -----------------------------------------------------
CREATE OR REPLACE VIEW baocao.tong_quan AS
SELECT b.name                                                              AS toa_nha,
       (SELECT count(*) FROM indoor.level)                                 AS so_tang,
       (SELECT count(*) FROM indoor.space)                                 AS so_khong_gian,
       (SELECT count(*) FROM indoor.parking_slot)                          AS tong_o_do,
       (SELECT count(*) FROM indoor.parking_slot WHERE status = 'FREE')     AS o_trong,
       (SELECT count(*) FROM indoor.parking_slot WHERE status = 'RESERVED') AS o_dang_giu,
       (SELECT count(*) FROM indoor.parking_slot WHERE status = 'OCCUPIED') AS o_co_xe,
       (SELECT count(*) FROM net.node)                                      AS so_node_mang,
       (SELECT count(*) FROM net.edge)                                      AS so_canh_mang,
       (SELECT count(*) FROM iot.device)                                    AS so_thiet_bi_iot,
       (SELECT count(*) FROM ops.parking_session WHERE status IN ('RESERVED', 'PARKED')) AS xe_dang_gui
FROM indoor.building b;

-- LOD0: tòa nhà -------------------------------------------------------------
CREATE OR REPLACE VIEW baocao.lod0_toa_nha AS
SELECT b.building_id AS ma, b.name AS ten, b.address AS dia_chi, b.height_m AS chieu_cao_m,
       round(ST_Area(b.footprint)::numeric, 1) AS dien_tich_san_m2,
       indoor.to_wgs84(b.footprint) AS hinh_hoc, b.footprint AS hinh_hoc_cuc_bo
FROM indoor.building b;

-- LOD1: tầng + thống kê ô đỗ -------------------------------------------------
CREATE OR REPLACE VIEW baocao.lod1_tang AS
SELECT l.level_id AS ma_tang, l.name AS ten_tang, l.ordinal AS thu_tu, l.kind AS loai_tang,
       l.elevation_m AS cao_do_m, l.height_m AS chieu_cao_tang_m,
       count(ps.slot_id) AS so_o_do,
       count(*) FILTER (WHERE ps.status = 'FREE')     AS o_trong,
       count(*) FILTER (WHERE ps.status = 'RESERVED') AS o_dang_giu,
       count(*) FILTER (WHERE ps.status = 'OCCUPIED') AS o_co_xe,
       round(100.0 * count(*) FILTER (WHERE ps.status IN ('RESERVED', 'OCCUPIED')) / NULLIF(count(ps.slot_id), 0), 1) AS ty_le_lap_day_pct,
       indoor.to_wgs84(l.footprint) AS hinh_hoc, l.footprint AS hinh_hoc_cuc_bo
FROM indoor.level l
LEFT JOIN indoor.parking_slot ps ON ps.level_id = l.level_id
GROUP BY l.level_id
ORDER BY l.ordinal;

-- LOD2: không gian trong nhà (phòng, hành lang, lõi thang, ramp…) -------------
CREATE OR REPLACE VIEW baocao.lod2_khong_gian AS
SELECT s.space_id AS ma, s.level_id AS ma_tang, s.space_class AS loai, s.name AS ten,
       round(s.area_m2::numeric, 2) AS dien_tich_m2, s.height_m AS chieu_cao_m,
       indoor.to_wgs84(s.geom) AS hinh_hoc, s.geom AS hinh_hoc_cuc_bo
FROM indoor.space s
WHERE s.space_class <> 'PARKING_SLOT';

-- LOD2: ô đỗ + trạng thái + xe đang chiếm --------------------------------------
CREATE OR REPLACE VIEW baocao.lod2_o_do AS
SELECT ps.slot_id AS ma_o, ps.level_id AS ma_tang, ps.zone AS day, ps.slot_number AS so,
       ps.slot_type AS loai_o, ps.status AS trang_thai, ps.status_changed_at AS doi_trang_thai_luc,
       v.plate AS bien_so, v.owner_kind AS loai_khach, s.entered_at AS vao_luc,
       round(ps.width_m::numeric, 2) AS rong_m, round(ps.depth_m::numeric, 2) AS dai_m,
       indoor.to_wgs84(sp.geom) AS hinh_hoc, sp.geom AS hinh_hoc_cuc_bo
FROM indoor.parking_slot ps
JOIN indoor.space sp ON sp.space_id = ps.space_id
LEFT JOIN ops.parking_session s ON s.slot_id = ps.slot_id AND s.status IN ('RESERVED', 'PARKED')
LEFT JOIN ops.vehicle v ON v.vehicle_id = s.vehicle_id;

-- LOD3: thiết bị IoT -------------------------------------------------------------
CREATE OR REPLACE VIEW baocao.lod3_thiet_bi_iot AS
SELECT d.device_id AS ma_thiet_bi, d.device_type AS loai, d.level_id AS ma_tang, d.slot_id AS gan_o,
       d.status AS trang_thai, d.last_seen_at AS lan_cuoi_ket_noi,
       indoor.to_wgs84(d.geom) AS hinh_hoc, d.geom AS hinh_hoc_cuc_bo
FROM iot.device d;

-- Mô hình mạng -------------------------------------------------------------------
CREATE OR REPLACE VIEW baocao.mang_node AS
SELECT n.node_id AS id, n.code AS ma, n.level_id AS ma_tang, n.node_type AS loai, n.label AS nhan,
       n.space_id AS khong_gian, indoor.to_wgs84(n.geom) AS hinh_hoc, n.geom AS hinh_hoc_cuc_bo
FROM net.node n;

CREATE OR REPLACE VIEW baocao.mang_canh AS
SELECT e.edge_id AS id, e.source AS tu_node, e.target AS den_node, e.edge_type AS loai,
       e.allowed_modes AS phuong_thuc, round(e.length_m::numeric, 2) AS dai_m, round(e.dz_m::numeric, 2) AS chenh_cao_m,
       e.is_closed AS dang_dong, a.level_id AS tang_dau, b.level_id AS tang_cuoi,
       indoor.to_wgs84(e.geom) AS hinh_hoc, e.geom AS hinh_hoc_cuc_bo
FROM net.edge e
JOIN net.node a ON a.node_id = e.source
JOIN net.node b ON b.node_id = e.target;

-- Vận hành (có dữ liệu cá nhân) ---------------------------------------------------
CREATE OR REPLACE VIEW baocao.xe_dang_gui AS
SELECT v.plate AS bien_so, v.owner_kind AS loai_khach, v.vehicle_type AS loai_xe,
       v.owner_name AS chu_xe, v.owner_phone AS so_dien_thoai, apt.name AS can_ho,
       s.slot_id AS o_do, ps.level_id AS tang, s.status AS trang_thai, s.ticket_code AS ma_ve,
       s.entered_at AS vao_luc, ops.calc_fee(v.vehicle_type, s.entered_at, now()) AS phi_tam_tinh_vnd
FROM ops.parking_session s
JOIN ops.vehicle v USING (vehicle_id)
LEFT JOIN indoor.parking_slot ps ON ps.slot_id = s.slot_id
LEFT JOIN indoor.space apt ON apt.space_id = v.apartment_space_id
WHERE s.status IN ('RESERVED', 'PARKED')
ORDER BY s.entered_at DESC;

CREATE OR REPLACE VIEW baocao.lich_su_gui_xe AS
SELECT s.session_id AS ma_phien, v.plate AS bien_so, v.owner_kind AS loai_khach, s.slot_id AS o_do,
       s.entry_gate AS cong_vao, s.exit_gate AS cong_ra, s.status AS trang_thai,
       s.entered_at AS vao_luc, s.exited_at AS ra_luc, s.fee_vnd AS phi_vnd
FROM ops.parking_session s
JOIN ops.vehicle v USING (vehicle_id)
ORDER BY s.entered_at DESC;

-- Hàm chỉ đường theo MÃ (dễ gõ hơn node_id) ----------------------------------------
--   SELECT * FROM baocao.chi_duong('B2-C-014', 'L07-ROOM-5', 'WALKING');
--   Phương thức: DRIVING | WALKING | ACCESSIBLE | EVACUATION
--   Dòng cuối (thu_tu = 0) là cả tuyến dạng đường — xem trong Geometry Viewer.
CREATE OR REPLACE FUNCTION baocao.chi_duong(tu_ma text, den_ma text, phuong_thuc text DEFAULT 'WALKING')
RETURNS TABLE (thu_tu integer, ma_node text, tang text, loai_node text, loai_canh_tiep text,
               chi_phi_giay numeric, tong_giay numeric, hinh_hoc geometry)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_from bigint;
    v_to   bigint;
BEGIN
    SELECT node_id INTO v_from FROM net.node WHERE code = tu_ma;
    SELECT node_id INTO v_to   FROM net.node WHERE code = den_ma;
    IF v_from IS NULL OR v_to IS NULL THEN
        RAISE EXCEPTION 'Không tìm thấy node "%" hoặc "%" (xem baocao.mang_node, cột ma)', tu_ma, den_ma;
    END IF;
    RETURN QUERY
    WITH p AS (SELECT * FROM net.shortest_path(v_from, ARRAY[v_to], phuong_thuc::net.travel_mode))
    SELECT p.seq, n.code, n.level_id, n.node_type, e.edge_type,
           round(p.cost::numeric, 1), round(p.agg_cost::numeric, 1), indoor.to_wgs84(n.geom)
    FROM p JOIN net.node n ON n.node_id = p.node_id LEFT JOIN net.edge e ON e.edge_id = p.edge_id
    UNION ALL
    SELECT 0, tu_ma || ' → ' || den_ma, NULL, 'TUYEN', phuong_thuc, NULL, round(max(p.agg_cost)::numeric, 1),
           indoor.to_wgs84(ST_MakeLine(n.geom ORDER BY p.seq))
    FROM p JOIN net.node n ON n.node_id = p.node_id
    ORDER BY 1;
END $$;

-- Quyền: chỉ nhân viên (operator, gis_admin) — người dân không thấy schema này
REVOKE ALL ON SCHEMA baocao FROM PUBLIC;
GRANT USAGE ON SCHEMA baocao TO operator;
GRANT SELECT ON ALL TABLES IN SCHEMA baocao TO operator;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA baocao FROM PUBLIC;
GRANT EXECUTE ON FUNCTION baocao.chi_duong TO operator;

-- indoor.to_wgs84 chỉ dùng nội bộ cho các view trên; web_anon có USAGE schema indoor nên phải thu hồi quyền gọi mặc định
REVOKE ALL ON FUNCTION indoor.to_wgs84(geometry) FROM PUBLIC;
