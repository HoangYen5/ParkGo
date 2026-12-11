-- =====================================================================
-- Migration 2026-12-07 — sửa lỗi khi chạy frontend qua PostgREST (CSDL đã cài/khôi phục từ backup).
-- Chạy lại nhiều lần không sao. pgAdmin: Query Tool trên DB parkgo → mở file → F5.
--  1. PostgREST ép tham số RPC theo tên kiểu (net.travel_mode, ops.vehicle_type, indoor.slot_status)
--     dưới role của request → web_anon cần USAGE trên các schema đó (không mở bảng/hàm nào thêm)
--  2. view api.sessions gọi ops.calc_fee → operator cần quyền; hàm chạy SECURITY DEFINER để đọc ops.tariff
--  3. Phát hiện pgRouting: to_regproc() trả NULL với hàm overload → dùng pg_extension
-- =====================================================================
BEGIN;

GRANT USAGE ON SCHEMA net, ops, indoor TO web_anon;

ALTER FUNCTION ops.calc_fee(ops.vehicle_type, timestamptz, timestamptz)
    SECURITY DEFINER SET search_path = public, pg_temp;
GRANT EXECUTE ON FUNCTION ops.calc_fee(ops.vehicle_type, timestamptz, timestamptz) TO operator;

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

COMMIT;

NOTIFY pgrst, 'reload schema';
