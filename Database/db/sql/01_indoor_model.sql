-- =====================================================================
-- 01. MÔ HÌNH INDOOR GIS + LOD
-- ---------------------------------------------------------------------
-- Phân cấp không gian (tương đương IndoorGML PrimalSpace / CityGML):
--
--   indoor.building     LOD0  footprint 2.5D + chiều cao  (khối tòa nhà)
--     └─ indoor.level   LOD1  sàn tầng: footprint + cao độ + chiều cao tầng
--          └─ indoor.space   LOD2  CellSpace: phòng, hành lang, lõi thang, ramp, ô đỗ
--               └─ indoor.parking_slot   thuộc tính nghiệp vụ của ô đỗ (1–1 với space)
--          └─ iot.device     LOD3  cảm biến/camera/RFID (xem 03_operations.sql)
--
-- Hệ toạ độ: SRID 0 = hệ cục bộ theo mét (X Đông, Y Bắc, Z cao độ so với mặt đất).
-- Điểm neo WGS84 của gốc toạ độ lưu ở building.anchor_wgs84 để đặt lên bản đồ nền.
-- =====================================================================

CREATE TABLE IF NOT EXISTS indoor.building (
    building_id          text PRIMARY KEY,
    code                 text NOT NULL UNIQUE,
    name                 text NOT NULL,
    address              text,
    anchor_wgs84         geometry(Point, 4326),
    anchor_rotation_deg  double precision NOT NULL DEFAULT 0,
    footprint            geometry(PolygonZ, 0) NOT NULL,   -- LOD0: footprint tháp
    podium_footprint     geometry(PolygonZ, 0),            -- footprint khối đế / tầng hầm
    height_m             double precision NOT NULL CHECK (height_m > 0),
    created_at           timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE indoor.building IS 'LOD0 – khối tòa nhà (footprint + chiều cao)';

CREATE TABLE IF NOT EXISTS indoor.level (
    level_id        text PRIMARY KEY,
    building_id     text NOT NULL REFERENCES indoor.building(building_id) ON DELETE CASCADE,
    name            text NOT NULL,
    short_name      text NOT NULL,
    ordinal         integer NOT NULL,                     -- B2=-2, B1=-1, 1..13, mái=14
    elevation_m     double precision NOT NULL,            -- cao độ sàn
    height_m        double precision NOT NULL CHECK (height_m > 0),
    kind            text NOT NULL CHECK (kind IN ('PARKING', 'LOBBY', 'RESIDENTIAL', 'ROOF')),
    floorplan_uri   text,                                 -- ảnh mặt bằng render từ Blender
    footprint       geometry(PolygonZ, 0) NOT NULL,       -- LOD1
    UNIQUE (building_id, ordinal)
);
COMMENT ON TABLE indoor.level IS 'LOD1 – tầng (sàn + cao độ + chiều cao tầng)';
CREATE INDEX IF NOT EXISTS level_footprint_gix ON indoor.level USING gist (footprint);

CREATE TABLE IF NOT EXISTS indoor.space (
    space_id     text PRIMARY KEY,
    level_id     text NOT NULL REFERENCES indoor.level(level_id) ON DELETE CASCADE,
    space_class  text NOT NULL CHECK (space_class IN (
                    'FLOOR', 'PARKING_FLOOR', 'ROOF', 'UNIT', 'COMMERCIAL', 'CORRIDOR', 'CORE',
                    'ELEVATOR', 'STAIR', 'DRIVE_AISLE', 'RAMP', 'PARKING_SLOT', 'LOBBY')),
    name         text NOT NULL,
    height_m     double precision NOT NULL DEFAULT 3.0 CHECK (height_m >= 0),
    properties   jsonb NOT NULL DEFAULT '{}'::jsonb,
    geom         geometry(PolygonZ, 0) NOT NULL,          -- LOD2: footprint 3D tại cao độ sàn
    area_m2      double precision GENERATED ALWAYS AS (ST_Area(geom)) STORED,
    updated_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE indoor.space IS 'LOD2 – không gian trong nhà (IndoorGML CellSpace); khối 3D = geom đùn theo height_m';
CREATE INDEX IF NOT EXISTS space_geom_gix ON indoor.space USING gist (geom);
CREATE INDEX IF NOT EXISTS space_level_class_idx ON indoor.space (level_id, space_class);

CREATE TABLE IF NOT EXISTS indoor.parking_slot (
    slot_id      text PRIMARY KEY,                         -- mã hiển thị, ví dụ B2-C-014
    space_id     text NOT NULL UNIQUE REFERENCES indoor.space(space_id) ON DELETE CASCADE,
    level_id     text NOT NULL REFERENCES indoor.level(level_id),
    zone         text NOT NULL,
    slot_number  integer NOT NULL CHECK (slot_number > 0),
    slot_type    indoor.slot_type NOT NULL DEFAULT 'STANDARD',
    status       indoor.slot_status NOT NULL DEFAULT 'FREE',
    width_m      double precision NOT NULL CHECK (width_m > 0),
    depth_m      double precision NOT NULL CHECK (depth_m > 0),
    heading_deg  double precision NOT NULL DEFAULT 90,       -- hướng đầu xe khi đỗ
    center       geometry(PointZ, 0) NOT NULL,
    node_id      bigint,                                     -- FK tới net.node (thêm ở 02)
    status_changed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (level_id, zone, slot_number)
);
COMMENT ON TABLE indoor.parking_slot IS 'Ô đỗ: thuộc tính nghiệp vụ gắn với CellSpace; trạng thái FREE → RESERVED → OCCUPIED → FREE';
CREATE INDEX IF NOT EXISTS parking_slot_center_gix ON indoor.parking_slot USING gist (center);
CREATE INDEX IF NOT EXISTS parking_slot_level_status_idx ON indoor.parking_slot (level_id, status);
CREATE INDEX IF NOT EXISTS parking_slot_free_idx ON indoor.parking_slot (slot_type) WHERE status = 'FREE';

-- Tài nguyên mô hình 3D theo LOD (GLB xuất từ Blender) -------------------
CREATE TABLE IF NOT EXISTS indoor.model_asset (
    asset_id        bigserial PRIMARY KEY,
    building_id     text NOT NULL REFERENCES indoor.building(building_id) ON DELETE CASCADE,
    lod             smallint NOT NULL CHECK (lod BETWEEN 0 AND 3),
    uri             text,
    format          text NOT NULL DEFAULT 'GLB',
    min_distance_m  double precision NOT NULL DEFAULT 0,      -- khoảng cách camera để kích hoạt LOD
    max_distance_m  double precision,
    description     text,
    UNIQUE (building_id, lod)
);
COMMENT ON TABLE indoor.model_asset IS 'Tài nguyên hiển thị theo LOD và ngưỡng khoảng cách camera';

-- Ràng buộc toàn vẹn không gian -----------------------------------------

-- (1) Cao độ geometry của space phải bằng cao độ sàn của tầng chứa nó
CREATE OR REPLACE FUNCTION indoor.trg_space_validate()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_elev double precision;
BEGIN
    SELECT elevation_m INTO v_elev FROM indoor.level WHERE level_id = NEW.level_id;
    IF abs(ST_ZMin(NEW.geom) - v_elev) > 0.01 THEN
        RAISE EXCEPTION 'Space % có Z=% khác cao độ tầng % (%).', NEW.space_id, ST_ZMin(NEW.geom), NEW.level_id, v_elev;
    END IF;
    IF NOT ST_IsValid(NEW.geom) THEN
        RAISE EXCEPTION 'Space % có hình học không hợp lệ: %', NEW.space_id, ST_IsValidReason(NEW.geom);
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS space_validate ON indoor.space;
CREATE TRIGGER space_validate BEFORE INSERT OR UPDATE OF geom, level_id ON indoor.space
FOR EACH ROW EXECUTE FUNCTION indoor.trg_space_validate();

-- (2) Tâm ô đỗ phải nằm trong footprint của space tương ứng và cùng tầng
CREATE OR REPLACE FUNCTION indoor.trg_slot_validate()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_space indoor.space%ROWTYPE;
BEGIN
    SELECT * INTO v_space FROM indoor.space WHERE space_id = NEW.space_id;
    IF v_space.space_class <> 'PARKING_SLOT' THEN
        RAISE EXCEPTION 'Space % không phải PARKING_SLOT', NEW.space_id;
    END IF;
    IF v_space.level_id <> NEW.level_id THEN
        RAISE EXCEPTION 'Ô đỗ % khác tầng với space % ', NEW.slot_id, NEW.space_id;
    END IF;
    IF NOT ST_Contains(ST_Force2D(v_space.geom), ST_Force2D(NEW.center)) THEN
        RAISE EXCEPTION 'Tâm ô đỗ % nằm ngoài footprint', NEW.slot_id;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS slot_validate ON indoor.parking_slot;
CREATE TRIGGER slot_validate BEFORE INSERT OR UPDATE OF center, space_id, level_id ON indoor.parking_slot
FOR EACH ROW EXECUTE FUNCTION indoor.trg_slot_validate();

-- Truy vấn LOD: trả mọi đối tượng ở một cấp chi tiết dưới dạng GeoJSON ----
CREATE OR REPLACE VIEW indoor.v_lod_features AS
SELECT 0 AS lod, b.building_id AS feature_id, 'BUILDING'::text AS feature_class, NULL::text AS level_id,
       b.name, ST_ZMin(b.footprint) AS base_z, b.height_m AS height_m, b.footprint AS geom
FROM indoor.building b
UNION ALL
SELECT 1, l.level_id, 'LEVEL', l.level_id, l.name, l.elevation_m, l.height_m, l.footprint
FROM indoor.level l
UNION ALL
SELECT 2, s.space_id, s.space_class, s.level_id, s.name, ST_ZMin(s.geom), s.height_m, s.geom
FROM indoor.space s;
COMMENT ON VIEW indoor.v_lod_features IS 'Hợp nhất LOD0–LOD2 (LOD3 là iot.device)';
