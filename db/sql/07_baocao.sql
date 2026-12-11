-- =====================================================================
-- Báo cáo tiếng Việt cho pgAdmin / QGIS (chỉ đọc, dùng với tài khoản postgres)
--   indoor.to_wgs84()  : hệ cục bộ (m, SRID 0) → WGS84 theo điểm neo building.anchor_wgs84 + góc xoay
--   baocao.*           : view theo LOD, mạng, vận hành; cột hinh_hoc ở WGS84 (xem bằng Geometry Viewer)
-- Không cấp cho web_anon/operator/gis_admin: web chỉ dùng schema api.
-- =====================================================================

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
REVOKE ALL ON FUNCTION indoor.to_wgs84(geometry) FROM PUBLIC;

CREATE SCHEMA IF NOT EXISTS baocao;

COMMENT ON SCHEMA baocao IS 'View tiếng Việt để truy vấn / hiển thị nhanh (WGS84) — chỉ đọc';

CREATE OR REPLACE FUNCTION baocao.chi_duong(tu_ma text, den_ma text, phuong_thuc text DEFAULT 'WALKING'::text) RETURNS TABLE(thu_tu integer, ma_node text, tang text, loai_node text, loai_canh_tiep text, chi_phi_giay numeric, tong_giay numeric, hinh_hoc public.geometry)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

CREATE OR REPLACE VIEW baocao.lich_su_gui_xe AS
 SELECT s.session_id AS ma_phien,
    v.plate AS bien_so,
    v.owner_kind AS loai_khach,
    s.slot_id AS o_do,
    s.entry_gate AS cong_vao,
    s.exit_gate AS cong_ra,
    s.status AS trang_thai,
    s.entered_at AS vao_luc,
    s.exited_at AS ra_luc,
    s.fee_vnd AS phi_vnd
   FROM (ops.parking_session s
     JOIN ops.vehicle v USING (vehicle_id))
  ORDER BY s.entered_at DESC;

CREATE OR REPLACE VIEW baocao.lod0_toa_nha AS
 SELECT building_id AS ma,
    name AS ten,
    address AS dia_chi,
    height_m AS chieu_cao_m,
    round((public.st_area(footprint))::numeric, 1) AS dien_tich_san_m2,
    indoor.to_wgs84(footprint) AS hinh_hoc,
    footprint AS hinh_hoc_cuc_bo
   FROM indoor.building b;

CREATE OR REPLACE VIEW baocao.lod1_tang AS
 SELECT l.level_id AS ma_tang,
    l.name AS ten_tang,
    l.ordinal AS thu_tu,
    l.kind AS loai_tang,
    l.elevation_m AS cao_do_m,
    l.height_m AS chieu_cao_tang_m,
    count(ps.slot_id) AS so_o_do,
    count(*) FILTER (WHERE (ps.status = 'FREE'::indoor.slot_status)) AS o_trong,
    count(*) FILTER (WHERE (ps.status = 'RESERVED'::indoor.slot_status)) AS o_dang_giu,
    count(*) FILTER (WHERE (ps.status = 'OCCUPIED'::indoor.slot_status)) AS o_co_xe,
    round(((100.0 * (count(*) FILTER (WHERE (ps.status = ANY (ARRAY['RESERVED'::indoor.slot_status, 'OCCUPIED'::indoor.slot_status]))))::numeric) / (NULLIF(count(ps.slot_id), 0))::numeric), 1) AS ty_le_lap_day_pct,
    indoor.to_wgs84(l.footprint) AS hinh_hoc,
    l.footprint AS hinh_hoc_cuc_bo
   FROM (indoor.level l
     LEFT JOIN indoor.parking_slot ps ON ((ps.level_id = l.level_id)))
  GROUP BY l.level_id
  ORDER BY l.ordinal;

CREATE OR REPLACE VIEW baocao.lod2_khong_gian AS
 SELECT space_id AS ma,
    level_id AS ma_tang,
    space_class AS loai,
    name AS ten,
    round((area_m2)::numeric, 2) AS dien_tich_m2,
    height_m AS chieu_cao_m,
    indoor.to_wgs84(geom) AS hinh_hoc,
    geom AS hinh_hoc_cuc_bo
   FROM indoor.space s
  WHERE (space_class <> 'PARKING_SLOT'::text);

