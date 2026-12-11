# Kịch bản quay demo — bản deploy (Render + Neon), thấy đủ 3 lớp

Luồng: **gửi xe → giữ chỗ → dẫn đường → đỗ xe → lên phòng → cho xe ra → nhân viên đăng nhập**.
Mỗi bước đi đủ 3 nhịp, đúng mô hình 3 lớp (Chương 7):

| Nhịp | Lớp | Quay ở đâu |
|---|---|---|
| ① | **Trình bày** | thao tác trên web (bản đồ 3D, form) |
| ② | **Nghiệp vụ** | DevTools → tab **Network**: request `POST /api/rpc/…` mà web vừa gửi, payload và JSON trả về |
| ③ | **Dữ liệu** | Neon SQL Editor: bản ghi vừa đổi trong PostgreSQL / PostGIS |

Thời lượng gợi ý: 8–9 phút. Quay toàn màn hình 1440×900 trở lên (OBS hoặc Xbox Game Bar `Win+Alt+R`).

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

**c) Mở sẵn 3 tab trình duyệt:**

| Tab | Địa chỉ | Lớp |
|---|---|---|
| 1 | `<WEB>` + **DevTools** (F12) | Trình bày + Nghiệp vụ |
| 2 | Neon Console → project **parkgo** → **SQL Editor**, ô chọn database đổi sang **`parkgo`** (mặc định là `neondb` — trống) | Dữ liệu |
| 3 | `<WEB>/swagger.html` (danh mục API, dùng ở phần mở đầu) | Nghiệp vụ |

**d) Cài DevTools ở tab 1** để người xem đọc được:
- Dock DevTools **bên phải** (⋮ → Dock side), kéo rộng ~40% màn hình; `Ctrl` + `+` hai lần để chữ to.
- Tab **Network** → ô Filter gõ **`rpc`** (ẩn request `slot_states` tự gọi mỗi 3 giây) → tích **Preserve log**.
- Bấm vào một request → panel bên cạnh có **Payload** (tham số gửi đi) và **Response / Preview** (JSON trả về).

**e) Dán sẵn vào SQL Editor (tab 2):**

```sql
-- (A) xe đang gửi
SELECT bien_so, loai_khach, o_do, tang, trang_thai, ma_ve, vao_luc, phi_tam_tinh_vnd
FROM baocao.xe_dang_gui WHERE bien_so = '<BIỂN SỐ>';

-- (B) nhật ký trạng thái ô — mới nhất lên đầu
SELECT changed_at, slot_id, old_status, new_status, source
FROM ops.slot_status_log ORDER BY changed_at DESC LIMIT 3;

-- (C) chạy lại đúng truy vấn pgRouting mà API dẫn đường dùng
--     thay <from_node>, <to_node> bằng số trong Payload của request rpc/route
SELECT count(*) AS so_doan, round(max(agg_cost)::numeric, 1) AS tong_giay
FROM net.shortest_path(<from_node>, ARRAY[<to_node>]::bigint[], 'DRIVING');

-- (D) quyền trên view vận hành
SELECT grantee, privilege_type FROM information_schema.role_table_grants
WHERE table_schema = 'api' AND table_name = 'dashboard_kpi'
  AND grantee IN ('web_anon', 'operator', 'gis_admin');
```

**f) Kiểm tra nhanh:** góc dưới thanh trái web ghi **PostGIS · PostgREST** (không phải "Demo offline").
Chạy thử trọn luồng **một lần** bằng biển số khác biển số quay thật, rồi xóa log Network (biểu tượng 🚫).

---

## Mở đầu — giới thiệu 3 lớp (~60 s)

1. **Tab 1, chưa mở DevTools** — bản đồ 3D tòa nhà BCONS Green Topaz.
   > "Lớp **Trình bày**: web Three.js chạy trên trình duyệt, deploy trên Render. Web chỉ hiển thị và gửi yêu cầu, không chứa nghiệp vụ."
2. **Mở DevTools → Network, tạm xóa filter `rpc`** — các dòng `slot_states` hiện đều đặn mỗi 3 giây.
   > "Web nói chuyện với lớp dưới **chỉ qua HTTP/JSON** tại `/api` — đây là trạng thái ô đỗ thời gian thực." Gõ lại filter `rpc`.
3. **Tab 3 (Swagger)** — cuộn qua danh sách endpoint (`/rpc/check_in`, `/rpc/route`, `/rpc/check_out`…).
   > "Lớp **Nghiệp vụ**: PostgREST sinh REST API từ schema `api`. Mỗi endpoint là một hàm, gọi xuống các hàm nghiệp vụ `ops.*` (cấp chỗ, tính phí) và `net.*` (tìm đường). Tham số truyền có kiểu nên tránh SQL injection."
