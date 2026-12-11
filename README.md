# ParkGo 3D — Ứng dụng GIS 3D quản lý bãi đỗ xe & tòa nhà nhiều tầng (Indoor GIS)

> **Đề tài:** Xây dựng CSDL không gian trong nhà nhiều tầng, tìm chỗ trống và chỉ đường.
> **Mô hình:** Indoor GIS · Mô hình mạng (Network) · LOD (Level of Detail).
> **Đối tượng:** BCONS Green Topaz — 2 tầng hầm (B1, B2 · 424 ô đỗ) + 13 tầng tháp + mái.

## 1. Cấu trúc thư mục

```
Database/
├── db/                         CSDL PostgreSQL + PostGIS
│   ├── sql/
│   │   ├── 00_extensions.sql   extension, schema, enum, role
│   │   ├── 01_indoor_model.sql Mô hình Indoor GIS + LOD (building/level/space/parking_slot)
│   │   ├── 02_network_model.sql Mô hình mạng 3D (node/edge, chi phí, Dijkstra, topo)
│   │   ├── 03_operations.sql   IoT (LOD3), xe, phiên gửi xe, nhật ký, khóa khu vực
│   │   ├── 04_parking_logic.sql Nghiệp vụ 8 bước: cấp chỗ, giữ chỗ, cảm biến, xe ra, trả chỗ
│   │   ├── 05_api.sql          Lớp API cho PostgREST: nhóm công khai / vận hành / quản trị
│   │   ├── 06_security.sql     Tài khoản nhân viên, đăng nhập JWT, GRANT theo vai trò
│   │   └── 07_reporting.sql    View tiếng Việt (WGS84) cho pgAdmin/QGIS: baocao.tong_quan, lod*, chi_duong…
│   ├── seed/
│   │   ├── 10_seed_building.sql  (SINH TỰ ĐỘNG) hình học tòa nhà, ô đỗ, mạng, thiết bị
│   │   ├── 20_seed_demo_ops.sql  xe cư dân / vãng lai & phiên gửi xe mẫu, lịch sử 24h
│   │   └── 30_seed_staff.sql     tài khoản nhân viên demo (đổi mật khẩu khi triển khai)
│   ├── init/00_init.sh         khởi tạo trong Docker
│   ├── install.ps1             cài vào PostgreSQL có sẵn trên Windows
│   └── schema.sql              (bản cũ — đã được thay bằng db/sql/*)
├── frontend/                   Web app (Vite + Three.js, JavaScript thuần, ES modules)
├── tools/
│   ├── layout/building-layout.mjs  số hóa mặt bằng từ Floor_Pic (toạ độ pixel)
│   ├── generate-seed.mjs       sinh seed SQL + building.json từ cùng một đặc tả
│   ├── test-db.mjs             kiểm thử toàn bộ SQL trên PostGIS nhúng (PGlite)
│   ├── blender/export_web.py   xuất mô hình Blender → GLB cho web (khớp toạ độ CSDL, nén Draco)
│   └── test-positioning.mjs    kiểm thử định vị trong nhà (PDR + bám tuyến)
├── Floor_Pic/                  ảnh mặt bằng render từ Blender (nguồn số hóa)
├── docs/ARCHITECTURE.md        kiến trúc, ERD, luồng nghiệp vụ
└── docker-compose.yml          PostGIS + PostgREST
```

## 2. Chạy nhanh

### a) Demo không cần CSDL (dữ liệu sinh từ cùng đặc tả, nghiệp vụ chạy trong trình duyệt)

```powershell
cd frontend; npm install; npm run dev
```

Mở http://localhost:5173 — người dân dùng ngay **Bản đồ · Gửi xe · Chỉ đường · Xe của tôi · Tiện ích · Sơ tán** không cần đăng nhập; **Điều hành** và **Dữ liệu & TK** cần đăng nhập (mục *Quản lý*).

### b) Chạy với PostGIS thật (Docker)

```powershell
docker compose up -d
```

