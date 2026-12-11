-- =====================================================================
-- 02. MÔ HÌNH MẠNG (Network Model) 3D đa tầng
-- ---------------------------------------------------------------------
-- Đồ thị đối ngẫu của không gian trong nhà (IndoorGML DualSpace):
--   node  = State      : giao lộ làn xe, cửa, sảnh thang, thang máy, ô đỗ, phòng, cổng, lối thoát
--   edge  = Transition : làn xe, hành lang, ramp, thang máy, thang bộ, lối vào ô đỗ
-- Cạnh vô hướng; chi phí tính bằng GIÂY theo phương thức di chuyển (travel_mode).
-- =====================================================================

CREATE TABLE IF NOT EXISTS net.node (
    node_id    bigserial PRIMARY KEY,
    code       text NOT NULL UNIQUE,
    level_id   text NOT NULL REFERENCES indoor.level(level_id) ON DELETE CASCADE,
    node_type  text NOT NULL CHECK (node_type IN (
                 'JUNCTION', 'SLOT', 'LOBBY', 'ELEVATOR', 'STAIR', 'DOOR', 'ROOM',
                 'GATE', 'RAMP_END', 'EXIT')),
    space_id   text REFERENCES indoor.space(space_id) ON DELETE SET NULL,   -- không gian mà node đại diện
    label      text,
    geom       geometry(PointZ, 0) NOT NULL
);
CREATE INDEX IF NOT EXISTS node_geom_gix ON net.node USING gist (geom);
CREATE INDEX IF NOT EXISTS node_level_type_idx ON net.node (level_id, node_type);

CREATE TABLE IF NOT EXISTS net.edge (
    edge_id        bigserial PRIMARY KEY,
    source         bigint NOT NULL REFERENCES net.node(node_id) ON DELETE CASCADE,
    target         bigint NOT NULL REFERENCES net.node(node_id) ON DELETE CASCADE,
    edge_type      text NOT NULL CHECK (edge_type IN (
                     'AISLE', 'LANE', 'RAMP', 'GATE_LINK', 'SLOT_ACCESS', 'CROSSWALK',
                     'CORRIDOR', 'DOOR', 'ROOM_LINK', 'ELEVATOR', 'ELEVATOR_LINK',
                     'STAIR', 'STAIR_LINK', 'EXIT_LINK')),
    allowed_modes  net.travel_mode[] NOT NULL,
    is_closed      boolean NOT NULL DEFAULT false,   -- đóng tạm (bảo trì / khóa khu vực)
    geom           geometry(LineStringZ, 0) NOT NULL,
    length_m       double precision GENERATED ALWAYS AS (ST_3DLength(geom)) STORED,
    dz_m           double precision GENERATED ALWAYS AS (ST_Z(ST_EndPoint(geom)) - ST_Z(ST_StartPoint(geom))) STORED,
    CONSTRAINT edge_no_loop CHECK (source <> target)
);
CREATE UNIQUE INDEX IF NOT EXISTS edge_pair_uidx ON net.edge (LEAST(source, target), GREATEST(source, target));
CREATE INDEX IF NOT EXISTS edge_geom_gix ON net.edge USING gist (geom);
CREATE INDEX IF NOT EXISTS edge_source_idx ON net.edge (source);
CREATE INDEX IF NOT EXISTS edge_target_idx ON net.edge (target);