4. **Tab 2 (Neon)** — chạy `SELECT * FROM baocao.tong_quan;`
   > "Lớp **Dữ liệu**: PostgreSQL + PostGIS + pgRouting trên Neon — 16 tầng, 424 ô đỗ, mạng 2.286 node. Server web có khởi động lại, dữ liệu vẫn ở đây."

> "Giờ đi qua một lượt gửi xe; mỗi thao tác sẽ thấy cả 3 lớp."

---

## 1. Gửi xe (~70 s)

**① Trình bày** — tab 1 → trang **Gửi xe**: nhập `<BIỂN SỐ>` · **Khách vãng lai** · **Cổng G1 (Đông)** · **Ô tô** · Điểm đến **Phòng 705**. Chỉ vào danh sách **Ô trống gợi ý** (thẻ "Tốt nhất").

**② Nghiệp vụ** — Network vừa có **`rank_slots`** → bấm vào:
- *Payload*: `gate: "G1"`, `vehicle_type: "CAR"`, `destination: …`
- *Preview*: danh sách ô, mỗi ô có thời gian lái + thời gian đi bộ.
> "Xếp hạng do API tính: thời gian lái từ cổng tới ô cộng thời gian đi bộ từ ô tới phòng, trên mạng đường đi trong nhà."

Bấm **Gửi xe & dẫn đường** → Network có **`check_in`** → bấm vào:
- *Payload*: biển số, cổng, điểm đến.
- *Preview*: `slot_id`, `status: "RESERVED"`, `ticket_code` (mã vé 6 ký tự), `reservation_expires_at`.
> "Hàm `check_in` khóa ô bằng `FOR UPDATE SKIP LOCKED` — nhiều xe vào cùng lúc không bị cấp trùng ô."

**③ Dữ liệu** — tab 2, chạy **(A)** → đúng biển số, ô đỗ, `trang_thai = RESERVED`, `ma_ve` **trùng `ticket_code`** vừa thấy trong Network.
> "Request đi từ web, qua API, và bản ghi đã nằm trong CSDL trên Neon."

## 2. Dẫn đường (~75 s)

**① Trình bày** — tab 1 → **Bắt đầu dẫn đường**. HUD trên cùng: bước hiện tại, quãng đường còn lại, thanh tiến độ.
- **Bước tiếp** qua: *Qua Cổng G1 – quẹt thẻ RFID* → *Theo ramp xuống Tầng hầm B1* → *Lái thẳng … rồi rẽ …*.
- **Toàn tuyến** → tuyến 3D đi qua nhiều tầng.

**② Nghiệp vụ** — Network có **2 request `route`**: một với `mode: "DRIVING"` (cổng → ô), một với `mode: "WALKING"` (ô → phòng). Bấm request DRIVING:
- *Payload*: `from_node`, `to_nodes`, `mode`.
- *Preview*: `total_cost_s` (tổng giây lái), `length_m`, và `path` — chuỗi đoạn kèm `geometry` 3D. Web chỉ vẽ lại, không tự tính đường.

**③ Dữ liệu** — tab 2, chép `from_node` và số trong `to_nodes` từ Payload vào câu **(C)** → chạy → `tong_giay` **bằng `total_cost_s`** vừa thấy trong Network.
> "Đây chính là truy vấn pgRouting mà API gọi — tìm đường chạy ngay trong CSDL, trên mạng 2.286 node."

**Thêm (~20 s) — LOD:** nhãn đầu bản đồ (VD *LOD4 Nội thất · 41 m*), cuộn chuột ra xa → LOD3 Kiến trúc (>100 m) → LOD2 Có mái (>180 m) → LOD1 Khối (>300 m) → LOD0 Dấu chân (>450 m).
> "Mức chi tiết theo CityGML tự đổi theo độ cao camera: gần thì thấy ô đỗ, xa chỉ còn dấu chân công trình."

*(Tùy chọn, ~20 s)* Khung **Dẫn đường trực tiếp** → **Mô phỏng** → **Bắt đầu**: chấm vị trí tự chạy theo tuyến.

## 3. Đỗ xe (~40 s)

**① Trình bày** — tới bước **Đỗ vào ô …** → thẻ **Đã vào ô đỗ?** → **Tôi đã đỗ xe**. Màu ô trên bản đồ đổi.

**② Nghiệp vụ** — Network có **`confirm_my_parking`** → *Preview*: `status: "PARKED"`, có `parked_at`.
> "Thực tế cảm biến siêu âm báo xe vào ô qua API `sensor_update`; ở đây người lái tự xác nhận."

**③ Dữ liệu** — tab 2 chạy lại **(A)** → `trang_thai = PARKED`.

## 4. Lên phòng (~30 s)