Tạo file `frontend/.env` (xem `.env.example`) với dòng `VITE_API_URL=/api`, rồi `npm run dev`. Vite proxy `/api` → PostgREST `http://localhost:3000`. Không có Docker: cài PostgreSQL + PostGIS rồi chạy `.\db\install.ps1` và khởi động PostgREST với `db-schemas=api`, `db-anon-role=web_anon`.

**PostgREST trên Windows không Docker:** đặt `postgrest.exe` (bản windows-x86-64 trên GitHub releases) và `postgrest.conf` vào `tools/postgrest/` (cả hai bị `.gitignore` vì chứa bí mật), rồi chạy `.\tools\postgrest\start.ps1`. `jwt-secret` trong conf phải trùng `SELECT jwt_secret FROM auth.settings`.

- **Tài liệu API (Swagger):** http://localhost:5173/swagger.html — PostgREST tự sinh từ schema `api`.
- **Làm mới dữ liệu demo về giờ hiện tại:** `.\db\reset-demo.ps1` (xóa xe/phiên/nhật ký rồi seed lại).
- **CSDL đã cài từ trước:** chạy các file trong `db/migrations/` (pgAdmin hoặc `psql -f`) để nhận bản sửa mới; bản cài mới từ `db/sql/*` đã có sẵn.
- **Kịch bản quay demo:** [docs/KICH_BAN_DEMO.md](docs/KICH_BAN_DEMO.md).

### b2) Deploy lên Render (một container: PostGIS + PostgREST + web)

Render Dashboard → **New → Blueprint** → chọn repo → **Apply** (đọc `render.yaml`, build `deploy/Dockerfile`, tự sinh mật khẩu & JWT secret). Gói free: server ngủ sau ~15 phút không truy cập, lần mở đầu khởi động lại 1–2 phút và **CSDL nạp lại dữ liệu demo từ đầu** — mở trang vài phút trước khi demo.

### b3) CSDL trên Neon (dữ liệu lưu lâu dài, mở bằng pgAdmin)

