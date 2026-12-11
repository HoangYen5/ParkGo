# Sơ đồ tuần tự theo từng use case (Mermaid)

> Sinh tự động bởi `tools/diagrams/gen-mermaid.mjs` — sửa nội dung trong `tools/diagrams/uc-specs.mjs` rồi chạy lại.

## Mục lục

- [UC01 — Xem bản đồ 3D/2D theo tầng (LOD)](#uc01_xem_ban_do_3d_2d_theo_tang_lod)
- [UC02 — Gửi xe — tìm và giữ chỗ trống](#uc02_gui_xe_tim_va_giu_cho_trong)
- [UC03 — Nhập biển số, cổng, loại xe](#uc03_nhap_bien_so_cong_loai_xe)
- [UC04 — Khai báo chủ xe cư dân](#uc04_khai_bao_chu_xe_cu_dan)
- [UC05 — Chỉ đường tới ô / căn hộ](#uc05_chi_duong_toi_o_can_ho)
- [UC06 — Xem xe của tôi (mở vé)](#uc06_xem_xe_cua_toi_mo_ve)
- [UC07 — Tìm xe theo biển số](#uc07_tim_xe_theo_bien_so)
- [UC08 — Hủy giữ chỗ](#uc08_huy_giu_cho)
- [UC09 — Xác nhận đã đỗ](#uc09_xac_nhan_da_do)
- [UC10 — Ra bãi và thanh toán](#uc10_ra_bai_va_thanh_toan)
- [UC11 — Chỉ đường sơ tán](#uc11_chi_duong_so_tan)
- [UC12 — Xếp hạng ô trống theo đường đi ngắn nhất](#uc12_xep_hang_o_trong_theo_duong_di_ngan_nhat)
- [UC13 — Nhận mã vé điện tử](#uc13_nhan_ma_ve_dien_tu)
- [UC14 — Tính phí gửi xe](#uc14_tinh_phi_gui_xe)
- [UC20 — Đăng nhập / đăng xuất](#uc20_dang_nhap_dang_xuat)
- [UC21 — Giám sát bảng điều hành](#uc21_giam_sat_bang_dieu_hanh)
- [UC22 — Quản lý phiên gửi xe](#uc22_quan_ly_phien_gui_xe)
- [UC23 — Đổi trạng thái ô đỗ](#uc23_doi_trang_thai_o_do)
- [UC24 — Khóa / mở khu vực](#uc24_khoa_mo_khu_vuc)
- [UC25 — Thống kê lấp đầy theo giờ](#uc25_thong_ke_lap_day_theo_gio)
- [UC26 — Cho xe ra theo biển số](#uc26_cho_xe_ra_theo_bien_so)
- [UC27 — Hủy giữ chỗ hộ khách](#uc27_huy_giu_cho_ho_khach)
- [UC30 — Quản lý tài khoản nhân viên](#uc30_quan_ly_tai_khoan_nhan_vien)
- [UC31 — Quản lý dữ liệu không gian (LOD0–LOD3)](#uc31_quan_ly_du_lieu_khong_gian_lod0_lod3)
- [UC32 — Đặt lại mật khẩu / khóa tài khoản](#uc32_dat_lai_mat_khau_khoa_tai_khoan)
- [UC33 — Kiểm tra topology mạng chỉ đường](#uc33_kiem_tra_topology_mang_chi_duong)
- [UC40 — Cập nhật trạng thái ô (cảm biến)](#uc40_cap_nhat_trang_thai_o_cam_bien)
- [UC41 — Ghi nhận xe cư dân vào bằng thẻ RFID](#uc41_ghi_nhan_xe_cu_dan_vao_bang_the_rfid)
- [UC42 — Ghi nhận xe ra, mở barrier](#uc42_ghi_nhan_xe_ra_mo_barrier)
- [UC43 — Phát sự kiện thời gian thực (pg_notify)](#uc43_phat_su_kien_thoi_gian_thuc_pg_notify)
- [UC44 — Tự động hủy giữ chỗ quá hạn](#uc44_tu_dong_huy_giu_cho_qua_han)

<a id="uc01_xem_ban_do_3d_2d_theo_tang_lod"></a>

## UC01 — Xem bản đồ 3D/2D theo tầng (LOD)

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (MapPage / SceneView)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant db as Bảng CSDL PostGIS
  user->>fe: Mở /map
  fe->>pg: POST /rpc/building_model
  pg->>api: api.building_model()
  api->>db: SELECT building, level, space, parking_slot, net.node, net.edge, iot.device, model_asset
  db-->>api: bản ghi + hình học 3D
  api-->>pg: JSON mô hình (LOD0–LOD3)
  pg-->>fe: 200 JSON
  fe->>fe: dựng cảnh 3D, LOD theo khoảng cách camera
  fe-->>user: hiển thị mô hình tòa nhà
  user->>fe: chọn tầng B2, bật cắt tầng
  fe->>fe: làm mờ tầng khác, vẽ mặt bằng 2D
  loop mỗi 3 giây khi trang đang mở
    fe->>pg: GET /slot_states
    pg->>db: SELECT slot_id, status FROM api.slot_states
    db-->>pg: trạng thái ô
    pg-->>fe: 200 [{slot_id, status}]
    fe->>fe: tô màu ô FREE / RESERVED / OCCUPIED / BLOCKED
  end
```

<a id="uc02_gui_xe_tim_va_giu_cho_trong"></a>

## UC02 — Gửi xe — tìm và giữ chỗ trống

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (FindSpotPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant net as Mạng chỉ đường net.*
  participant db as Bảng CSDL PostGIS
  user->>fe: nhập biển số, cổng, loại xe, điểm đến [+ thông tin cư dân]
  fe->>pg: POST /rpc/rank_slots {gate, vehicle_type, destination}
  pg->>ops: rank_free_slots()
  ops->>net: travel_costs_from(điểm đến, WALKING)
  net-->>ops: thời gian đi bộ tới từng node
  ops->>db: ô FREE hợp loại xe JOIN net.slot_travel_cost (từ cổng)
  db-->>ops: danh sách ô
  ops-->>pg: top-N ô + điểm (giây)
  pg-->>fe: 200 gợi ý
  fe-->>user: tô sáng ô gợi ý trên bản đồ
  user->>fe: chọn ô, bấm “Giữ chỗ”
  fe->>pg: POST /rpc/check_in {plate, gate, vehicle_type, owner_kind, …, slot_id}
  pg->>ops: ops.check_in()
  ops->>db: UPSERT ops.vehicle theo plate_key
  ops->>ops: allocate_slot(): expire_reservations() · SELECT … FOR UPDATE SKIP LOCKED
  alt còn ô, xe chưa có phiên mở
    ops->>db: INSERT parking_session (RESERVED, mã vé, hạn 15 phút) · ô → RESERVED
    ops-->>pg: session_id
    pg-->>fe: 200 {slot_id, ticket_code, reservation_expires_at}
    fe->>fe: lưu vé (localStorage)
    fe-->>user: hiện vé điện tử
  else hết chỗ / đang có phiên / ô vừa bị giữ
    ops-->>pg: RAISE P0001 / 23505 / 40001
    pg-->>fe: 4xx
    fe-->>user: báo lỗi, gợi ý chọn lại
  end
```

<a id="uc03_nhap_bien_so_cong_loai_xe"></a>

## UC03 — Nhập biển số, cổng, loại xe

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (FindSpotPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  user->>fe: nhập biển số
  fe->>fe: chuẩn hóa, kiểm tra 5–12 ký tự
  alt không hợp lệ
    fe-->>user: báo lỗi biển số
  else hợp lệ
    user->>fe: chọn cổng, loại xe, điểm đến
    fe->>pg: POST /rpc/rank_slots {gate, vehicle_type, destination}
    pg->>ops: rank_free_slots()
    ops-->>pg: ô gợi ý
    pg-->>fe: 200
    fe-->>user: cập nhật danh sách gợi ý
  end
  fe->>pg: POST /rpc/check_in {plate, …} (khi bấm Giữ chỗ)
  pg->>ops: ops.check_in(): plate_key(plate), kiểm tra độ dài
  ops-->>pg: tiếp tục cấp chỗ (UC02) hoặc RAISE 22023
```

<a id="uc04_khai_bao_chu_xe_cu_dan"></a>

## UC04 — Khai báo chủ xe cư dân

Tác nhân: Cư dân

```mermaid
sequenceDiagram
  autonumber
  actor res as Cư dân
  participant fe as Giao diện web (FindSpotPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  res->>fe: chọn “Cư dân”, nhập họ tên, SĐT, căn hộ
  fe->>fe: kiểm tra bắt buộc + định dạng SĐT
  fe->>pg: POST /rpc/check_in {plate, gate, owner_kind: RESIDENT, owner_name, owner_phone, apartment}
  pg->>ops: ops.check_in()
  ops->>db: SELECT indoor.space WHERE space_id = căn hộ AND space_class = 'UNIT'
  db-->>ops: kết quả
  alt thông tin hợp lệ
    ops->>db: INSERT / UPDATE ops.vehicle (CHECK ràng buộc cư dân)
    ops->>ops: allocate_slot(…, điểm đến = căn hộ)
    ops-->>pg: session_id
    pg-->>fe: 200 vé
    fe-->>res: hiện vé + ô gần căn hộ
  else thiếu họ tên / SĐT sai / căn hộ không tồn tại
    ops-->>pg: RAISE 22023
    pg-->>fe: 400
    fe-->>res: báo lỗi cần sửa
  end
```

<a id="uc05_chi_duong_toi_o_can_ho"></a>

## UC05 — Chỉ đường tới ô / căn hộ

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (NavigationPage)
  participant pg as PostgREST (schema api)
  participant net as Mạng chỉ đường net.*
  participant db as Bảng CSDL PostGIS
  user->>fe: bắt đầu dẫn đường, chọn chế độ
  fe->>pg: POST /rpc/route {from_node, to_nodes, mode}
  pg->>net: net.shortest_path()
  net->>db: net.edge_cost_by_mode WHERE mode AND NOT is_closed
  db-->>net: cạnh + chi phí (giây)
  net->>net: Dijkstra (pgr_dijkstra hoặc PL/pgSQL)
  alt có tuyến
    net-->>pg: chuỗi node / cạnh
    pg-->>fe: 200 {path, distance_m, duration_s, geojson}
    fe->>fe: vẽ tuyến 3D, chia chặng theo tầng
    fe-->>user: chỉ dẫn từng bước
  else không có tuyến
    pg-->>fe: 200 null
    fe-->>user: báo không tìm được đường
  end
```

<a id="uc06_xem_xe_cua_toi_mo_ve"></a>

## UC06 — Xem xe của tôi (mở vé)

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (MyCarPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  user->>fe: mở “Xe của tôi”
  fe->>fe: đọc vé từ localStorage
  opt chưa có vé trên thiết bị
    user->>fe: nhập biển số + mã vé
  end
  fe->>pg: POST /rpc/my_session {plate, ticket}
  pg->>api: api.my_session()
  api->>ops: session_by_ticket(plate, ticket)
  ops->>db: phiên JOIN xe WHERE plate_key, ticket_code, status IN (RESERVED, PARKED)
  db-->>ops: phiên
  alt khớp
    ops-->>api: session_id
    api->>db: public_session_json: ô, tầng, giờ, phí tạm tính (không có thông tin chủ xe)
    api-->>pg: JSON phiên
    pg-->>fe: 200
    fe-->>user: hiện thông tin xe + bản đồ
  else không khớp
    ops-->>api: RAISE 28000
    pg-->>fe: 403
    fe-->>user: báo vé không hợp lệ
  end
```

<a id="uc07_tim_xe_theo_bien_so"></a>

## UC07 — Tìm xe theo biển số

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (MyCarPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant db as Bảng CSDL PostGIS
  user->>fe: nhập biển số
  fe->>pg: POST /rpc/find_car {plate}
  pg->>api: api.find_car()
  api->>db: vehicle JOIN parking_session (RESERVED, PARKED) JOIN parking_slot theo plate_key
  db-->>api: ô, tầng, trạng thái
  alt có xe trong bãi
    api-->>pg: {plate, slot_id, level_id, status}
    pg-->>fe: 200
    fe->>fe: đánh dấu ô, đưa camera tới tầng
    fe-->>user: vị trí xe + nút Chỉ đường
  else không có
    api-->>pg: null
    pg-->>fe: 200 null
    fe-->>user: báo không tìm thấy
  end
```

<a id="uc08_huy_giu_cho"></a>

## UC08 — Hủy giữ chỗ

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (MyCarPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  user->>fe: bấm “Hủy giữ chỗ”, xác nhận
  fe->>pg: POST /rpc/cancel_my_reservation {plate, ticket}
  pg->>api: api.cancel_my_reservation()
  api->>ops: session_by_ticket() → cancel_reservation(session)
  ops->>db: UPDATE parking_session SET status = 'CANCELLED' WHERE status = 'RESERVED'
  alt phiên đang RESERVED
    ops->>db: ô RESERVED → FREE (trigger: log USER_CANCEL + pg_notify)
    api-->>pg: JSON phiên CANCELLED
    pg-->>fe: 200
    fe->>fe: xóa vé khỏi localStorage
    fe-->>user: báo đã hủy
  else đã đỗ / đã đóng / sai vé
    api-->>pg: không đổi (đã đỗ) hoặc RAISE 28000 (sai vé)
    pg-->>fe: phiên hiện tại / 403
    fe-->>user: báo không thể hủy
  end
```

<a id="uc09_xac_nhan_da_do"></a>

## UC09 — Xác nhận đã đỗ

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (NavigationPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  user->>fe: bấm “Xác nhận đã đỗ”
  fe->>pg: POST /rpc/confirm_my_parking {plate, ticket}
  pg->>api: api.confirm_my_parking()
  api->>ops: session_by_ticket()
  ops-->>api: session_id
  api->>db: SELECT slot_id FROM parking_session
  api->>ops: confirm_parked(slot, 'APP')
  ops->>db: SELECT status FROM parking_slot FOR UPDATE
  alt ô RESERVED, phiên RESERVED
    ops->>db: phiên → PARKED (parked_at) · ô → OCCUPIED (log APP + pg_notify)
  else ô đã OCCUPIED
    ops->>ops: không thay đổi
  end
  api-->>pg: JSON phiên
  pg-->>fe: 200
  fe-->>user: vé chuyển sang “Đang đỗ”
```

<a id="uc10_ra_bai_va_thanh_toan"></a>

## UC10 — Ra bãi và thanh toán

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (MyCarPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  participant barrier as «device» Barrier / bảng LED
  user->>fe: bấm “Ra bãi”, chọn cổng G1
  fe->>pg: POST /rpc/check_out {plate, ticket, gate}
  pg->>api: api.check_out()
  api->>ops: session_by_ticket()
  alt vé hợp lệ
    api->>ops: complete_session(session, gate)
    ops->>ops: calc_fee(loại xe, giờ vào, giờ ra)
    ops->>db: phiên → COMPLETED (exited_at, exit_gate, fee_vnd) · ô → FREE
    api-->>pg: JSON phiên + fee_vnd
    pg-->>fe: 200
    fe->>barrier: lệnh mở barrier
    fe-->>user: hiện phí, xóa vé
  else sai vé / phiên đã đóng
    ops-->>api: RAISE 28000
    pg-->>fe: 403
    fe-->>user: báo vé không hợp lệ
  end
```

<a id="uc11_chi_duong_so_tan"></a>

## UC11 — Chỉ đường sơ tán

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (EvacuationPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant net as Mạng chỉ đường net.*
  participant db as Bảng CSDL PostGIS
  user->>fe: mở Sơ tán, chọn vị trí hiện tại
  fe->>pg: POST /rpc/evacuation_route {from_node}
  pg->>api: api.evacuation_route()
  api->>db: SELECT node_id FROM net.node WHERE node_type = 'EXIT'
  api->>net: shortest_path(from, các EXIT, EVACUATION)
  net->>db: cạnh cho phép EVACUATION, NOT is_closed
  net-->>api: tuyến tới EXIT gần nhất
  alt có tuyến
    pg-->>fe: 200 {path, duration_s, geojson}
    fe-->>user: vẽ tuyến sơ tán
  else không có tuyến
    pg-->>fe: 200 null
    fe-->>user: cảnh báo không có tuyến an toàn
  end
```

<a id="uc12_xep_hang_o_trong_theo_duong_di_ngan_nhat"></a>

## UC12 — Xếp hạng ô trống theo đường đi ngắn nhất

Tác nhân: Hệ thống (được UC02, UC41 gọi)

```mermaid
sequenceDiagram
  autonumber
  participant fe as Giao diện web (FindSpotPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant net as Mạng chỉ đường net.*
  participant db as Bảng CSDL PostGIS
  fe->>pg: POST /rpc/rank_slots {gate, vehicle_type, destination, preferred_level}
  pg->>ops: rank_free_slots()
  ops->>db: SELECT node_id FROM net.node WHERE code = cổng AND node_type = 'GATE'
  ops->>ops: compatible_slot_types(loại xe)
  opt có điểm đến
    ops->>net: node_of_space(điểm đến) · travel_costs_from(node, WALKING)
    net->>db: Dijkstra một-tới-tất-cả trên net.edge
    net-->>ops: agg_cost từng node
  end
  ops->>db: parking_slot (FREE, loại phù hợp) JOIN slot_travel_cost (cổng)
  db-->>ops: ứng viên
  ops->>ops: tính điểm, ORDER BY điểm LIMIT N
  ops-->>pg: [{slot_id, level_id, drive_cost_s, walk_cost_s, score}]
  pg-->>fe: 200
```

<a id="uc13_nhan_ma_ve_dien_tu"></a>

## UC13 — Nhận mã vé điện tử

Tác nhân: Người gửi xe

```mermaid
sequenceDiagram
  autonumber
  actor user as Người gửi xe
  participant fe as Giao diện web (FindSpotPage / TicketCard)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  fe->>pg: POST /rpc/check_in {…}
  pg->>ops: check_in() → allocate_slot()
  ops->>ops: gen_ticket(): gen_random_bytes(6) → 6 ký tự
  ops->>db: INSERT parking_session (ticket_code)
  alt mã không trùng
    ops-->>pg: session_id
    pg-->>fe: 200 {ticket_code, slot_id, reservation_expires_at}
    fe->>fe: lưu vé localStorage
    fe-->>user: hiện thẻ vé (biển số + mã vé)
  else trùng mã đang hoạt động — rất hiếm
    db-->>ops: unique_violation
    pg-->>fe: 409
    fe-->>user: báo lỗi, giữ chỗ lại
  end
```

<a id="uc14_tinh_phi_gui_xe"></a>

## UC14 — Tính phí gửi xe

Tác nhân: Hệ thống (được UC10, UC26, UC42 gọi)

```mermaid
sequenceDiagram
  autonumber
  participant api as Hàm API api.*
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  api->>ops: complete_session(session, gate)
  ops->>db: SELECT vehicle_type, entered_at
  ops->>ops: calc_fee(loại xe, giờ vào, now())
  ops->>db: SELECT * FROM ops.tariff WHERE vehicle_type
  db-->>ops: block_minutes, first/next_block_vnd, free_minutes
  alt phút ≤ free_minutes
    ops->>ops: phí = 0
  else vượt thời gian miễn phí
    ops->>ops: phí = first + (ceil(phút / block) − 1) × next
  end
  ops->>db: UPDATE parking_session SET fee_vnd, status = COMPLETED
  ops-->>api: session_id
```

<a id="uc20_dang_nhap_dang_xuat"></a>

## UC20 — Đăng nhập / đăng xuất

Tác nhân: Nhân viên vận hành, Quản trị viên

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (LoginPage / router)
  participant pg as PostgREST (schema api)
  participant auth as Xác thực api.login / auth.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: nhập username, password
  fe->>pg: POST /rpc/login {username, password} (vai trò web_anon)
  pg->>auth: api.login()
  auth->>db: SELECT staff_user WHERE username AND active
  db-->>auth: password_hash, role
  auth->>auth: crypt(password, hash) = hash ?
  alt đúng
    auth->>auth: sign_jwt({role: operator | gis_admin, username, exp})
    auth->>db: UPDATE last_login_at
    auth-->>pg: {token, user}
    pg-->>fe: 200
    fe->>fe: lưu token sessionStorage, dựng menu theo vai trò
    fe-->>staff: vào trang quản lý
  else sai
    auth-->>pg: RAISE 28P01
    pg-->>fe: 401
    fe-->>staff: báo sai thông tin
  end
  staff->>fe: bấm Đăng xuất
  fe->>fe: xóa token, về /map
```

<a id="uc21_giam_sat_bang_dieu_hanh"></a>

## UC21 — Giám sát bảng điều hành

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: mở /dashboard
  fe->>fe: router guard: kiểm tra token + vai trò
  loop mỗi 3 giây
    fe->>pg: GET /dashboard_kpi, /slot_occupancy, /sessions + Bearer
    pg->>pg: kiểm JWT → SET ROLE operator
    pg->>api: đọc view api.dashboard_kpi, slot_occupancy, sessions
    api->>db: parking_slot, parking_session, vehicle
    db-->>api: số liệu
    api-->>pg: bản ghi
    pg-->>fe: 200 JSON
    fe->>fe: vẽ KPI, bản đồ trạng thái, bảng phiên
  end
  fe-->>staff: bảng điều hành cập nhật
```

<a id="uc22_quan_ly_phien_gui_xe"></a>

## UC22 — Quản lý phiên gửi xe

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: nhập biển số cần tìm
  fe->>pg: GET /sessions?plate=ilike.*…*&limit=60 + Bearer
  pg->>api: SET ROLE operator · SELECT api.sessions
  api->>db: parking_session JOIN vehicle (chủ xe, SĐT, căn hộ)
  db-->>api: bản ghi
  pg-->>fe: 200 danh sách phiên
  fe-->>staff: bảng phiên
  alt chọn Cho xe ra
    fe->>pg: POST /rpc/vehicle_exit_by_plate (UC26)
  else chọn Hủy giữ chỗ
    fe->>pg: POST /rpc/cancel_reservation (UC27)
  end
  pg-->>fe: 200
  fe->>fe: làm mới danh sách
```

<a id="uc23_doi_trang_thai_o_do"></a>

## UC23 — Đổi trạng thái ô đỗ

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: chọn ô B1-D-010, trạng thái BLOCKED
  fe->>pg: POST /rpc/set_slot_status {slot_id, status} + Bearer
  pg->>pg: kiểm JWT → SET ROLE operator
  pg->>ops: api.set_slot_status() → ops.set_slot_status()
  ops->>db: UPDATE parking_slot SET status
  alt ô tồn tại
    db->>db: trigger: slot_status_log (OPERATOR) + pg_notify
    pg-->>fe: 200
    fe-->>staff: ô đổi màu
  else không có ô
    ops-->>pg: RAISE P0002
    pg-->>fe: 404
    fe-->>staff: báo lỗi
  end
```

<a id="uc24_khoa_mo_khu_vuc"></a>

## UC24 — Khóa / mở khu vực

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant net as Mạng chỉ đường net.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: chọn tầng B2, dãy C, lý do “Bảo trì”
  fe->>fe: dựng POLYGON WKT bao dãy
  fe->>pg: POST /rpc/lock_zone {level_id, polygon_wkt, reason} + Bearer
  pg->>ops: ops.lock_zone()
  ops->>db: INSERT ops.zone_lock (created_by từ request.jwt.claims)
  ops->>db: ô FREE ST_Intersects vùng → BLOCKED
  ops->>db: net.edge trong vùng: is_closed = true
  ops->>net: refresh_slot_travel_cost()
  net-->>ops: đã tính lại
  ops-->>pg: lock_id
  pg-->>fe: 200
  fe-->>staff: vùng khóa hiển thị trên bản đồ
  opt mở lại khu vực
    fe->>pg: POST /rpc/release_zone {lock_id}
    pg->>ops: ops.release_zone(): ô → FREE, mở cạnh, tính lại chi phí
    pg-->>fe: 200
  end
```

<a id="uc25_thong_ke_lap_day_theo_gio"></a>

## UC25 — Thống kê lấp đầy theo giờ

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: mở Điều hành
  fe->>pg: GET /occupancy_hourly + Bearer
  pg->>api: SELECT * FROM api.occupancy_hourly
  api->>db: generate_series 24 giờ × parking_slot · tra slot_status_log
  db-->>api: trạng thái theo giờ
  api-->>pg: [{hour, occupancy_pct}]
  pg-->>fe: 200
  fe->>fe: vẽ biểu đồ đường
  fe-->>staff: biểu đồ 24 giờ
```

<a id="uc26_cho_xe_ra_theo_bien_so"></a>

## UC26 — Cho xe ra theo biển số

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  participant barrier as «device» Barrier / bảng LED
  staff->>fe: chọn phiên / nhập biển số, cổng G2
  fe->>pg: POST /rpc/vehicle_exit_by_plate {plate, gate} + Bearer
  pg->>ops: ops.vehicle_exit_by_plate()
  ops->>db: active_session_of_plate(plate)
  alt có phiên
    ops->>ops: complete_session(): calc_fee
    ops->>db: phiên COMPLETED, ô FREE (log EXIT)
    pg-->>fe: 200 {fee_vnd}
    fe->>barrier: mở barrier
    fe-->>staff: hiện phí
  else không có phiên
    ops-->>pg: RAISE P0002
    pg-->>fe: 404
    fe-->>staff: báo không có xe
  end
```

<a id="uc27_huy_giu_cho_ho_khach"></a>

## UC27 — Hủy giữ chỗ hộ khách

Tác nhân: Nhân viên vận hành

```mermaid
sequenceDiagram
  autonumber
  actor staff as Nhân viên vận hành
  participant fe as Giao diện web (DashboardPage)
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  staff->>fe: bấm Hủy giữ chỗ ở phiên, xác nhận
  fe->>pg: POST /rpc/cancel_reservation {session_id} + Bearer
  pg->>ops: ops.cancel_reservation()
  ops->>db: UPDATE parking_session SET CANCELLED WHERE status = 'RESERVED'
  opt phiên còn RESERVED
    ops->>db: ô → FREE (trigger log + pg_notify)
  end
  pg-->>fe: 200
  fe-->>staff: danh sách cập nhật
```

<a id="uc30_quan_ly_tai_khoan_nhan_vien"></a>

## UC30 — Quản lý tài khoản nhân viên

Tác nhân: Quản trị viên

```mermaid
sequenceDiagram
  autonumber
  actor admin as Quản trị viên
  participant fe as Giao diện web (AdminPage (UsersView))
  participant pg as PostgREST (schema api)
  participant auth as Xác thực api.login / auth.*
  participant db as Bảng CSDL PostGIS
  admin->>fe: mở tab Người dùng
  fe->>pg: POST /rpc/staff_users + Bearer
  pg->>auth: SET ROLE gis_admin · api.staff_users()
  auth->>db: SELECT username, full_name, role, active, last_login_at
  pg-->>fe: 200 danh sách
  alt tạo mới
    admin->>fe: nhập username, họ tên, vai trò, mật khẩu
    fe->>pg: POST /rpc/create_staff {…}
    pg->>auth: api.create_staff(): hash_password (bcrypt)
    auth->>db: INSERT auth.staff_user
  else sửa
    fe->>pg: POST /rpc/update_staff {username, full_name?, role?, active?}
    pg->>auth: api.update_staff(): chặn tự khóa / tự hạ quyền
    auth->>db: UPDATE auth.staff_user
  end
  pg-->>fe: 200 (hoặc 400 nếu vi phạm ràng buộc)
  fe-->>admin: làm mới danh sách
```

<a id="uc31_quan_ly_du_lieu_khong_gian_lod0_lod3"></a>

## UC31 — Quản lý dữ liệu không gian (LOD0–LOD3)

Tác nhân: Quản trị viên

```mermaid
sequenceDiagram
  autonumber
  actor admin as Quản trị viên
  participant fe as Giao diện web (AdminPage (spatial))
  participant pg as PostgREST (schema api)
  participant api as Hàm API api.*
  participant db as Bảng CSDL PostGIS
  admin->>fe: mở tab Dữ liệu không gian, chọn LOD2, tầng B1
  fe->>pg: GET /lod_features?lod=eq.2&level_id=eq.B1 + Bearer
  pg->>api: SET ROLE gis_admin · SELECT api.lod_features
  api->>db: indoor.v_lod_features (ST_AsGeoJSON 3D)
  db-->>api: đối tượng + hình học
  pg-->>fe: 200 GeoJSON
  fe-->>admin: bảng thuộc tính + tô sáng 3D
  opt đổi trạng thái ô
    fe->>pg: POST /rpc/set_slot_status
    pg->>api: ops.set_slot_status()
    api->>db: UPDATE parking_slot (log OPERATOR)
    pg-->>fe: 200
  end
```

<a id="uc32_dat_lai_mat_khau_khoa_tai_khoan"></a>

## UC32 — Đặt lại mật khẩu / khóa tài khoản

Tác nhân: Quản trị viên

```mermaid
sequenceDiagram
  autonumber
  actor admin as Quản trị viên
  participant fe as Giao diện web (AdminPage (UsersView))
  participant pg as PostgREST (schema api)
  participant auth as Xác thực api.login / auth.*
  participant db as Bảng CSDL PostGIS
  alt đặt lại mật khẩu
    admin->>fe: nhập mật khẩu mới
    fe->>pg: POST /rpc/reset_staff_password {username, password} + Bearer
    pg->>auth: api.reset_staff_password(): hash_password (≥ 8 ký tự)
    auth->>db: UPDATE staff_user SET password_hash
  else khóa / mở tài khoản
    admin->>fe: bấm Khóa / Mở
    fe->>pg: POST /rpc/update_staff {username, active}
    pg->>auth: api.update_staff(): không cho tự khóa mình
    auth->>db: UPDATE staff_user SET active
  end
  pg-->>fe: 200 / 400
  fe-->>admin: thông báo kết quả
```

<a id="uc33_kiem_tra_topology_mang_chi_duong"></a>

## UC33 — Kiểm tra topology mạng chỉ đường

Tác nhân: Quản trị viên

```mermaid
sequenceDiagram
  autonumber
  actor admin as Quản trị viên
  participant fe as Giao diện web (AdminPage (network))
  participant pg as PostgREST (schema api)
  participant net as Mạng chỉ đường net.*
  participant db as Bảng CSDL PostGIS
  admin->>fe: mở tab Mạng chỉ đường
  fe->>pg: POST /rpc/topology_report + Bearer
  pg->>net: SET ROLE gis_admin · net.topology_report()
  net->>db: count node, edge, is_closed · slot thiếu node
  net->>net: duyệt đồ thị từ một node → số node tới được
  net-->>pg: {nodes, edges, connected, isolated_nodes, engine}
  pg-->>fe: 200
  fe-->>admin: hiện báo cáo topology
```

<a id="uc40_cap_nhat_trang_thai_o_cam_bien"></a>

## UC40 — Cập nhật trạng thái ô (cảm biến)

Tác nhân: Cảm biến đỗ xe

```mermaid
sequenceDiagram
  autonumber
  participant sensor as «device» Cảm biến đỗ xe
  participant pg as PostgREST (schema api)
  participant iot as Thu nhận IoT iot.*
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  participant fe as Giao diện web (Map / Dashboard)
  sensor->>pg: POST /rpc/sensor_update {device_id, occupied, distance_cm} + token gateway
  pg->>iot: iot.ingest_sensor()
  iot->>db: UPDATE iot.device (last_seen_at, ONLINE) RETURNING slot_id
  iot->>db: INSERT iot.sensor_event
  alt occupied = true
    iot->>ops: confirm_parked(slot)
    ops->>db: phiên → PARKED · ô → OCCUPIED
  else occupied = false
    iot->>ops: slot_vacated(slot)
    ops->>db: left_slot_at · ô OCCUPIED → FREE
  end
  db->>db: trigger: slot_status_log (SENSOR) + pg_notify
  iot-->>pg: trạng thái mới
  pg-->>sensor: 200
  fe->>pg: GET /slot_states (chu kỳ 3 giây)
  pg-->>fe: trạng thái ô mới
```

<a id="uc41_ghi_nhan_xe_cu_dan_vao_bang_the_rfid"></a>

## UC41 — Ghi nhận xe cư dân vào bằng thẻ RFID

Tác nhân: Đầu đọc RFID / Barrier

```mermaid
sequenceDiagram
  autonumber
  participant rfid as «device» Đầu đọc RFID
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  participant barrier as «device» Barrier / bảng LED
  rfid->>pg: POST /rpc/vehicle_entry {rfid_tag, gate} + token gateway
  pg->>ops: ops.vehicle_entry()
  ops->>db: SELECT vehicle_id FROM ops.vehicle WHERE rfid_tag
  opt thẻ chưa đăng ký
    ops->>db: INSERT ops.vehicle ('GUEST_' || thẻ, VISITOR)
  end
  ops->>ops: allocate_slot(): rank_free_slots + FOR UPDATE SKIP LOCKED
  alt còn chỗ
    ops->>db: INSERT phiên RESERVED · ô → RESERVED
    pg-->>rfid: 200 {slot_id, level_id}
    rfid->>barrier: hiện ô trên LED, mở barrier
  else hết chỗ
    pg-->>rfid: 4xx P0001
    rfid->>barrier: LED “Hết chỗ”, giữ barrier đóng
  end
```

<a id="uc42_ghi_nhan_xe_ra_mo_barrier"></a>

## UC42 — Ghi nhận xe ra, mở barrier

Tác nhân: Đầu đọc RFID / Barrier

```mermaid
sequenceDiagram
  autonumber
  participant rfid as «device» Đầu đọc RFID
  participant pg as PostgREST (schema api)
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  participant barrier as «device» Barrier / bảng LED
  rfid->>pg: POST /rpc/vehicle_exit {rfid_tag, gate} + token gateway
  pg->>ops: ops.vehicle_exit()
  ops->>db: phiên RESERVED / PARKED của xe có rfid_tag
  alt có phiên
    ops->>ops: complete_session(): calc_fee
    ops->>db: phiên COMPLETED · ô FREE (log EXIT)
    pg-->>rfid: 200 {fee_vnd}
    rfid->>barrier: hiện phí, mở barrier
  else không có phiên
    pg-->>rfid: 404
    rfid->>barrier: giữ barrier đóng, báo nhân viên
  end
```

<a id="uc43_phat_su_kien_thoi_gian_thuc_pg_notify"></a>

## UC43 — Phát sự kiện thời gian thực (pg_notify)

Tác nhân: Hệ thống

```mermaid
sequenceDiagram
  autonumber
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  participant gw as Gateway realtime (đề xuất)
  participant fe as Giao diện web (Map / Dashboard)
  participant pg as PostgREST (schema api)
  ops->>db: UPDATE indoor.parking_slot SET status
  db->>db: trigger slot_status_changed: INSERT slot_status_log
  db->>gw: pg_notify('slot_status', JSON)
  alt có gateway (mở rộng đề xuất)
    gw->>fe: đẩy sự kiện WebSocket / SSE
    fe->>fe: đổi màu ô ngay
  else hiện tại: chưa có gateway
    fe->>pg: GET /slot_states (mỗi 3 giây)
    pg-->>fe: trạng thái mới
    fe->>fe: đổi màu ô
  end
```

<a id="uc44_tu_dong_huy_giu_cho_qua_han"></a>

## UC44 — Tự động hủy giữ chỗ quá hạn

Tác nhân: Hệ thống

```mermaid
sequenceDiagram
  autonumber
  participant ops as Logic nghiệp vụ ops.*
  participant db as Bảng CSDL PostGIS
  ops->>ops: allocate_slot() → expire_reservations()
  ops->>db: SELECT phiên WHERE status = 'RESERVED' AND reservation_expires_at ‹ now() FOR UPDATE SKIP LOCKED
  db-->>ops: danh sách phiên quá hạn
  loop với mỗi phiên quá hạn
    ops->>db: set_change_context('EXPIRY') · phiên → EXPIRED
    ops->>db: ô RESERVED → FREE (trigger log + pg_notify)
  end
  ops->>ops: trả số phiên đã hủy, tiếp tục cấp chỗ
```
