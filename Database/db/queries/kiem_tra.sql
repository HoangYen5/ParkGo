-- Kiểm tra sau khi nạp (chỉ đọc). setup-local.ps1 chạy file này rồi chạy truy_van_mau.sql trong giao dịch ROLLBACK.
\pset footer off
\echo '== Topology'
SELECT net.topology_report();

\echo '== So sánh 2 bộ máy tìm đường (pgRouting vs PL/pgSQL) — tổng chi phí phải bằng nhau'
WITH pairs(tu, den, mode) AS (VALUES
    ('B2-C-014', 'L07-ROOM-5', 'WALKING'),
    ('B2-C-014', 'L07-ROOM-5', 'ACCESSIBLE'),
    ('L07-ROOM-5', 'B2-C-014', 'EVACUATION')
), ids AS (
    SELECT p.*, a.node_id AS s, b.node_id AS t
    FROM pairs p JOIN net.node a ON a.code = p.tu JOIN net.node b ON b.code = p.den
)
SELECT tu, den, mode,
       (SELECT round(max(agg_cost)::numeric, 2) FROM net.shortest_path(s, ARRAY[t], mode::net.travel_mode))   AS chi_phi_dispatcher,
       (SELECT round(max(agg_cost)::numeric, 2) FROM net.dijkstra_plpgsql(s, ARRAY[t], mode::net.travel_mode)) AS chi_phi_plpgsql
FROM ids;

\echo '== Chi phí tiền tính cho ô đỗ (refresh_slot_travel_cost)'
SELECT count(*) AS so_dong, count(DISTINCT gate_node_id) AS so_cong, round(avg(drive_cost_s)::numeric, 1) AS tb_giay FROM net.slot_travel_cost;
