# Cơ sở dữ liệu ParkGo 3D — Indoor GIS bãi đỗ xe nhiều tầng

Đề tài: *Ứng dụng GIS 3D trong quản lý bãi đỗ xe và tòa nhà nhiều tầng (Indoor GIS)*.
Nội dung: 16 tầng (B2 → mái), 1.096 không gian trong nhà, 424 ô đỗ, mạng chỉ đường 2.286 node / 2.389 cạnh, 430 thiết bị IoT.

## Gói gồm

| File | Dùng để |
|---|---|
| `parkgo.backup` | Bản sao lưu đầy đủ (định dạng pg_dump custom) |
| `00_roles.sql` | Tạo các role CSDL (chạy trước khi khôi phục) |
| `khoi_phuc.ps1` | Khôi phục tự động trên Windows |
| `truy_van_mau.sql` | 15+ câu truy vấn mẫu |

## 1. Chuẩn bị

1. Cài **PostgreSQL 16 trở lên** (https://www.postgresql.org/download/windows/) — nhớ mật khẩu user `postgres`.
2. Cài **PostGIS** đúng phiên bản PostgreSQL: Stack Builder → *Spatial Extensions* → PostGIS bundle, hoặc tải tại https://download.osgeo.org/postgis/windows/.

## 2. Khôi phục

**Cách A — tự động:** chuột phải `khoi_phuc.ps1` → *Run with PowerShell* → nhập mật khẩu `postgres`.

**Cách B — bằng pgAdmin 4:**
1. Chuột phải *Databases* → *Create → Database…* → tên `parkgo` → Save.
2. Chọn database `postgres` → *Query Tool* → mở `00_roles.sql` → F5.
3. Chuột phải `parkgo` → *Restore…* → chọn `parkgo.backup` → tab *Data Options* bật **Do not save → Owner** → Restore.

## 3. Truy vấn

Mở pgAdmin → `parkgo` → *Query Tool* → mở `truy_van_mau.sql`, bôi đen một câu → F5.

Schema **`baocao`** có sẵn các view tiếng Việt:

| View | Nội dung |
|---|---|
| `baocao.tong_quan` | Số liệu tổng hợp |
| `baocao.lod0_toa_nha` / `lod1_tang` / `lod2_khong_gian` / `lod2_o_do` / `lod3_thiet_bi_iot` | Dữ liệu theo LOD |
| `baocao.mang_node`, `baocao.mang_canh` | Mô hình mạng |
| `baocao.xe_dang_gui`, `baocao.lich_su_gui_xe` | Vận hành |
| `baocao.chi_duong('B2-C-014','L07-ROOM-5','WALKING')` | Tìm đường giữa 2 mã node |

Cột `hinh_hoc` ở hệ WGS84 → bấm biểu tượng 👁 ở tiêu đề cột trong pgAdmin để xem trên bản đồ, hoặc mở bằng **QGIS** (*Layer → Add PostGIS Layers*). Cột `hinh_hoc_cuc_bo` là toạ độ cục bộ theo mét để đo khoảng cách.

## 4. Tài khoản ứng dụng (demo)

`admin / Admin@2026` (quản trị) · `vanhanh / VanHanh@2026` (vận hành) — mật khẩu đã băm bcrypt trong bảng `auth.staff_user`.
