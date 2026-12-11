# Kịch bản quay demo — bản deploy (Render + Neon)

Luồng: **gửi xe → giữ chỗ → dẫn đường → đỗ xe → lên phòng → cho xe ra**, mỗi bước đối chiếu thay đổi ngay trong CSDL trên Neon.

Thời lượng gợi ý: 6–7 phút. Quay toàn màn hình 1440×900 trở lên (OBS hoặc Xbox Game Bar `Win+Alt+R`).

| Ký hiệu | Thay bằng |
|---|---|
| `<WEB>` | địa chỉ service trên Render, VD `https://parkgo-xxxx.onrender.com` |
| `<BIỂN SỐ>` | một biển số **chưa dùng** hôm đó, VD `59A-123.45` |

---

## 0. Chuẩn bị (không quay, trước ~10 phút)

**a) Làm mới dữ liệu demo trên Neon** — để dashboard, phí tạm tính, lịch sử 24h tính theo giờ hiện tại.
Lệnh **xóa toàn bộ xe/phiên gửi xe/nhật ký** rồi nạp lại dữ liệu mẫu (hình học tòa nhà, mạng, tài khoản giữ nguyên):

```powershell
cd C:\Data\Projects\IE402\ParkGo
$env:PGPASSWORD = '<mật khẩu neondb_owner>'   # phần giữa "neondb_owner:" và "@" trong DATABASE_URL của .env.local
$env:PGSSLMODE  = 'require'
.\db\reset-demo.ps1 -DbHost <host Neon> -User neondb_owner -Database parkgo
```

**b) Đánh thức server** — gói free của Render ngủ sau ~15 phút không truy cập, lần mở đầu chờ ~1 phút.
Mở `<WEB>` và `<WEB>/api/level_stats` (thấy JSON là API đã chạy). Neon cũng tự ngủ — câu SQL đầu tiên có thể chậm vài giây.

**c) Mở sẵn 4 tab trình duyệt** theo thứ tự:

| Tab | Địa chỉ | Lớp kiến trúc |
|---|---|---|
| 1 | `<WEB>` | Trình bày |
| 2 | `<WEB>/swagger.html` | Nghiệp vụ (API) |
| 3 | Neon Console → project **parkgo** → **SQL Editor**, ô chọn database đổi sang **`parkgo`** (mặc định là `neondb` — trống) | Dữ liệu |
| 4 | Neon Console → **Tables** → schema `baocao` (dự phòng, xem dạng bảng) | Dữ liệu |

Dán sẵn vào SQL Editor (tab 3):

```sql
-- (A) xe đang gửi
SELECT bien_so, loai_khach, o_do, tang, trang_thai, ma_ve, vao_luc, phi_tam_tinh_vnd
FROM baocao.xe_dang_gui WHERE bien_so = '<BIỂN SỐ>';

-- (B) nhật ký trạng thái ô — mới nhất lên đầu
SELECT changed_at, slot_id, old_status, new_status, source
FROM ops.slot_status_log ORDER BY changed_at DESC LIMIT 3;
```

**d) Kiểm tra nhanh trên web:** góc dưới thanh trái ghi **PostGIS · PostgREST** (không phải "Demo offline").
Chạy thử trọn luồng **một lần** bằng biển số khác biển số quay thật.

---

## Mở đầu — kiến trúc 3 lớp (~45 s)

Lần lượt chuyển 3 tab:

1. **Tab 1 (web)** — bản đồ 3D tòa nhà BCONS Green Topaz.
   > "Đây là lớp Trình bày: web Three.js chạy trên trình duyệt, deploy trên Render."
2. **Tab 2 (Swagger)** — cuộn qua danh sách endpoint (`/slot_states`, `/rpc/check_in`, `/rpc/route`…).
   > "Lớp Nghiệp vụ: PostgREST sinh REST API từ schema `api`. Web không bao giờ truy vấn CSDL trực tiếp — mọi thao tác đi qua API, tham số được truyền có kiểu nên tránh SQL injection, quyền do role CSDL quyết định."
3. **Tab 3 (Neon)** — chạy `SELECT * FROM baocao.tong_quan;`
   > "Lớp Dữ liệu: PostgreSQL + PostGIS + pgRouting trên Neon — 16 tầng, 424 ô đỗ, mạng 2.286 node. Dữ liệu nằm ở đây, không mất khi server web khởi động lại."

---

## 1. Gửi xe (~45 s)

Tab 1 → trang **Gửi xe**:
1. Nhập `<BIỂN SỐ>` · **Khách vãng lai** · **Cổng G1 (Đông)** · **Ô tô** · Điểm đến **Phòng 705**.
2. Chỉ vào danh sách **Ô trống gợi ý** (thẻ "Tốt nhất").
   > "Hệ thống xếp hạng ô trống theo tổng thời gian lái từ cổng tới ô cộng thời gian đi bộ từ ô tới phòng, tính trên mạng đường đi trong nhà bằng pgRouting."
3. Bấm **Gửi xe & dẫn đường**.

## 2. Giữ chỗ (~40 s)

Hộp **Đã giữ chỗ cho xe của bạn**: ô đỗ, hạn giữ chỗ (15 phút), **mã vé 6 ký tự**.
> "Ô chuyển FREE → RESERVED ngay trong CSDL. Nhiều xe vào cùng lúc không bị cấp trùng ô nhờ khóa dòng FOR UPDATE SKIP LOCKED."