-- FK ô đỗ → node mạng (sau khi bảng node tồn tại)
DO $$
BEGIN
    ALTER TABLE indoor.parking_slot
        ADD CONSTRAINT parking_slot_node_fk FOREIGN KEY (node_id) REFERENCES net.node(node_id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Toàn vẹn topo: đầu/cuối cạnh phải trùng vị trí node -------------------
CREATE OR REPLACE FUNCTION net.trg_edge_validate()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_src geometry; v_tgt geometry;
BEGIN
    SELECT geom INTO v_src FROM net.node WHERE node_id = NEW.source;
    SELECT geom INTO v_tgt FROM net.node WHERE node_id = NEW.target;
    IF NOT ST_3DDWithin(ST_StartPoint(NEW.geom), v_src, 0.05)
       OR NOT ST_3DDWithin(ST_EndPoint(NEW.geom), v_tgt, 0.05) THEN
        RAISE EXCEPTION 'Cạnh %→% không khớp vị trí node (lỗi topo)', NEW.source, NEW.target;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS edge_validate ON net.edge;
CREATE TRIGGER edge_validate BEFORE INSERT OR UPDATE OF geom, source, target ON net.edge
FOR EACH ROW EXECUTE FUNCTION net.trg_edge_validate();

-- Hàm chi phí (giây) -----------------------------------------------------
-- Giữ ĐỒNG BỘ với frontend/src/domain/routing/costModel.js
CREATE OR REPLACE FUNCTION net.edge_allowed(p_modes net.travel_mode[], p_edge_type text, p_mode net.travel_mode)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT CASE
        -- Sơ tán: mọi lối đi bộ trừ thang máy
        WHEN p_mode = 'EVACUATION' THEN 'WALKING' = ANY (p_modes) AND p_edge_type NOT IN ('ELEVATOR', 'ELEVATOR_LINK')
        ELSE p_mode = ANY (p_modes)
    END
$$;

CREATE OR REPLACE FUNCTION net.edge_cost(p_edge_type text, p_length double precision, p_dz double precision, p_mode net.travel_mode)
RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT CASE p_mode
        WHEN 'DRIVING' THEN CASE p_edge_type
            WHEN 'SLOT_ACCESS' THEN 6 + p_length / 1.5     -- vào chuồng chậm
            WHEN 'RAMP'        THEN p_length / 2.2
            WHEN 'GATE_LINK'   THEN 8 + p_length / 2.8      -- quẹt thẻ, mở barrier
            ELSE p_length / 2.8                             -- ~10 km/h
        END
        WHEN 'WALKING' THEN CASE p_edge_type
            WHEN 'ELEVATOR'      THEN 2 + abs(p_dz) / 1.5
            WHEN 'ELEVATOR_LINK' THEN 15                    -- chờ thang (tính 2 lần: vào + ra)
            WHEN 'STAIR'         THEN 4 + abs(p_dz) / 0.35
            ELSE p_length / 1.2
        END
        WHEN 'ACCESSIBLE' THEN CASE p_edge_type
            WHEN 'ELEVATOR'      THEN 2 + abs(p_dz) / 1.5
            WHEN 'ELEVATOR_LINK' THEN 15
            ELSE p_length / 0.9
        END
        WHEN 'EVACUATION' THEN CASE p_edge_type
            WHEN 'STAIR' THEN 2 + abs(p_dz) / 0.5
            ELSE p_length / 1.5
        END
    END
$$;

-- Cạnh kèm chi phí cho từng phương thức (đầu vào cho Dijkstra / pgRouting)
CREATE OR REPLACE VIEW net.edge_cost_by_mode AS
SELECT e.edge_id AS id, e.source, e.target, m.mode,
       net.edge_cost(e.edge_type, e.length_m, e.dz_m, m.mode) AS cost
FROM net.edge e
CROSS JOIN unnest(enum_range(NULL::net.travel_mode)) AS m(mode)
WHERE NOT e.is_closed
  AND net.edge_allowed(e.allowed_modes, e.edge_type, m.mode);

-- =====================================================================
-- Dijkstra PL/pgSQL (dùng khi không cài pgRouting)
--   p_targets NULL  → duyệt toàn bộ, trả khoảng cách tới mọi node (one-to-all)
--   p_targets mảng  → dừng ở đích gần nhất, trả đường đi (one-to-nearest-of-many)
-- =====================================================================
CREATE OR REPLACE FUNCTION net.dijkstra_plpgsql(p_source bigint, p_targets bigint[], p_mode net.travel_mode)
RETURNS TABLE (seq integer, node_id bigint, edge_id bigint, cost double precision, agg_cost double precision)
LANGUAGE plpgsql AS $$
DECLARE
    v_cur    bigint;
    v_d      double precision;
    v_target bigint;
BEGIN
    DROP TABLE IF EXISTS pg_temp._dj_adj, pg_temp._dj_dist;
    CREATE TEMP TABLE _dj_adj ON COMMIT DROP AS
        SELECT c.source AS a, c.target AS b, c.id AS e, c.cost FROM net.edge_cost_by_mode c WHERE c.mode = p_mode
        UNION ALL
        SELECT c.target, c.source, c.id, c.cost FROM net.edge_cost_by_mode c WHERE c.mode = p_mode;
    CREATE INDEX ON _dj_adj (a);
    CREATE TEMP TABLE _dj_dist (node bigint PRIMARY KEY, d double precision, prev bigint, prev_edge bigint, done boolean NOT NULL DEFAULT false) ON COMMIT DROP;
    CREATE INDEX ON _dj_dist (d) WHERE NOT done;

    INSERT INTO _dj_dist (node, d) VALUES (p_source, 0);

    LOOP
        v_cur := NULL;
        SELECT x.node, x.d INTO v_cur, v_d FROM _dj_dist x WHERE NOT x.done ORDER BY x.d LIMIT 1;
        EXIT WHEN v_cur IS NULL;
        UPDATE _dj_dist SET done = true WHERE node = v_cur;
        IF p_targets IS NOT NULL AND v_cur = ANY (p_targets) THEN
            v_target := v_cur;
            EXIT;
        END IF;
        INSERT INTO _dj_dist AS t (node, d, prev, prev_edge)
        SELECT DISTINCT ON (j.b) j.b, v_d + j.cost, v_cur, j.e
        FROM _dj_adj j WHERE j.a = v_cur
        ORDER BY j.b, j.cost
        ON CONFLICT (node) DO UPDATE
            SET d = EXCLUDED.d, prev = EXCLUDED.prev, prev_edge = EXCLUDED.prev_edge
            WHERE NOT t.done AND EXCLUDED.d < t.d;
    END LOOP;

    IF p_targets IS NULL THEN
        -- one-to-all: trả khoảng cách (seq = 0, edge_id = cạnh cuối)
        RETURN QUERY SELECT 0, x.node, x.prev_edge, 0::double precision, x.d FROM _dj_dist x WHERE x.done;
        RETURN;
    END IF;
    IF v_target IS NULL THEN
        RETURN;   -- không có đường
    END IF;

    RETURN QUERY
    WITH RECURSIVE walk AS (
        SELECT x.node, x.prev, x.prev_edge, x.d, 0 AS depth FROM _dj_dist x WHERE x.node = v_target
        UNION ALL
        SELECT x.node, x.prev, x.prev_edge, x.d, w.depth + 1 FROM _dj_dist x JOIN walk w ON x.node = w.prev
    ), ordered AS (
        SELECT w.*, row_number() OVER (ORDER BY w.depth DESC)::integer AS rn FROM walk w
    )
    -- Quy ước như pgr_dijkstra: edge_id ở dòng i là cạnh RỜI node i; dòng cuối edge = -1
    SELECT o.rn, o.node,
           COALESCE(n.prev_edge, -1),
           COALESCE(n.d - o.d, 0),
           o.d
    FROM ordered o
    LEFT JOIN ordered n ON n.rn = o.rn + 1
    ORDER BY o.rn;
END $$;

-- Bộ điều phối: dùng pgRouting nếu có, ngược lại PL/pgSQL ----------------
CREATE OR REPLACE FUNCTION net.shortest_path(p_source bigint, p_targets bigint[], p_mode net.travel_mode)
RETURNS TABLE (seq integer, node_id bigint, edge_id bigint, cost double precision, agg_cost double precision)
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgrouting') THEN  -- to_regproc() trả NULL với hàm overload như pgr_dijkstra
        RETURN QUERY EXECUTE $q$
            WITH paths AS (
                SELECT * FROM pgr_dijkstra(
                    format('SELECT id, source, target, cost, cost AS reverse_cost FROM net.edge_cost_by_mode WHERE mode = %L', $3),
                    $1, $2, directed => true)
            ), best AS (
                SELECT end_vid FROM paths WHERE edge = -1 ORDER BY agg_cost LIMIT 1
            )
            SELECT p.path_seq::integer, p.node, p.edge, p.cost, p.agg_cost
            FROM paths p JOIN best b USING (end_vid)
            ORDER BY p.path_seq
        $q$ USING p_source, p_targets, p_mode::text;
    ELSE
        RETURN QUERY SELECT * FROM net.dijkstra_plpgsql(p_source, p_targets, p_mode);
    END IF;
END $$;

-- Khoảng cách một-tới-tất-cả (dùng tiền tính chi phí cấp chỗ)
CREATE OR REPLACE FUNCTION net.travel_costs_from(p_source bigint, p_mode net.travel_mode)
RETURNS TABLE (node_id bigint, agg_cost double precision)
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgrouting') THEN
        RETURN QUERY EXECUTE $q$
            SELECT end_vid, agg_cost FROM pgr_dijkstraCost(
                format('SELECT id, source, target, cost, cost AS reverse_cost FROM net.edge_cost_by_mode WHERE mode = %L', $2),
                $1, (SELECT array_agg(node_id) FROM net.node), directed => true)
            UNION ALL SELECT $1, 0
        $q$ USING p_source, p_mode::text;
    ELSE
        RETURN QUERY SELECT d.node_id, d.agg_cost FROM net.dijkstra_plpgsql(p_source, NULL, p_mode) d;
    END IF;
END $$;

-- Chi phí lái xe tiền tính: cổng → ô đỗ -----------------------------------
CREATE TABLE IF NOT EXISTS net.slot_travel_cost (
    gate_node_id  bigint NOT NULL REFERENCES net.node(node_id) ON DELETE CASCADE,
    slot_id       text   NOT NULL REFERENCES indoor.parking_slot(slot_id) ON DELETE CASCADE,
    drive_cost_s  double precision NOT NULL,
    PRIMARY KEY (gate_node_id, slot_id)
);
COMMENT ON TABLE net.slot_travel_cost IS 'Thời gian lái (giây) từ mỗi cổng tới mỗi ô — tiền tính để cấp chỗ O(log n)';

CREATE OR REPLACE FUNCTION net.refresh_slot_travel_cost()
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    v_gate  record;
    v_count integer := 0;
    v_n     integer;
BEGIN
    DELETE FROM net.slot_travel_cost;
    FOR v_gate IN SELECT node_id FROM net.node WHERE node_type = 'GATE' LOOP
        INSERT INTO net.slot_travel_cost (gate_node_id, slot_id, drive_cost_s)
        SELECT v_gate.node_id, ps.slot_id, c.agg_cost
        FROM net.travel_costs_from(v_gate.node_id, 'DRIVING') c
        JOIN indoor.parking_slot ps ON ps.node_id = c.node_id;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        v_count := v_count + v_n;
    END LOOP;
    RETURN v_count;
END $$;

-- Kiểm tra topo mạng ------------------------------------------------------
CREATE OR REPLACE FUNCTION net.topology_report()
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    v_any bigint;
    v_reach integer;
BEGIN
    SELECT node_id INTO v_any FROM net.node ORDER BY node_id LIMIT 1;
    -- Liên thông: duyệt toàn đồ thị bỏ qua phương thức (BFS bằng CTE đệ quy)
    WITH RECURSIVE adj AS (
        SELECT source AS a, target AS b FROM net.edge UNION ALL SELECT target, source FROM net.edge
    ), reach(n) AS (
        SELECT v_any
        UNION
        SELECT adj.b FROM adj JOIN reach ON adj.a = reach.n
    )
    SELECT count(*) INTO v_reach FROM reach;

    RETURN jsonb_build_object(
        'nodes',            (SELECT count(*) FROM net.node),
        'edges',            (SELECT count(*) FROM net.edge),
        'closed_edges',     (SELECT count(*) FROM net.edge WHERE is_closed),
        'reachable_nodes',  v_reach,
        'connected',        v_reach = (SELECT count(*) FROM net.node),
        'isolated_nodes',   (SELECT count(*) FROM net.node n WHERE NOT EXISTS (
                                SELECT 1 FROM net.edge e WHERE e.source = n.node_id OR e.target = n.node_id)),
        'slots_without_node', (SELECT count(*) FROM indoor.parking_slot WHERE node_id IS NULL),
        'engine',           CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgrouting') THEN 'pgRouting' ELSE 'PL/pgSQL Dijkstra' END
    );
END $$;