**① Trình bày** — tiếp tục **Bước tiếp**: *Đi thẳng tới Thang máy A* → *Đi Thang máy A lên Tầng 7* (bản đồ tự chuyển tầng) → *Đến Phòng 705* → **Đã tới nơi**.
> "Đoạn đi bộ này lấy từ request `route` WALKING lúc nãy — một tuyến xuyên tầng qua thang máy."

*(Tùy chọn)* **Tránh cầu thang** → Network có `route` mới với `mode: "ACCESSIBLE"` → tuyến cho xe lăn khác tuyến thường.

## 5. Cho xe ra (~70 s)

**① Trình bày** — tab 1 → **Xe của tôi**: biển số, mã vé, ô đỗ, thời gian đỗ, **phí tạm tính**. Bấm **Lấy xe ra** → chọn cổng → **Xác nhận ra cổng** → hộp **Hoàn tất phiên gửi xe**. Ô trên bản đồ về màu xanh.

**② Nghiệp vụ** — Network có **`check_out`** → *Payload*: biển số + mã vé + cổng; *Preview*: `status: "COMPLETED"`, `exited_at`, **`fee_vnd`**.
> "Phí do hàm nghiệp vụ trong CSDL tính (miễn phí 10 phút đầu, sau đó 15.000 đ giờ đầu) — web chỉ hiển thị con số trả về."

**③ Dữ liệu** — tab 2 chạy **(B)** → 3 dòng mới nhất của ô vừa dùng:

| old_status → new_status | source |
|---|---|
| FREE → RESERVED | ALLOCATOR |
| RESERVED → OCCUPIED | APP |
| OCCUPIED → FREE | EXIT |

> "Toàn bộ vòng đời ô đỗ được ghi vết trong CSDL." Chạy lại **(A)** → không còn dòng nào.

## 6. Phân quyền xuyên 3 lớp (~60 s)

**② Nghiệp vụ, chưa đăng nhập** — mở tab mới gõ `<WEB>/api/dashboard_kpi` →
`{"code":"42501", "message":"permission denied for view dashboard_kpi"}` (HTTP 401).
> "Người lạ gọi thẳng API vận hành bị từ chối."

**① Trình bày** — tab 1 → **Quản lý** → đăng nhập `vanhanh / VanHanh@2026` → **Điều hành**: lượt vào/ra và doanh thu hôm nay đã tăng, sơ đồ tầng hầm thời gian thực.

**② Nghiệp vụ** — Network: **`login`** → *Preview*: `token` (JWT). Bỏ filter `rpc`, bấm request **`dashboard_kpi`** → *Headers* → `Authorization: Bearer …` → lần này trả 200.
> "Token do chính CSDL ký; PostgREST đọc token và chuyển sang role `operator`."

**③ Dữ liệu** — tab 2 chạy **(D)** → chỉ `operator` có `SELECT`, `web_anon` (khách) không có.
> "Quyền nằm ở lớp dữ liệu bằng role và GRANT, nên dù gọi qua web hay gọi thẳng API đều bị kiểm tra như nhau."

## Kết (~20 s)

> "Tóm lại: web chỉ trình bày; mọi nghiệp vụ — cấp chỗ, tìm đường, tính phí, phân quyền — đi qua API PostgREST và chạy trong PostgreSQL/PostGIS/pgRouting trên Neon."

*(Tùy chọn)* Tab 2 → `SELECT * FROM baocao.lod2_o_do LIMIT 20;` → bấm biểu tượng bản đồ ở cột `hinh_hoc` (WGS84) để thấy ô đỗ trên nền bản đồ.

---

## Sự cố thường gặp

| Hiện tượng | Xử lý |
|---|---|
| Web quay vòng ~1 phút khi mở | Render đang thức dậy — chờ, hoặc mở trước như bước 0b |
| Web ghi **Demo offline** | Bản build thiếu `VITE_API_URL` — kiểm tra lại deploy |
| Network trống dù đã bấm | Filter đang gõ sai, hoặc DevTools mở sau khi bấm — bật **Preserve log** và mở DevTools trước |
| Network ngập dòng `slot_states` | Gõ `rpc` vào ô Filter |
| Neon báo *relation … does not exist* | Ô chọn database đang là `neondb` → đổi sang `parkgo` |
| Câu (C) trả 0 dòng | Chép nhầm node — lấy đúng `from_node` và số trong `to_nodes` của request `route` có `mode: "DRIVING"` |
| Gửi xe báo biển số đang gửi | Biển số đã dùng hôm đó → đổi biển số, hoặc chạy lại bước 0a |
| Render lỗi / không kịp | Quay bản chạy trên máy: `.\tools\postgrest\start.ps1` + `cd frontend; npm run dev` → `https://localhost:5173`, câu SQL chạy trong pgAdmin DB `parkgo`; request trong Network khi đó là `localhost:5173/api/rpc/…` |