**Cắt sang tab 3**, chạy câu **(A)** → thấy đúng biển số, ô đỗ, trạng thái `RESERVED`, mã vé trùng mã trên web.
> "Bản ghi này vừa được tạo trên Neon từ thao tác trên web."

## 3. Dẫn đường (~60 s)

Tab 1 → bấm **Bắt đầu dẫn đường**. HUD trên cùng: bước hiện tại, quãng đường còn lại, thanh tiến độ.
- Bấm **Bước tiếp** qua: *Qua Cổng G1 – quẹt thẻ RFID* → *Theo ramp xuống Tầng hầm B1* → *Lái thẳng … rồi rẽ …*.
- Bấm **Toàn tuyến** để thấy cả tuyến 3D đi qua nhiều tầng.
- Nhãn đầu bản đồ (VD *LOD4 Nội thất · 41 m*): cuộn chuột ra xa → lần lượt LOD3 Kiến trúc (>100 m), LOD2 Có mái (>180 m), LOD1 Khối (>300 m), LOD0 Dấu chân (>450 m) — đúng 5 mức CityGML trong slide.
  > "Mức chi tiết tự đổi theo độ cao camera: gần thì thấy ô đỗ, xa thì chỉ còn khối tòa nhà."
- *(Tùy chọn, ~20 s)* Khung **Dẫn đường trực tiếp** → chọn **Mô phỏng** → **Bắt đầu**: chấm vị trí tự chạy theo tuyến, bước tự chuyển.
  > "Trên điện thoại, vị trí lấy từ cảm biến bước chân + la bàn trong hầm, GPS ngoài trời."

## 4. Đỗ xe (~30 s)

Tới bước **Đỗ vào ô …** → thẻ **Đã vào ô đỗ?** → bấm **Tôi đã đỗ xe**.
> "Thực tế cảm biến siêu âm báo xe vào ô; ô chuyển RESERVED → OCCUPIED, màu ô trên bản đồ đổi theo."

*(Tùy chọn)* Tab 3 chạy lại **(A)** → `trang_thai` = `PARKED`.

## 5. Lên phòng (~45 s)

Tab 1, tiếp tục **Bước tiếp**: *Đi thẳng tới Thang máy A* → *Đi Thang máy A lên Tầng 7* (bản đồ tự chuyển tầng) → *Đến Phòng 705* → **Đã tới nơi**.
- *(Tùy chọn)* bấm **Tránh cầu thang** — tuyến cho xe lăn khác tuyến thường.

## 6. Cho xe ra (~60 s)

Tab 1 → **Xe của tôi**: biển số, mã vé, ô đỗ, thời gian đỗ, **phí tạm tính** (miễn phí 10 phút đầu, sau đó 15.000 đ giờ đầu).
1. *(Tùy chọn)* **Dẫn đường tới xe** — đi bộ ngược từ phòng về ô.
2. **Lấy xe ra** → chọn cổng → **Xác nhận ra cổng** → hộp **Hoàn tất phiên gửi xe** (giờ vào/ra, phí).
3. Bản đồ: ô trở lại màu xanh (FREE).

**Cắt sang tab 3**, chạy câu **(B)** → 3 dòng mới nhất của ô vừa dùng:

| old_status → new_status | source |
|---|---|
| FREE → RESERVED | ALLOCATOR |
| RESERVED → OCCUPIED | APP |
| OCCUPIED → FREE | EXIT |

> "Toàn bộ vòng đời của ô đỗ được ghi vết trong CSDL." Chạy lại **(A)** → không còn dòng nào (xe đã ra).

## Kết (~30 s)

Tab 1 → **Quản lý** → đăng nhập `vanhanh / VanHanh@2026` → **Điều hành**: lượt vào/ra và doanh thu hôm nay đã tăng, sơ đồ tầng hầm thời gian thực.
> "Người dân không cần tài khoản; nhân viên đăng nhập mới thấy dữ liệu vận hành — phân quyền thực thi ngay trong CSDL bằng role và GRANT."

*(Tùy chọn)* Tab 3 → `SELECT * FROM baocao.lod2_o_do LIMIT 20;` → bấm biểu tượng bản đồ ở cột `hinh_hoc` (WGS84) để thấy ô đỗ trên nền bản đồ.

---

## Sự cố thường gặp

| Hiện tượng | Xử lý |
|---|---|
| Web quay vòng ~1 phút khi mở | Render đang thức dậy — chờ, hoặc mở trước như bước 0b |
| Web ghi **Demo offline** | Bản build thiếu `VITE_API_URL` — kiểm tra lại deploy |
| Neon báo *relation … does not exist* | Ô chọn database đang là `neondb` → đổi sang `parkgo` |
| Gửi xe báo biển số đang gửi | Biển số đã dùng hôm đó → đổi biển số, hoặc chạy lại bước 0a |
| Render lỗi / không kịp | Quay bản chạy trên máy: `.\tools\postgrest\start.ps1` + `cd frontend; npm run dev` → `https://localhost:5173`, câu SQL chạy trong pgAdmin DB `parkgo` |