1. Tạo project ở [neon.tech](https://neon.tech) (gói free). Trong *Connection details* lấy **Host** (bản *không* có `-pooler` — PostgREST cần LISTEN), user `neondb_owner` và mật khẩu.
2. Nạp schema + dữ liệu từ máy bạn (PowerShell):
   ```powershell
   $env:PGPASSWORD = '<mật khẩu neondb_owner>'; $env:PGSSLMODE = 'require'
   .\db\install.ps1 -DbHost <host Neon> -User neondb_owner -Database parkgo
   psql -h <host Neon> -U neondb_owner -d parkgo -c "ALTER ROLE authenticator PASSWORD '<mật khẩu mới>'"
   psql -h <host Neon> -U neondb_owner -d parkgo -tAc "SELECT jwt_secret FROM auth.settings"
   ```
3. Render → service `parkgo` → **Environment**:
   - `DATABASE_URL` = `postgres://authenticator:<mật khẩu mới>@<host Neon>/parkgo?sslmode=require`
   - `JWT_SECRET` = chuỗi vừa in ở bước 2
   → **Save, rebuild and deploy**.
4. pgAdmin → *Register Server* với host Neon, user `neondb_owner`, SSL mode *Require*. Thao tác trên web deploy sẽ thấy ngay trong DB này.

### c) Kiểm thử CSDL (không cần cài PostgreSQL)

```powershell
cd tools; npm install; npm run test:db
```

23 kịch bản, gồm nghiệp vụ (topo mạng, ưu tiên ô EV, 3 xe vào không trùng ô, cảm biến, tính phí, chỉ đường, sơ tán, khóa khu vực) và **phân quyền** (khách vãng lai gửi xe chỉ bằng biển số, cư dân bắt buộc họ tên/SĐT/căn hộ, mã vé, người dân không đọc được nhật ký/bảng gốc, JWT hợp lệ, vận hành không quản lý được tài khoản, tài khoản bị khóa không đăng nhập được).

### d) Sửa mặt bằng → sinh lại dữ liệu

Sửa `tools/layout/building-layout.mjs` rồi chạy `node tools/generate-seed.mjs` — cập nhật đồng thời `db/seed/10_seed_building.sql` và `frontend/src/data/building.json` (kèm kiểm tra liên thông đồ thị).

## 3. Ba mô hình của đề tài trong CSDL

| Mô hình | Bảng / hàm | Ghi chú |
|---|---|---|
| **Indoor GIS** | `indoor.building` → `indoor.level` → `indoor.space` (CellSpace) → `indoor.parking_slot` | `PolygonZ` tại cao độ sàn, đùn theo `height_m`; trigger kiểm tra Z = cao độ tầng, tâm ô nằm trong footprint |
| **Mạng** | `net.node` (State), `net.edge` (Transition, `LineStringZ`), `net.edge_cost()` | Đồ thị đối ngẫu IndoorGML; chi phí theo giây cho DRIVING / WALKING / ACCESSIBLE / EVACUATION; `pgr_dijkstra` nếu có pgRouting, ngược lại Dijkstra PL/pgSQL |
| **LOD** | LOD0 `building.footprint+height` · LOD1 `level` · LOD2 `space`/`parking_slot` · LOD3 `iot.device` | `indoor.v_lod_features`, `indoor.model_asset` (GLB + ngưỡng khoảng cách camera) |

Hệ toạ độ: SRID 0 = hệ cục bộ theo mét (X Đông, Y Bắc, Z cao độ); điểm neo WGS84 ở `building.anchor_wgs84`.

## 4. Flow 8 bước ↔ mã nguồn

| Bước | CSDL | Frontend |
|---|---|---|
| 1. Xe vào | `ops.check_in()` (biển số, app) · `ops.vehicle_entry()` (thẻ RFID cư dân, thiết bị cổng) | Gửi xe → nhập biển số |
| 2. Tìm chỗ trống | `ops.rank_free_slots()` + `net.slot_travel_cost` | Tìm chỗ — danh sách gợi ý |
| 3. Giữ chỗ FREE→RESERVED | `ops.allocate_slot()` (`FOR UPDATE SKIP LOCKED`) + mã vé | "Giữ 15 phút" / "Gửi xe & dẫn đường" |
| 4. Tính tuyến | `net.shortest_path()`, `api.route()` | `services/routingService.js` |
| 5. Hiển thị chỉ đường | — | Chỉ đường (HUD, tuyến 3D đa tầng) |
| 6. Đỗ xong RESERVED→OCCUPIED | `iot.ingest_sensor()` → `ops.confirm_parked()` | "Tôi đã đỗ xe" / Dashboard "Cảm biến: có xe" |
| 7. Xe ra, tính phí | `ops.complete_session()`, `ops.calc_fee()` (biển số + mã vé / RFID / nhân viên) | Xe của tôi → "Lấy xe ra" · Dashboard |
| 8. Trả chỗ OCCUPIED→FREE | `ops.slot_vacated()` / `vehicle_exit()` | trạng thái cập nhật realtime trên bản đồ |

Nhiều xe vào cùng lúc: Dashboard → **"3 xe vào cùng lúc"** (mỗi xe nhận một ô khác nhau, ô lập tức RESERVED).

## 5. Phân quyền

| Đối tượng | Đăng nhập | Role CSDL | Được làm gì |
|---|---|---|---|
| Người dân / khách gửi xe | **Không** | `web_anon` | Xem bản đồ & trạng thái ô (không kèm biển số), tìm chỗ, chỉ đường, sơ tán. **Gửi xe**: khách vãng lai chỉ nhập **biển số**; cư dân nhập thêm **họ tên, SĐT, căn hộ**. Nhận **mã vé** 6 ký tự — dùng biển số + mã vé để xem / hủy / lấy xe (kể cả từ thiết bị khác). Tìm xe theo biển số chỉ trả vị trí. |
| Nhân viên vận hành | Có | `operator` | + Dashboard, nhật ký vào/ra kèm thông tin chủ xe, cảm biến, mở barrier theo biển số/RFID, đổi trạng thái ô, khóa khu vực |
| Quản trị hệ thống | Có | `gis_admin` | + Dữ liệu không gian (LOD, mạng, topology), tạo / khóa / đặt lại mật khẩu tài khoản nhân viên |

- Phân quyền **thực thi trong PostgreSQL** (`db/sql/06_security.sql`): thu hồi mọi quyền mặc định, chỉ `GRANT` đúng view/hàm cho từng role; hàm công khai là `SECURITY DEFINER` nên người dân không chạm được bảng gốc. Giao diện chỉ ẩn/hiện menu và chặn trang (`domain/auth/roles.js`, route guard).
- Đăng nhập: `api.login` kiểm mật khẩu bcrypt (pgcrypto), trả **JWT HS256** do CSDL ký; PostgREST đọc claim `role` để `SET ROLE`. Bí mật JWT ở `auth.settings` phải trùng `PGRST_JWT_SECRET` (docker-compose tự đồng bộ qua biến `JWT_SECRET`). Phiên đăng nhập lưu `sessionStorage` (đóng tab là đăng xuất), hạn 8 giờ.
- Tài khoản demo (`30_seed_staff.sql`, **đổi khi triển khai**): `admin / Admin@2026` (quản trị), `vanhanh / VanHanh@2026`, `baove / BaoVe@2026` (vận hành). Vé demo: `51K-889.26` + `AN705K`.

## 6. Frontend — tổ chức module

```
frontend/src/
├── main.js                  khởi động: nguồn dữ liệu → mô hình → bản đồ → router
├── config.js                cấu hình từ .env
├── core/                    store (pub/sub), router hash, DOM helper, định dạng
├── domain/                  nghiệp vụ thuần (không phụ thuộc UI)
│   ├── model/BuildingModel  chỉ mục không gian + đồ thị kề
│   ├── routing/             costModel (đồng bộ SQL), dijkstra, instructions (turn-by-turn)
│   └── parking/             trạng thái/loại ô, bảng giá
├── services/                adapters (PostgREST | local) + parking/routing service + simulator IoT
│   └── positioning/         định vị trong nhà: PDR (bước chân + la bàn), bám tuyến, GPS, mô phỏng, giọng nói
├── gis/                     SceneView (Three.js), mapHost, PlanView2D (SVG)
│   └── layers/              Building (LOD0–3), Floor (trong nhà), SlotInstances, Route, Marker, Device, User, Network
├── ui/                      component dùng chung (FloorSwitcher, MapControls, BottomSheet…) + charts SVG
├── pages/<màn hình>/        mỗi màn hình Stitch = 1 thư mục (JS + CSS riêng); login/ cho bộ phận quản lý
└── styles/                  design tokens (#FFC107, Be Vietnam Pro), layout, components
```

Frontend chỉ phụ thuộc hợp đồng dữ liệu của schema `api`; adapter cục bộ tái hiện đúng các hàm `ops.*` để demo offline.

## 7. Mô hình Blender và 4 mức LOD hiển thị

```powershell
blender -b ..\bcons-green-topaz-detailed.blend --python tools\blender\export_web.py -- --out frontend\public\models
```

`export_web.py` xuất 2 file GLB nén Draco vào `frontend/public/models/`:

| File | Nội dung | Kích thước |
|---|---|---|
| `building_lod2.glb` | vỏ 13 tầng căn hộ, tầng 1 shophouse, mái, 2 tầng hầm, mặt đất | ~55 nghìn mặt · 0,5 MB |
| `building_detail.glb` | nội thất (giản lược Decimate), thiết bị mái, thiết bị an toàn, vạch sơn | ~216 nghìn mặt · 2,3 MB |

Không xuất ô tô / xe máy (~5,8 triệu mặt): xe trên web vẽ theo trạng thái ô thời gian thực trong CSDL.
Toạ độ được khớp về hệ cục bộ CSDL khi xuất (tháp theo `building.footprint`, hầm theo `building.podium`,
cao độ tuyến tính từng đoạn theo cao độ sàn) — xem `building_meta.json`.

Hiển thị trên web — tự chọn theo **độ cao camera so với mặt đất** (tòa nhà cao ~45 m), hoặc chọn tay ở nút *Mức chi tiết*.
Nhãn ở đầu bản đồ hiện LOD đang dùng kèm độ cao camera; ngưỡng có vùng đệm ±8 m để không nhấp nháy:

| Mức | Nội dung biểu diễn | Mục đích sử dụng | Độ cao camera | Trên bản đồ |
|---|---|---|---|---|
| LOD 0 | Dấu chân công trình và phạm vi khu đất | Định vị tổng thể và chọn công trình | trên 300 m | `building.footprint` + khối đế vẽ phẳng trên mặt đất |
| LOD 1 | Khối công trình và khối tầng đơn giản | Quan sát cấu trúc chiều đứng | 180–300 m | vỏ từng tầng từ Blender, một màu (thiếu GLB: khối tầng đùn từ CSDL) |
| LOD 2 | Mặt bằng tầng, vùng đỗ, hành lang, lối dốc | Quản lý và phân tích mạng | 100–180 m | cắt mở tầng đang xem; vùng/phòng, nhãn cổng–thang–lối thoát, mạng đường đi |
| LOD 3 | Ô đỗ, cửa, cột, thiết bị và chi tiết cần thiết | Dẫn đường cục bộ và vận hành | 0–100 m, chế độ 2D | thêm ô đỗ + xe thời gian thực, cột, cửa, barie, nội thất, thiết bị IoT |

Cùng cách đánh số LOD0–3 với CSDL (`indoor.v_lod_features`) và trang Quản trị.
Mesh GLB được gộp theo vật liệu khi nạp (`gis/three/bake.js`) để giảm draw call.
Đổi ngưỡng ở `frontend/src/config.js` → `lod: { detailBelow, planBelow, blockBelow, hysteresis }`.

## 8. Dẫn đường trực tiếp (kiểu GPS)

Màn hình *Chỉ đường* → **Bắt đầu**: chấm vị trí di chuyển theo thiết bị thật, camera bám theo, bước tiếp theo
tự hiện khi đi tới, đọc hướng dẫn bằng giọng nói, đi lệch tuyến thì *Tìm lại*.

| Nguồn vị trí | Dùng khi | Cách hoạt động |
|---|---|---|
| Cảm biến | đi bộ trong nhà, tầng hầm | gia tốc kế đếm bước (Weinberg) + con quay & la bàn, bám theo tuyến, chờ ở góc rẽ |
| GPS | sân, cổng, ngoài trời | Geolocation → đổi WGS84 sang hệ cục bộ (nghịch đảo `indoor.to_wgs84`), chiếu lên tuyến |
| Mô phỏng | demo trên máy tính | tự chạy theo tuyến, tốc độ ×1/×2/×4 |

Chuyển tầng (thang máy / thang bộ) cần bấm xác nhận vì trình duyệt không đọc được áp kế.
Điện thoại chỉ cho dùng cảm biến / GPS khi trang mở qua **HTTPS** (hoặc `localhost`):

1. `npm run dev` trong `frontend/` — server dev chạy HTTPS (chứng chỉ tự ký) và mở trên mạng LAN.
2. Điện thoại vào cùng Wi-Fi, mở địa chỉ *Network* mà Vite in ra (VD `https://192.168.1.16:5173`),
   bỏ qua cảnh báo chứng chỉ (*Nâng cao → Tiếp tục*).
3. Lần đầu Windows hỏi tường lửa cho Node.js → cho phép **Mạng riêng (Private)**.

`npm run dev:http` chạy HTTP thường (khi không cần thử trên điện thoại).
