-- =====================================================================
-- Tài khoản bộ phận quản lý dùng cho DEMO — ĐỔI MẬT KHẨU khi triển khai thật:
--   SELECT api.reset_staff_password('admin', '<mật khẩu mới>');   (đăng nhập quyền quản trị)
-- Người dân / khách KHÔNG có tài khoản.
-- =====================================================================
INSERT INTO auth.staff_user (username, password_hash, full_name, role) VALUES
    ('admin',   auth.hash_password('Admin@2026'),   'Quản trị hệ thống', 'ADMIN'),
    ('vanhanh', auth.hash_password('VanHanh@2026'), 'Nhân viên vận hành ca 1', 'OPERATOR'),
    ('baove',   auth.hash_password('BaoVe@2026'),   'Bảo vệ cổng G1', 'OPERATOR')
ON CONFLICT (username) DO NOTHING;
