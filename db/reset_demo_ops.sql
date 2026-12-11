-- =====================================================================
-- Làm mới dữ liệu vận hành demo về thời điểm hiện tại.
-- XÓA toàn bộ xe, phiên gửi xe, nhật ký trạng thái rồi chạy lại seed/20_seed_demo_ops.sql
-- (giờ vào/ra, biểu đồ 24h, doanh thu "hôm nay" tính lại theo now()).
-- Giữ nguyên: hình học, mạng, thiết bị IoT, tài khoản, trạng thái các ô.
-- Chạy bằng psql (cần \ir):  .\db\reset-demo.ps1   hoặc   psql -d parkgo -f db/reset_demo_ops.sql
-- =====================================================================
\set ON_ERROR_STOP on

-- Seed có BEGIN/COMMIT riêng: BEGIN lồng chỉ cảnh báo, COMMIT của seed kết thúc cả giao dịch này
-- → xóa + seed lại là một khối, lỗi giữa chừng thì không mất dữ liệu cũ.
BEGIN;
TRUNCATE ops.slot_status_log, ops.parking_session, ops.vehicle RESTART IDENTITY;

-- Seed chỉ tạo phiên cố định 51K-889.26 / AN705K khi ô B2-C-014 đang FREE
SELECT ops.set_change_context('SEED');
UPDATE indoor.parking_slot SET status = 'FREE' WHERE slot_id = 'B2-C-014';

\ir seed/20_seed_demo_ops.sql

SELECT (SELECT count(*) FROM ops.parking_session WHERE status IN ('RESERVED', 'PARKED')) AS phien_dang_gui,
       (SELECT count(*) FROM ops.parking_session WHERE status = 'COMPLETED')            AS phien_24h_da_xong,
       (SELECT count(*) FROM ops.parking_session WHERE ticket_code = 'AN705K')          AS ve_demo_AN705K;