CREATE OR REPLACE VIEW baocao.lod2_o_do AS
 SELECT ps.slot_id AS ma_o,
    ps.level_id AS ma_tang,
    ps.zone AS day,
    ps.slot_number AS so,
    ps.slot_type AS loai_o,
    ps.status AS trang_thai,
    ps.status_changed_at AS doi_trang_thai_luc,
    v.plate AS bien_so,
    v.owner_kind AS loai_khach,
    s.entered_at AS vao_luc,
    round((ps.width_m)::numeric, 2) AS rong_m,
    round((ps.depth_m)::numeric, 2) AS dai_m,
    indoor.to_wgs84(sp.geom) AS hinh_hoc,
    sp.geom AS hinh_hoc_cuc_bo
   FROM (((indoor.parking_slot ps
     JOIN indoor.space sp ON ((sp.space_id = ps.space_id)))
     LEFT JOIN ops.parking_session s ON (((s.slot_id = ps.slot_id) AND (s.status = ANY (ARRAY['RESERVED'::ops.session_status, 'PARKED'::ops.session_status])))))
     LEFT JOIN ops.vehicle v ON ((v.vehicle_id = s.vehicle_id)));

CREATE OR REPLACE VIEW baocao.lod3_thiet_bi_iot AS
 SELECT device_id AS ma_thiet_bi,
    device_type AS loai,
    level_id AS ma_tang,
    slot_id AS gan_o,
    status AS trang_thai,
    last_seen_at AS lan_cuoi_ket_noi,
    indoor.to_wgs84(geom) AS hinh_hoc,
    geom AS hinh_hoc_cuc_bo
   FROM iot.device d;

CREATE OR REPLACE VIEW baocao.mang_canh AS
 SELECT e.edge_id AS id,
    e.source AS tu_node,
    e.target AS den_node,
    e.edge_type AS loai,
    e.allowed_modes AS phuong_thuc,
    round((e.length_m)::numeric, 2) AS dai_m,
    round((e.dz_m)::numeric, 2) AS chenh_cao_m,
    e.is_closed AS dang_dong,
    a.level_id AS tang_dau,
    b.level_id AS tang_cuoi,
    indoor.to_wgs84(e.geom) AS hinh_hoc,
    e.geom AS hinh_hoc_cuc_bo
   FROM ((net.edge e
     JOIN net.node a ON ((a.node_id = e.source)))
     JOIN net.node b ON ((b.node_id = e.target)));

CREATE OR REPLACE VIEW baocao.mang_node AS
 SELECT node_id AS id,
    code AS ma,
    level_id AS ma_tang,
    node_type AS loai,
    label AS nhan,
    space_id AS khong_gian,
    indoor.to_wgs84(geom) AS hinh_hoc,
    geom AS hinh_hoc_cuc_bo
   FROM net.node n;

CREATE OR REPLACE VIEW baocao.tong_quan AS
 SELECT name AS toa_nha,
    ( SELECT count(*) AS count
           FROM indoor.level) AS so_tang,
    ( SELECT count(*) AS count
           FROM indoor.space) AS so_khong_gian,
    ( SELECT count(*) AS count
           FROM indoor.parking_slot) AS tong_o_do,
    ( SELECT count(*) AS count
           FROM indoor.parking_slot
          WHERE (parking_slot.status = 'FREE'::indoor.slot_status)) AS o_trong,
    ( SELECT count(*) AS count
           FROM indoor.parking_slot
          WHERE (parking_slot.status = 'RESERVED'::indoor.slot_status)) AS o_dang_giu,
    ( SELECT count(*) AS count
           FROM indoor.parking_slot
          WHERE (parking_slot.status = 'OCCUPIED'::indoor.slot_status)) AS o_co_xe,
    ( SELECT count(*) AS count
           FROM net.node) AS so_node_mang,
    ( SELECT count(*) AS count
           FROM net.edge) AS so_canh_mang,
    ( SELECT count(*) AS count
           FROM iot.device) AS so_thiet_bi_iot,
    ( SELECT count(*) AS count
           FROM ops.parking_session
          WHERE (parking_session.status = ANY (ARRAY['RESERVED'::ops.session_status, 'PARKED'::ops.session_status]))) AS xe_dang_gui
   FROM indoor.building b;

CREATE OR REPLACE VIEW baocao.xe_dang_gui AS
 SELECT v.plate AS bien_so,
    v.owner_kind AS loai_khach,
    v.vehicle_type AS loai_xe,
    v.owner_name AS chu_xe,
    v.owner_phone AS so_dien_thoai,
    apt.name AS can_ho,
    s.slot_id AS o_do,
    ps.level_id AS tang,
    s.status AS trang_thai,
    s.ticket_code AS ma_ve,
    s.entered_at AS vao_luc,
    ops.calc_fee(v.vehicle_type, s.entered_at, now()) AS phi_tam_tinh_vnd
   FROM (((ops.parking_session s
     JOIN ops.vehicle v USING (vehicle_id))
     LEFT JOIN indoor.parking_slot ps ON ((ps.slot_id = s.slot_id)))
     LEFT JOIN indoor.space apt ON ((apt.space_id = v.apartment_space_id)))
  WHERE (s.status = ANY (ARRAY['RESERVED'::ops.session_status, 'PARKED'::ops.session_status]))
  ORDER BY s.entered_at DESC;

REVOKE ALL ON FUNCTION baocao.chi_duong(text, text, text) FROM PUBLIC;
