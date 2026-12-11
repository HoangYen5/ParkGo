# Kịch bản quay demo — luồng gửi xe → giữ chỗ → dẫn đường → đỗ xe → lên phòng → cho xe ra

Thời lượng gợi ý: 4–6 phút. Quay màn hình 1440×900 (hoặc cửa sổ trình duyệt toàn màn hình), OBS hoặc Xbox Game Bar (Win+Alt+R).

## 0. Chuẩn bị (không quay)

```powershell
cd C:\Data\Projects\IE402\ParkGo
.\db\reset-demo.ps1                  # dữ liệu demo về giờ hiện tại (xóa các lượt thử trước)
cd backend; npm start; cd ..         # cửa sổ 1: API (backend Express)
cd frontend; npm run dev             # cửa sổ 2: web http://localhost:5173
```

- Mở pgAdmin → DB `parkgo` → Query Tool, dán sẵn 2 câu ở bước 1 và bước 6.
- Trên web: góc dưới thanh trái phải ghi **PostGIS · REST API** (không phải "Demo offline").
- Chạy thử một lượt trước khi quay; biển số đã dùng phải khác biển số quay thật.

## 1. Gửi xe (~45 s)

Trang **Gửi xe**:
1. Nhập biển số `59A-123.45` · chọn **Khách vãng lai** · **Cổng G1 (Đông)** · **Ô tô** · Điểm đến **Phòng 705**.
2. Chỉ vào danh sách **Ô trống gợi ý** (thẻ "Tốt nhất").
   > Lời thoại: "Hệ thống xếp hạng ô trống bằng tổng thời gian lái từ cổng tới ô và đi bộ từ ô tới phòng, tính trên mạng đường đi trong nhà bằng thuật toán Dijkstra."
3. Bấm **Gửi xe & dẫn đường**.

## 2. Giữ chỗ (~30 s)

Hộp **Đã giữ chỗ cho xe của bạn** hiện ô đỗ, giờ hết hạn giữ (15 phút), **mã vé 6 ký tự**.
> "Ô chuyển FREE → RESERVED ngay trong CSDL; nhiều xe vào cùng lúc không bị cấp trùng ô nhờ khóa dòng FOR UPDATE SKIP LOCKED."

Cắt sang pgAdmin, chạy:
```sql
SELECT bien_so, o_do, tang, trang_thai, ma_ve FROM baocao.xe_dang_gui WHERE bien_so = '59A-123.45';
```

## 3. Dẫn đường (~60 s)

Bấm **Bắt đầu dẫn đường**. HUD trên cùng hiện bước hiện tại, thanh tiến độ, quãng đường còn lại.
- Bấm **Bước tiếp** qua: *Qua Cổng G1 – quẹt thẻ RFID* → *Theo ramp xuống Tầng hầm B1* → *Lái thẳng … rồi rẽ trái/phải*.
- Bấm **Toàn tuyến** để thấy cả tuyến 3D đa tầng.

## 4. Đỗ xe (~30 s)

Tới bước **Đỗ vào ô …** xuất hiện thẻ **Đã vào ô đỗ?** → bấm **Tôi đã đỗ xe**.
> "Trong thực tế cảm biến siêu âm gửi tín hiệu; ô chuyển RESERVED → OCCUPIED, màu ô trên bản đồ đổi theo."

## 5. Lên phòng (~45 s)

Tiếp tục **Bước tiếp**: *Đi thẳng tới Thang máy A* → *Đi Thang máy A lên Tầng 7* (bản đồ chuyển tầng) → *Đến Phòng 705* → bấm **Đã tới nơi**.
- (Tùy chọn) Bấm **Tránh cầu thang** để cho thấy tuyến xe lăn khác tuyến thường.

## 6. Cho xe ra (~45 s)

Trang **Xe của tôi**: thẻ xe có biển số, mã vé, ô đỗ, thời gian đỗ, **phí tạm tính** (miễn phí 10 phút đầu, sau đó 15.000 đ giờ đầu).
1. (Tùy chọn) **Dẫn đường tới xe** — chỉ đường đi bộ ngược từ phòng về ô.
2. Bấm **Lấy xe ra** → chọn cổng ra → **Xác nhận ra cổng** → hộp **Hoàn tất phiên gửi xe** (giờ vào/ra, phí).
3. Bản đồ: ô trở lại màu xanh (FREE).

Cắt sang pgAdmin:
```sql
SELECT * FROM ops.slot_status_log ORDER BY 1 DESC LIMIT 3;   -- FREE → RESERVED → OCCUPIED → FREE
```

## Kết (~15 s)

Mở **Điều hành** (đăng nhập `vanhanh / VanHanh@2026`): lượt vào/ra và doanh thu hôm nay đã tăng.
