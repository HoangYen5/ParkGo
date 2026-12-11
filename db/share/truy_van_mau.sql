-- =====================================================================
-- TRUY VẤN MẪU — ParkGo 3D (Indoor GIS)
-- Mở trong pgAdmin: chọn database "parkgo" → Tools → Query Tool → mở file này
-- Bôi đen một câu lệnh rồi bấm F5 để chạy riêng câu đó.
-- Cột hinh_hoc: bấm biểu tượng con mắt ở tiêu đề cột để xem trên bản đồ.
-- =====================================================================

-- 1. Tổng quan cơ sở dữ liệu
SELECT * FROM baocao.tong_quan;

-- 2. Thống kê từng tầng (LOD1) — số ô trống, tỷ lệ lấp đầy
SELECT ma_tang, ten_tang, cao_do_m, so_o_do, o_trong, o_dang_giu, o_co_xe, ty_le_lap_day_pct
FROM baocao.lod1_tang WHERE so_o_do > 0;

-- 3. Xem mặt bằng tầng hầm B2 trên bản đồ (LOD2: không gian + ô đỗ)
SELECT ma, loai, ten, hinh_hoc FROM baocao.lod2_khong_gian WHERE ma_tang = 'B2'
UNION ALL
SELECT ma_o, 'Ô ĐỖ · ' || trang_thai, coalesce(bien_so, ''), hinh_hoc FROM baocao.lod2_o_do WHERE ma_tang = 'B2';

-- 4. Các ô còn trống ở tầng B1, ưu tiên ô sạc xe điện
SELECT ma_o, day, loai_o, hinh_hoc FROM baocao.lod2_o_do
WHERE ma_tang = 'B1' AND trang_thai = 'FREE'
ORDER BY (loai_o = 'EV') DESC, ma_o;

-- 5. Gợi ý 5 ô tốt nhất cho ô tô vào cổng G1, đi tới Phòng 705
--    (score = thời gian lái + đi bộ, đơn vị giây)
SELECT * FROM ops.rank_free_slots('G1', 'CAR', 'L07-U05', NULL, 5);

-- 6. Chỉ đường đi bộ từ ô B2-C-014 tới Phòng 705 (qua thang máy)
--    Dòng thu_tu = 0 là cả tuyến — xem trong Geometry Viewer
SELECT * FROM baocao.chi_duong('B2-C-014', 'L07-ROOM-5', 'WALKING');

-- 7. Cùng tuyến nhưng cho xe lăn (không dùng cầu thang)
SELECT * FROM baocao.chi_duong('B2-C-014', 'L07-ROOM-5', 'ACCESSIBLE') WHERE thu_tu = 0;

-- 8. Lái xe từ cổng G1 tới ô B1-D-010
SELECT * FROM baocao.chi_duong('G1', 'B1-D-010', 'DRIVING') WHERE thu_tu = 0;

-- 9. Sơ tán từ Phòng 705 tới lối thoát gần nhất (không thang máy)
SELECT api.evacuation_route((SELECT node_id FROM net.node WHERE code = 'L07-ROOM-5')) ->> 'length_m' AS quang_duong_m;

-- 10. Xe đang gửi (kèm thông tin chủ xe cư dân)
SELECT * FROM baocao.xe_dang_gui LIMIT 50;

-- 11. Doanh thu theo cổng ra trong ngày
SELECT cong_ra, count(*) AS luot, sum(phi_vnd) AS doanh_thu_vnd
FROM baocao.lich_su_gui_xe
WHERE ra_luc >= date_trunc('day', now())
GROUP BY cong_ra;

-- 12. Truy vấn không gian: các ô đỗ trong bán kính 15 m quanh thang máy A ở tầng B2
SELECT o.ma_o, o.trang_thai, round(ST_Distance(o.hinh_hoc_cuc_bo, n.hinh_hoc_cuc_bo)::numeric, 1) AS cach_m, o.hinh_hoc
FROM baocao.lod2_o_do o
JOIN baocao.mang_node n ON n.ma = 'B2-EA'
WHERE o.ma_tang = 'B2' AND ST_DWithin(o.hinh_hoc_cuc_bo, n.hinh_hoc_cuc_bo, 15)
ORDER BY cach_m;

-- 13. Mạng chỉ đường tầng B1 (cạnh + loại cạnh) — xem trên bản đồ
SELECT id, loai, dai_m, hinh_hoc FROM baocao.mang_canh WHERE tang_dau = 'B1' AND tang_cuoi = 'B1';

-- 14. Kiểm tra topo mạng (liên thông, node cô lập)
SELECT net.topology_report();

-- 15. Thiết bị IoT mất kết nối (LOD3)
SELECT * FROM baocao.lod3_thiet_bi_iot WHERE trang_thai <> 'ONLINE';

-- =====================================================================
-- THỬ NGHIỆP VỤ (có ghi dữ liệu) — chạy lần lượt
-- =====================================================================
-- a) Khách vãng lai gửi xe chỉ bằng biển số → trả kèm mã vé
SELECT api.check_in('59A-999.99', 'G1');

-- b) Cư dân gửi xe: cần họ tên, SĐT, căn hộ
SELECT api.check_in('59A-888.88', 'G2', owner_kind => 'RESIDENT',
                    owner_name => 'Nguyễn Thị Lan', owner_phone => '0909123456', apartment => 'L05-U10');

-- c) Cảm biến báo xe đã vào ô (thay <ô> bằng slot_id ở bước a)
-- SELECT api.sensor_update('SENS-<ô>', true);

-- d) Lấy xe ra bằng biển số + mã vé (thay <mã vé>)
-- SELECT api.check_out('59A-999.99', '<mã vé>', 'G1');
