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
│   │   ├── 05_api.sql          Hàm/view nghiệp vụ (schema api) mà backend gọi: công khai / vận hành / quản trị
│   │   ├── 06_security.sql     Tài khoản nhân viên, đăng nhập JWT, GRANT theo vai trò
│   │   └── 07_baocao.sql       View tiếng Việt (WGS84) cho pgAdmin/QGIS: baocao.tong_quan, lod*, chi_duong…
│   ├── seed/
│   │   ├── 10_seed_building.sql  (SINH TỰ ĐỘNG) hình học tòa nhà, ô đỗ, mạng, thiết bị
│   │   ├── 20_seed_demo_ops.sql  xe cư dân / vãng lai & phiên gửi xe mẫu, lịch sử 24h
│   │   └── 30_seed_staff.sql     tài khoản nhân viên demo (đổi mật khẩu khi triển khai)
│   ├── init/00_init.sh         khởi tạo trong Docker
│   ├── install.ps1             cài vào PostgreSQL có sẵn trên Windows
│   └── schema.sql              (bản cũ — đã được thay bằng db/sql/*)
├── backend/                    REST API Node + Express: routes → controllers → services → CSDL
├── frontend/                   Web app (Vite + Three.js, JavaScript thuần, ES modules)
├── tools/
│   ├── layout/building-layout.mjs  số hóa mặt bằng từ Floor_Pic (toạ độ pixel)
│   ├── generate-seed.mjs       sinh seed SQL + building.json từ cùng một đặc tả
│   ├── test-db.mjs             kiểm thử toàn bộ SQL trên PostGIS nhúng (PGlite)
│   └── blender/export_lod.py   xuất mô hình Blender thành GLB LOD0/1/2
├── Floor_Pic/                  ảnh mặt bằng render từ Blender (nguồn số hóa)
├── docs/ARCHITECTURE.md        kiến trúc, ERD, luồng nghiệp vụ
├── render.yaml                 deploy Render (web + API), CSDL trên Neon
└── docker-compose.yml          PostGIS + backend Express
```

## 2. Chạy nhanh

### a) Demo không cần CSDL (dữ liệu sinh từ cùng đặc tả, nghiệp vụ chạy trong trình duyệt)

```powershell
cd frontend; npm install; npm run dev
```

Mở http://localhost:5173 — người dân dùng ngay **Bản đồ · Gửi xe · Chỉ đường · Xe của tôi · Tiện ích · Sơ tán** không cần đăng nhập; **Điều hành** và **Dữ liệu & TK** cần đăng nhập (mục *Quản lý*).

### b) Chạy với PostGIS thật — kiến trúc 3 lớp

```
Trình bày  frontend/ (Vite + Three.js)  ──HTTP/JSON /api──►  Nghiệp vụ  backend/ (Node + Express)  ──SQL có tham số──►  Dữ liệu  PostgreSQL + PostGIS + pgRouting
```

**Trên Windows (PostgreSQL đã cài, CSDL đã nạp bằng `.\db\install.ps1`):**

```powershell
cd backend; npm install
copy .env.example .env      # điền JWT_SECRET = SELECT jwt_secret FROM auth.settings;
npm start                   # cửa sổ 1: API http://localhost:3000/api
cd ..\frontend; npm run dev # cửa sổ 2: web http://localhost:5173 (frontend/.env: VITE_API_URL=/api)
```

**Bằng Docker:** `docker compose up -d` (PostGIS + backend), rồi chạy frontend như trên.

- **Backend** (`backend/src/`): `routes/` bảng định tuyến REST theo nhóm quyền → `controllers/` kiểm tra input, mã HTTP → `services/` gọi hàm nghiệp vụ `api.*` trong CSDL bằng truy vấn có tham số (`$1, $2…`, chống SQL injection) → `db.js` mỗi request một transaction, `SET LOCAL ROLE` theo JWT (`web_anon` / `operator` / `gis_admin`) nên GRANT trong CSDL vẫn là lớp bảo vệ cuối.
- **Tài liệu API (Swagger):** http://localhost:5173/swagger.html — sinh từ chính bảng định tuyến (`/api/openapi.json`).
- **Kiểm thử API:** `cd backend; $env:TEST_DATABASE_URL='postgres://authenticator:...@localhost:5432/<CSDL thử>'; npm test` — luồng gửi xe → đỗ → lấy xe, kiểm tra input, SQL injection, phân quyền. **Ghi dữ liệu** → dùng bản sao CSDL, không chạy trên CSDL demo.
- **Làm mới dữ liệu demo về giờ hiện tại:** `.\db\reset-demo.ps1` (xóa xe/phiên/nhật ký rồi seed lại).
- **CSDL đã cài từ trước:** chạy các file trong `db/migrations/` (pgAdmin hoặc `psql -f`) để nhận bản sửa mới; bản cài mới từ `db/sql/*` đã có sẵn.
- **Kịch bản quay demo:** [docs/KICH_BAN_DEMO.md](docs/KICH_BAN_DEMO.md).

### b2) Deploy: Render (web + API) + Neon (CSDL)

1. **CSDL trên Neon** (gói free, có PostGIS/pgRouting, dữ liệu lưu lâu dài, mở bằng pgAdmin). Lấy *Host* **không** có `-pooler`, user `neondb_owner`, mật khẩu, rồi nạp:
   ```powershell
   $env:PGPASSWORD = '<mật khẩu neondb_owner>'; $env:PGSSLMODE = 'require'
   .\db\install.ps1 -DbHost <host Neon> -User neondb_owner -Database parkgo
   psql -h <host Neon> -U neondb_owner -d parkgo -c "ALTER ROLE authenticator PASSWORD '<mật khẩu mới>'"
   psql -h <host Neon> -U neondb_owner -d parkgo -tAc "SELECT jwt_secret FROM auth.settings"
   ```
2. **Render** → **New → Blueprint** → chọn repo → **Apply** (đọc `render.yaml`: một web service Node build frontend rồi chạy `backend/src/server.js`, phục vụ cả web lẫn `/api`). Điền:
   - `DATABASE_URL` = `postgres://authenticator:<mật khẩu mới>@<host Neon>/parkgo?sslmode=verify-full`
   - `JWT_SECRET` = chuỗi in ở bước 1
3. **pgAdmin** → *Register Server*: host Neon, DB `parkgo`, user `neondb_owner`, SSL mode *Require*. Thao tác trên web deploy thấy ngay trong DB; tab **Logs** của Render hiện từng request `POST /api/tickets 201`.

Gói free của Render ngủ sau ~15 phút không truy cập; lần mở đầu chờ ~1 phút (dữ liệu ở Neon nên không mất).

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
- Đăng nhập: `api.login` kiểm mật khẩu bcrypt (pgcrypto), trả **JWT HS256** do CSDL ký; backend kiểm chữ ký (`backend/src/middleware/auth.js`), chặn sớm theo vai trò rồi `SET LOCAL ROLE` theo claim `role`. Bí mật JWT ở `auth.settings` phải trùng biến `JWT_SECRET` của backend (docker-compose tự đồng bộ). Phiên đăng nhập lưu `sessionStorage` (đóng tab là đăng xuất), hạn 8 giờ.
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
├── services/                adapters (REST backend | local) + parking/routing service + simulator IoT
├── gis/                     SceneView (Three.js), mapHost, PlanView2D (SVG)
│   └── layers/              Building (LOD0/1), Floor (LOD1/2), SlotInstances, Route, Marker, Device (LOD3), Network
├── ui/                      component dùng chung (FloorSwitcher, MapControls, BottomSheet…) + charts SVG
├── pages/<màn hình>/        mỗi màn hình Stitch = 1 thư mục (JS + CSS riêng); login/ cho bộ phận quản lý
└── styles/                  design tokens (#FFC107, Be Vietnam Pro), layout, components
```

Frontend chỉ phụ thuộc hợp đồng dữ liệu của schema `api`; adapter cục bộ tái hiện đúng các hàm `ops.*` để demo offline.

## 7. Mô hình Blender

`tools/blender/export_lod.py` xuất `building_lod{0,1,2}.glb` vào `frontend/public/models/`. Bật `VITE_USE_GLB=true` để thay khối LOD0 dựng thủ tục bằng GLB. Script chưa được chạy thử trong phiên này (máy không có Blender) — kiểm tra gốc toạ độ khớp hệ cục bộ trước khi dùng (`--offset`).
