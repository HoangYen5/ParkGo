# Sơ đồ hoạt động theo từng use case (Mermaid)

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
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Mở trang Bản đồ (/map)")
    n6("Chọn tầng, bật cắt tầng hoặc chuyển 2D / 3D")
    n8{"Bấm vào một ô / phòng?"}
    n11{"Rời trang?"}
    n12(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Gọi api.building_model() tải mô hình tòa nhà")
    n5("Dựng cảnh 3D (Three.js); chọn LOD0–LOD3 theo khoảng cách camera")
    n7("Hiện tầng đã chọn, làm mờ các tầng khác (cutaway)")
    n9("Hiện thông tin: mã, loại, trạng thái ô / tên phòng")
    n10("Mỗi 3 giây: GET /slot_states, tô màu ô theo trạng thái")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("Tổng hợp JSON: tòa nhà, tầng, không gian, ô đỗ, node / cạnh, thiết bị, mức LOD")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 --> n7
  n7 --> n8
  n8 -->|"Có"| n9
  n8 -->|"Không"| n10
  n10 --> n11
  n11 -->|"Có"| n12
  n9 --> n10
  n11 -->|"Không"| n6
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n12 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc02_gui_xe_tim_va_giu_cho_trong"></a>

## UC02 — Gửi xe — tìm và giữ chỗ trống

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Mở trang Gửi xe (/find)")
    n3("Nhập biển số, cổng, loại xe, điểm đến (UC03)")
    n4{"Chủ xe là cư dân?"}
    n5("Khai báo họ tên, SĐT, căn hộ (UC04)")
    n11("Chọn một ô (hoặc để hệ thống chọn ô tốt nhất), bấm Giữ chỗ")
    n18("Bắt đầu dẫn đường (UC05) hoặc xem Xe của tôi (UC06)")
    n19(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n6("Gọi rank_slots — xếp hạng ô trống (UC12)")
    n8{"Có ô gợi ý?"}
    n9("Báo bãi đã hết chỗ phù hợp")
    n10(((" ")))
    n12("Gọi check_in(plate, gate, …, slot_id)")
    n15("Báo lỗi: xe đang có phiên / ô vừa bị người khác giữ")
    n17("Lưu vé trên thiết bị, hiện vé điện tử (UC13)")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n7("Trả danh sách ô FREE phù hợp, sắp theo tổng thời gian đi")
    n13("Kiểm tra biển số, xe chưa có phiên mở; lưu xe; allocate_slot khóa ô (SKIP LOCKED)")
    n14{"Cấp chỗ thành công?"}
    n16("Ô → RESERVED; tạo phiên, mã vé, hạn giữ chỗ 15 phút")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 -->|"Có"| n5
  n4 -->|"Không"| n6
  n6 --> n7
  n7 --> n8
  n8 -->|"Không"| n9
  n9 --> n10
  n8 -->|"Có"| n11
  n11 --> n12
  n12 --> n13
  n13 --> n14
  n14 -->|"Không"| n15
  n14 -->|"Có"| n16
  n16 --> n17
  n17 --> n18
  n18 --> n19
  n5 --> n6
  n15 --> n6
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10,n19 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc03_nhap_bien_so_cong_loai_xe"></a>

## UC03 — Nhập biển số, cổng, loại xe

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Nhập biển số xe")
    n6("Chọn cổng vào (G1 / G2) và loại xe (CAR, EV, ACCESSIBLE, SUV)")
    n7("Chọn điểm đến (căn hộ / tiện ích) — tùy chọn")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Đổi chữ hoa, bỏ ký tự thừa, kiểm tra độ dài 5–12 ký tự")
    n4{"Biển số hợp lệ?"}
    n5("Báo lỗi dưới ô nhập")
    n8("Gọi rank_slots để cập nhật gợi ý")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n9("Khi giữ chỗ: ops.plate_key chuẩn hóa và kiểm tra lại biển số (lỗi 22023 nếu sai)")
    n10(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 -->|"Không"| n5
  n4 -->|"Có"| n6
  n6 --> n7
  n7 --> n8
  n8 --> n9
  n9 --> n10
  n5 --> n2
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc04_khai_bao_chu_xe_cu_dan"></a>

## UC04 — Khai báo chủ xe cư dân

Tác nhân: Cư dân

```mermaid
flowchart TB
  subgraph L_res["Cư dân"]
    direction TB
    n1((" "))
    n2("Chọn loại chủ xe: Cư dân tòa nhà")
    n4("Nhập họ tên, SĐT, chọn căn hộ")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Hiện thêm các ô: họ tên, số điện thoại, căn hộ")
    n5{"Đủ và đúng định dạng?"}
    n6("Đánh dấu trường thiếu / sai")
    n7("Gửi kèm check_in (owner_kind = RESIDENT)")
    n10("Báo lỗi 22023 từ máy chủ")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n8("Kiểm tra lại: họ tên, SĐT ^[0-9+ .-]{9,15}$, căn hộ là không gian UNIT")
    n9{"Hợp lệ?"}
    n11("Lưu / cập nhật ops.vehicle (RESIDENT, chủ xe, căn hộ)")
    n12("Điểm đến mặc định = căn hộ → ưu tiên ô gần thang máy về căn hộ")
    n13(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Không"| n6
  n5 -->|"Có"| n7
  n7 --> n8
  n8 --> n9
  n9 -->|"Không"| n10
  n9 -->|"Có"| n11
  n11 --> n12
  n12 --> n13
  n6 --> n4
  n10 --> n4
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n13 startEnd
  style L_res fill:#d5e8d4,stroke:#82b366
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc05_chi_duong_toi_o_can_ho"></a>

## UC05 — Chỉ đường tới ô / căn hộ

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Mở Chỉ đường (/navigate) từ vé")
    n4("Chọn chế độ: lái xe, đi bộ, xe lăn")
    n11("Di chuyển theo chỉ dẫn")
    n12{"Đã tới đích?"}
    n13("Xác nhận đã đỗ (UC09) nếu đích là ô đỗ")
    n14(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Xác định điểm đầu (cổng / ô) và điểm cuối (ô / căn hộ)")
    n5("Gọi route(from_node, to_nodes, mode)")
    n8("Báo không có đường (khu vực bị khóa)")
    n9(((" ")))
    n10("Vẽ tuyến 3D, chia chặng theo tầng, chỉ dẫn từng bước")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n6("net.shortest_path: Dijkstra trên cạnh cho phép theo chế độ, bỏ cạnh đóng")
    n7{"Tìm được tuyến?"}
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 --> n7
  n7 -->|"Không"| n8
  n8 --> n9
  n7 -->|"Có"| n10
  n10 --> n11
  n11 --> n12
  n12 -->|"Có"| n13
  n13 --> n14
  n12 -->|"Chưa"| n11
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n9,n14 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc06_xem_xe_cua_toi_mo_ve"></a>

## UC06 — Xem xe của tôi (mở vé)

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Mở Xe của tôi (/my-car)")
    n4("Nhập biển số + mã vé")
    n11("Chọn tiếp: Hủy giữ chỗ (UC08), Xác nhận đã đỗ (UC09), Chỉ đường (UC05), Ra bãi (UC10)")
    n12(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3{"Có vé lưu trên thiết bị?"}
    n5("Gọi my_session(plate, ticket)")
    n8("Báo vé không hợp lệ, xóa vé cũ")
    n9(((" ")))
    n10("Hiện ô, tầng, trạng thái, thời gian gửi, phí tạm tính, vị trí trên bản đồ")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n6("session_by_ticket: tìm phiên RESERVED / PARKED khớp biển số + mã vé")
    n7{"Vé hợp lệ?"}
  end
  n1 --> n2
  n2 --> n3
  n3 -->|"Không"| n4
  n3 -->|"Có"| n5
  n5 --> n6
  n6 --> n7
  n7 -->|"Không"| n8
  n8 --> n9
  n7 -->|"Có"| n10
  n10 --> n11
  n11 --> n12
  n4 --> n5
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n9,n12 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc07_tim_xe_theo_bien_so"></a>

## UC07 — Tìm xe theo biển số

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Mở Xe của tôi → tab Tìm biển số")
    n3("Nhập biển số")
    n10("Chọn Chỉ đường tới xe (UC05)")
    n11(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n4("Gọi find_car(plate)")
    n7("Báo không tìm thấy xe")
    n9("Đánh dấu ô trên bản đồ 3D")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n5("Chuẩn hóa plate_key, tìm phiên đang hoạt động của xe")
    n6{"Xe đang trong bãi?"}
    n8("Trả vị trí: ô, tầng, trạng thái (không trả thông tin chủ xe)")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Không"| n7
  n6 -->|"Có"| n8
  n8 --> n9
  n9 --> n10
  n10 --> n11
  n7 --> n3
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n11 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc08_huy_giu_cho"></a>

## UC08 — Hủy giữ chỗ

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Trong Xe của tôi, bấm Hủy giữ chỗ")
    n4{"Đồng ý hủy?"}
    n5(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Hỏi xác nhận")
    n6("Gọi cancel_my_reservation(plate, ticket)")
    n9("Báo không thể hủy (đã đỗ / đã đóng)")
    n10(((" ")))
    n12("Xóa vé trên thiết bị, báo đã hủy")
    n13(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n7("session_by_ticket → cancel_reservation(session)")
    n8{"Phiên đang RESERVED?"}
    n11("Phiên → CANCELLED; ô → FREE; ghi log USER_CANCEL, pg_notify")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 -->|"Không"| n5
  n4 -->|"Có"| n6
  n6 --> n7
  n7 --> n8
  n8 -->|"Không"| n9
  n9 --> n10
  n8 -->|"Có"| n11
  n11 --> n12
  n12 --> n13
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n5,n10,n13 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc09_xac_nhan_da_do"></a>

## UC09 — Xác nhận đã đỗ

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Đỗ xe xong, bấm Xác nhận đã đỗ")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Gọi confirm_my_parking(plate, ticket)")
    n9("Cập nhật vé: Đang đỗ; tô màu ô")
    n10(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("session_by_ticket → lấy ô của phiên")
    n5("confirm_parked(ô, 'APP')")
    n6{"Ô đang RESERVED cho phiên?"}
    n7("Giữ nguyên (cảm biến đã chuyển OCCUPIED trước đó)")
    n8("Phiên → PARKED (parked_at); ô → OCCUPIED; log + pg_notify")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Không"| n7
  n6 -->|"Có"| n8
  n8 --> n9
  n9 --> n10
  n7 --> n9
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc10_ra_bai_va_thanh_toan"></a>

## UC10 — Ra bãi và thanh toán

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Tới cổng ra, mở Xe của tôi, bấm Ra bãi")
    n3("Chọn cổng ra")
    n12("Thanh toán tại cổng (ngoài hệ thống)")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n4("Gọi check_out(plate, ticket, gate)")
    n7("Báo vé không hợp lệ")
    n8(((" ")))
    n11("Hiện phí phải trả, xóa vé trên thiết bị")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n5("session_by_ticket: tìm phiên đang hoạt động")
    n6{"Vé hợp lệ?"}
    n9("complete_session: tính phí (UC14), phiên → COMPLETED")
    n10("Ô → FREE (nếu còn RESERVED / OCCUPIED); log EXIT, pg_notify")
  end
  subgraph L_iot["Thiết bị IoT"]
    direction TB
    n13("Barrier cổng ra mở")
    n14(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Không"| n7
  n7 --> n8
  n6 -->|"Có"| n9
  n9 --> n10
  n10 --> n11
  n11 --> n12
  n12 --> n13
  n13 --> n14
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n8,n14 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
  style L_iot fill:#e1d5e7,stroke:#9673a6
```

<a id="uc11_chi_duong_so_tan"></a>

## UC11 — Chỉ đường sơ tán

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_user["Người gửi xe"]
    direction TB
    n1((" "))
    n2("Mở Sơ tán (/evacuation) từ Tiện ích")
    n10("Di chuyển theo tuyến sơ tán")
    n11(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Xác định vị trí hiện tại (ô của vé hoặc chọn trên bản đồ)")
    n4("Gọi evacuation_route(from_node)")
    n7("Cảnh báo không có tuyến an toàn")
    n8(((" ")))
    n9("Vẽ tuyến tới lối thoát gần nhất, nhấn mạnh cầu thang bộ")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n5("route tới mọi node EXIT, chế độ EVACUATION (không thang máy, bỏ cạnh đóng)")
    n6{"Có lối thoát tới được?"}
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Không"| n7
  n7 --> n8
  n6 -->|"Có"| n9
  n9 --> n10
  n10 --> n11
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n8,n11 startEnd
  style L_user fill:#dae8fc,stroke:#6c8ebf
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc12_xep_hang_o_trong_theo_duong_di_ngan_nhat"></a>

## UC12 — Xếp hạng ô trống theo đường đi ngắn nhất

Tác nhân: Hệ thống (được UC02, UC41 gọi)

```mermaid
flowchart TB
  subgraph L_fe["Giao diện web"]
    direction TB
    n1((" "))
    n2("Gửi cổng, loại xe, điểm đến, tầng ưu tiên")
    n12("Hiện danh sách gợi ý, tô sáng trên bản đồ")
    n13(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n3("Tìm node GATE theo mã cổng")
    n4{"Cổng tồn tại?"}
    n5("RAISE P0002 “Không tìm thấy cổng”")
    n6(((" ")))
    n7("Lấy loại ô tương thích (compatible_slot_types)")
    n8{"Có điểm đến?"}
    n9("travel_costs_from(node điểm đến, WALKING) → thời gian đi bộ tới từng ô")
    n10("Điểm = thời gian lái (net.slot_travel_cost) + đi bộ + 60 s/bậc loại ô + 120 s nếu khác tầng ưu tiên")
    n11("Lọc ô FREE, sắp xếp tăng dần, lấy N ô đầu")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 -->|"Không"| n5
  n5 --> n6
  n4 -->|"Có"| n7
  n7 --> n8
  n8 -->|"Có"| n9
  n8 -->|"Không"| n10
  n10 --> n11
  n11 --> n12
  n12 --> n13
  n9 --> n10
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n6,n13 startEnd
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc13_nhan_ma_ve_dien_tu"></a>

## UC13 — Nhận mã vé điện tử

Tác nhân: Người gửi xe

```mermaid
flowchart TB
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n1((" "))
    n2("allocate_slot gọi gen_ticket(): 6 ký tự ngẫu nhiên, bỏ 0/O, 1/I")
    n3("INSERT phiên kèm ticket_code")
    n4{"Trùng mã với phiên đang hoạt động?"}
    n7("Trả public_session_json kèm ticket_code")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n5("Chỉ mục duy nhất từ chối (rất hiếm) → báo lỗi, người dùng giữ chỗ lại")
    n6(((" ")))
    n8("Lưu {plate, ticket} vào localStorage; hiện thẻ vé")
  end
  subgraph L_user["Người gửi xe"]
    direction TB
    n9("Ghi nhớ / chụp mã vé để mở vé trên thiết bị khác")
    n10(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 -->|"Có"| n5
  n5 --> n6
  n4 -->|"Không"| n7
  n7 --> n8
  n8 --> n9
  n9 --> n10
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n6,n10 startEnd
  style L_sys fill:#fff2cc,stroke:#d6b656
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_user fill:#dae8fc,stroke:#6c8ebf
```

<a id="uc14_tinh_phi_gui_xe"></a>

## UC14 — Tính phí gửi xe

Tác nhân: Hệ thống (được UC10, UC26, UC42 gọi)

```mermaid
flowchart TB
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n1((" "))
    n2("Lấy loại xe của phiên, giờ vào entered_at, giờ ra now()")
    n3("Số phút = làm tròn lên (giờ ra − giờ vào)")
    n4("Đọc ops.tariff theo loại xe")
    n5{"Số phút ≤ free_minutes?"}
    n6("Phí = 0")
    n7("Số block = ceil(phút / block_minutes)")
    n8("Phí = first_block_vnd + (block − 1) × next_block_vnd")
    n9("Ghi fee_vnd vào phiên")
    n10(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Có"| n6
  n5 -->|"Không"| n7
  n7 --> n8
  n8 --> n9
  n9 --> n10
  n6 --> n9
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10 startEnd
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc20_dang_nhap_dang_xuat"></a>

## UC20 — Đăng nhập / đăng xuất

Tác nhân: Nhân viên vận hành, Quản trị viên

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Mở /login (từ Tiện ích hoặc bị chuyển hướng)")
    n3("Nhập tên đăng nhập, mật khẩu")
    n10("Làm việc trên trang quản lý")
    n11{"Đăng xuất hoặc token hết hạn?"}
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n4("Gọi login(username, password)")
    n7("Báo sai tên đăng nhập hoặc mật khẩu")
    n9("Lưu token (sessionStorage); hiện menu Quản lý; về trang được yêu cầu")
    n12("Xóa token, về trang Bản đồ")
    n13(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n5("Tìm staff_user đang hoạt động; so khớp bcrypt")
    n6{"Đúng thông tin?"}
    n8("Ký JWT HS256 {role, username, exp 8 giờ}; cập nhật last_login_at")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Sai"| n7
  n6 -->|"Đúng"| n8
  n8 --> n9
  n9 --> n10
  n10 --> n11
  n11 -->|"Có"| n12
  n12 --> n13
  n7 --> n3
  n11 -->|"Chưa"| n10
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n13 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc21_giam_sat_bang_dieu_hanh"></a>

## UC21 — Giám sát bảng điều hành

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Mở Điều hành (/dashboard)")
    n9("Lọc theo tầng / trạng thái / biển số; chọn ô xem chi tiết")
    n10{"Tiếp tục giám sát?"}
    n11(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3{"Có token OPERATOR / ADMIN?"}
    n4("Chuyển tới /login (UC20)")
    n5(((" ")))
    n6("Gọi dashboard_kpi, slot_occupancy, sessions, occupancy_hourly kèm Bearer")
    n8("Hiện KPI, bản đồ trạng thái theo tầng, biểu đồ, danh sách phiên")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n7("Xác thực JWT, SET ROLE operator; truy vấn các view")
  end
  n1 --> n2
  n2 --> n3
  n3 -->|"Không"| n4
  n4 --> n5
  n3 -->|"Có"| n6
  n6 --> n7
  n7 --> n8
  n8 --> n9
  n9 --> n10
  n10 -->|"Không"| n11
  n10 -->|"Có (mỗi 3 giây)"| n6
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n5,n11 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc22_quan_ly_phien_gui_xe"></a>

## UC22 — Quản lý phiên gửi xe

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Mở danh sách phiên trên Điều hành")
    n6("Tìm theo biển số, chọn một phiên")
    n7{"Thao tác?"}
    n8("Hủy giữ chỗ hộ khách (UC27)")
    n9("Cho xe ra theo biển số (UC26)")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("GET /sessions?limit=60 (kèm biển số lọc) + Bearer")
    n5("Hiện bảng: biển số, chủ xe, ô, trạng thái, giờ vào, phí")
    n10("Làm mới danh sách")
    n11(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("View api.sessions: phiên + xe + thông tin chủ xe cư dân")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 --> n7
  n7 -->|"Hủy giữ chỗ"| n8
  n7 -->|"Cho xe ra"| n9
  n9 --> n10
  n10 --> n11
  n8 --> n10
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n11 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc23_doi_trang_thai_o_do"></a>

## UC23 — Đổi trạng thái ô đỗ

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Chọn ô trên bản đồ điều hành")
    n4("Chọn trạng thái mới (FREE, RESERVED, OCCUPIED, BLOCKED), bấm Lưu")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Hiện chi tiết ô: trạng thái, loại, phiên hiện tại")
    n5("POST /rpc/set_slot_status + Bearer")
    n8("Báo lỗi P0002")
    n9(((" ")))
    n11("Tô lại màu ô, báo thành công")
    n12(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n6("Kiểm JWT; vai trò operator có quyền EXECUTE")
    n7{"Ô tồn tại?"}
    n10("Cập nhật status; trigger ghi log nguồn OPERATOR, pg_notify")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 --> n7
  n7 -->|"Không"| n8
  n8 --> n9
  n7 -->|"Có"| n10
  n10 --> n11
  n11 --> n12
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n9,n12 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc24_khoa_mo_khu_vuc"></a>

## UC24 — Khóa / mở khu vực

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Mở mục Khóa khu vực trên Điều hành")
    n3{"Khóa hay mở?"}
    n4("Chọn khu vực đang khóa, bấm Mở")
    n7("Chọn tầng, dãy, nhập lý do")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n5("Gọi release_zone(lock_id)")
    n8("Tạo đa giác WKT bao dãy, gọi lock_zone")
    n12("Cập nhật bản đồ, danh sách khu đang cách ly")
    n13(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n6("released_at = now(); ô BLOCKED → FREE; mở lại cạnh; tính lại chi phí")
    n9("INSERT zone_lock (created_by lấy từ JWT)")
    n10("Ô FREE trong vùng → BLOCKED; đóng cạnh mạng trong vùng")
    n11("refresh_slot_travel_cost(): tính lại chi phí từ cổng")
  end
  n1 --> n2
  n2 --> n3
  n3 -->|"Mở"| n4
  n4 --> n5
  n5 --> n6
  n3 -->|"Khóa"| n7
  n7 --> n8
  n8 --> n9
  n9 --> n10
  n10 --> n11
  n11 --> n12
  n12 --> n13
  n6 --> n12
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n13 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc25_thong_ke_lap_day_theo_gio"></a>

## UC25 — Thống kê lấp đầy theo giờ

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Xem biểu đồ lấp đầy trên Điều hành")
    n8("Nhận định giờ cao điểm, điều phối nhân lực")
    n9(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("GET /occupancy_hourly + Bearer")
    n7("Vẽ biểu đồ đường 24 giờ")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("Sinh 24 mốc giờ gần nhất")
    n5("Mỗi ô, mỗi giờ: trạng thái cuối cùng theo slot_status_log")
    n6("Tỷ lệ % = (OCCUPIED + RESERVED) / tổng ô")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 --> n7
  n7 --> n8
  n8 --> n9
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n9 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc26_cho_xe_ra_theo_bien_so"></a>

## UC26 — Cho xe ra theo biển số

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Nhập / chọn biển số và cổng ra")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("POST /rpc/vehicle_exit_by_plate + Bearer")
    n6("Báo không có xe trong bãi")
    n7(((" ")))
    n9("Hiện phí, cập nhật danh sách")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("active_session_of_plate(biển số)")
    n5{"Có phiên đang hoạt động?"}
    n8("complete_session: tính phí (UC14), COMPLETED, ô → FREE")
  end
  subgraph L_iot["Thiết bị IoT"]
    direction TB
    n10("Mở barrier cổng ra")
    n11(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Không"| n6
  n6 --> n7
  n5 -->|"Có"| n8
  n8 --> n9
  n9 --> n10
  n10 --> n11
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n7,n11 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
  style L_iot fill:#e1d5e7,stroke:#9673a6
```

<a id="uc27_huy_giu_cho_ho_khach"></a>

## UC27 — Hủy giữ chỗ hộ khách

Tác nhân: Nhân viên vận hành

```mermaid
flowchart TB
  subgraph L_staff["Nhân viên vận hành"]
    direction TB
    n1((" "))
    n2("Chọn phiên RESERVED trong danh sách")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("Hỏi xác nhận")
    n4("POST /rpc/cancel_reservation {session_id} + Bearer")
    n7("Không thay đổi (đã đỗ / đã đóng)")
    n9("Làm mới danh sách")
    n10(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n5("cancel_reservation: chỉ áp dụng phiên RESERVED")
    n6{"Phiên còn RESERVED?"}
    n8("Phiên → CANCELLED; ô → FREE; log USER_CANCEL")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Không"| n7
  n6 -->|"Có"| n8
  n8 --> n9
  n9 --> n10
  n7 --> n9
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10 startEnd
  style L_staff fill:#ffe6cc,stroke:#d79b00
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc30_quan_ly_tai_khoan_nhan_vien"></a>

## UC30 — Quản lý tài khoản nhân viên

Tác nhân: Quản trị viên

```mermaid
flowchart TB
  subgraph L_admin["Quản trị viên"]
    direction TB
    n1((" "))
    n2("Mở Dữ liệu & TK → tab Người dùng & phân quyền")
    n9{"Tạo mới hay sửa?"}
    n10("Đổi họ tên / vai trò / khóa")
    n13("Nhập username, họ tên, vai trò, mật khẩu")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3{"Vai trò ADMIN?"}
    n4("Báo không đủ quyền (403)")
    n5(((" ")))
    n6("Gọi staff_users() + Bearer")
    n8("Hiện bảng tài khoản và ma trận quyền")
    n11("update_staff(…)")
    n14("create_staff(…)")
    n16("Làm mới danh sách")
    n17(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n7("SET ROLE gis_admin; trả danh sách (không có password_hash)")
    n12("Chặn tự khóa / tự hạ quyền; cập nhật")
    n15("Kiểm tra username ^[a-z0-9_.]{3,32}$, mật khẩu ≥ 8 ký tự; băm bcrypt; INSERT")
  end
  n1 --> n2
  n2 --> n3
  n3 -->|"Không"| n4
  n4 --> n5
  n3 -->|"Có"| n6
  n6 --> n7
  n7 --> n8
  n8 --> n9
  n9 -->|"Sửa"| n10
  n10 --> n11
  n11 --> n12
  n9 -->|"Tạo mới"| n13
  n13 --> n14
  n14 --> n15
  n15 --> n16
  n16 --> n17
  n12 --> n16
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n5,n17 startEnd
  style L_admin fill:#f8cecc,stroke:#b85450
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc31_quan_ly_du_lieu_khong_gian_lod0_lod3"></a>

## UC31 — Quản lý dữ liệu không gian (LOD0–LOD3)

Tác nhân: Quản trị viên

```mermaid
flowchart TB
  subgraph L_admin["Quản trị viên"]
    direction TB
    n1((" "))
    n2("Mở Dữ liệu & TK → tab Dữ liệu không gian")
    n5("Chọn mức LOD, tầng; chọn đối tượng")
    n7{"Đổi trạng thái ô?"}
    n8("Chọn trạng thái mới")
    n10("Xuất / đối chiếu dữ liệu với QGIS qua view baocao.*")
    n11(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("GET /lod_features + Bearer")
    n6("Hiện bảng thuộc tính, tô sáng đối tượng trên cảnh 3D")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("v_lod_features: LOD0 tòa nhà, LOD1 tầng, LOD2 không gian / ô, LOD3 thiết bị → GeoJSON 3D")
    n9("set_slot_status (như UC23)")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 --> n7
  n7 -->|"Có"| n8
  n8 --> n9
  n7 -->|"Không"| n10
  n10 --> n11
  n9 --> n5
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n11 startEnd
  style L_admin fill:#f8cecc,stroke:#b85450
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc32_dat_lai_mat_khau_khoa_tai_khoan"></a>

## UC32 — Đặt lại mật khẩu / khóa tài khoản

Tác nhân: Quản trị viên

```mermaid
flowchart TB
  subgraph L_admin["Quản trị viên"]
    direction TB
    n1((" "))
    n2("Chọn tài khoản trong danh sách")
    n3{"Thao tác?"}
    n6("Nhập mật khẩu mới (≥ 8 ký tự)")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n4("update_staff(active = !active)")
    n7("reset_staff_password(username, password)")
    n9("Báo thành công, làm mới danh sách")
    n10(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n5("Chặn tự khóa chính mình; cập nhật active")
    n8("hash_password (bcrypt) → cập nhật password_hash")
  end
  n1 --> n2
  n2 --> n3
  n3 -->|"Khóa / mở"| n4
  n4 --> n5
  n3 -->|"Đặt lại mật khẩu"| n6
  n6 --> n7
  n7 --> n8
  n8 --> n9
  n9 --> n10
  n5 --> n9
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10 startEnd
  style L_admin fill:#f8cecc,stroke:#b85450
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc33_kiem_tra_topology_mang_chi_duong"></a>

## UC33 — Kiểm tra topology mạng chỉ đường

Tác nhân: Quản trị viên

```mermaid
flowchart TB
  subgraph L_admin["Quản trị viên"]
    direction TB
    n1((" "))
    n2("Mở tab Mạng chỉ đường")
    n7("Kiểm tra node cô lập / cạnh đóng, sửa dữ liệu rồi kiểm tra lại")
    n8("Ghi nhận mạng hợp lệ")
    n9(((" ")))
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n3("POST /rpc/topology_report + Bearer (gis_admin)")
    n5("Hiện báo cáo và danh sách lỗi")
    n6{"Mạng liên thông?"}
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("Đếm node, cạnh, cạnh đóng; số node tới được; node cô lập; ô chưa gắn node; engine")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 --> n6
  n6 -->|"Không"| n7
  n6 -->|"Có"| n8
  n8 --> n9
  n7 --> n2
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n9 startEnd
  style L_admin fill:#f8cecc,stroke:#b85450
  style L_fe fill:#eef4fc,stroke:#6c8ebf
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc40_cap_nhat_trang_thai_o_cam_bien"></a>

## UC40 — Cập nhật trạng thái ô (cảm biến)

Tác nhân: Cảm biến đỗ xe

```mermaid
flowchart TB
  subgraph L_iot["Thiết bị IoT"]
    direction TB
    n1((" "))
    n2("Cảm biến đo khoảng cách, phát hiện có xe / trống")
    n3("Gửi sensor_update(device_id, occupied, distance_cm)")
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("iot.ingest_sensor: cập nhật last_seen, ONLINE; ghi sensor_event")
    n5{"Thiết bị tồn tại?"}
    n6("RAISE P0002 — từ chối")
    n7(((" ")))
    n8{"occupied = true?"}
    n9("slot_vacated: OCCUPIED → FREE, ghi left_slot_at")
    n10("confirm_parked: RESERVED → OCCUPIED (phiên PARKED) hoặc FREE → OCCUPIED (đỗ ngoài kế hoạch)")
    n11("Trigger ghi slot_status_log, pg_notify (UC43)")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n12("Lần làm mới kế tiếp tô màu ô mới")
    n13(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Không"| n6
  n6 --> n7
  n5 -->|"Có"| n8
  n8 -->|"Không"| n9
  n8 -->|"Có"| n10
  n10 --> n11
  n11 --> n12
  n12 --> n13
  n9 --> n11
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n7,n13 startEnd
  style L_iot fill:#e1d5e7,stroke:#9673a6
  style L_sys fill:#fff2cc,stroke:#d6b656
  style L_fe fill:#eef4fc,stroke:#6c8ebf
```

<a id="uc41_ghi_nhan_xe_cu_dan_vao_bang_the_rfid"></a>

## UC41 — Ghi nhận xe cư dân vào bằng thẻ RFID

Tác nhân: Đầu đọc RFID / Barrier

```mermaid
flowchart TB
  subgraph L_iot["Thiết bị IoT"]
    direction TB
    n1((" "))
    n2("Đầu đọc RFID ở cổng vào đọc thẻ")
    n3("Gửi vehicle_entry(rfid_tag, gate)")
    n9("Bảng LED báo hết chỗ, barrier đóng")
    n10(((" ")))
    n11("Bảng LED hiện ô được cấp; barrier mở")
    n12(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("Tìm ops.vehicle theo rfid_tag")
    n5{"Thẻ đã đăng ký?"}
    n6("Tạo hồ sơ tạm GUEST_ (VISITOR)")
    n7("allocate_slot: xếp hạng ô (UC12), khóa ô → RESERVED, tạo phiên")
    n8{"Cấp được chỗ?"}
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Không"| n6
  n5 -->|"Có"| n7
  n7 --> n8
  n8 -->|"Không"| n9
  n9 --> n10
  n8 -->|"Có"| n11
  n11 --> n12
  n6 --> n7
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n10,n12 startEnd
  style L_iot fill:#e1d5e7,stroke:#9673a6
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc42_ghi_nhan_xe_ra_mo_barrier"></a>

## UC42 — Ghi nhận xe ra, mở barrier

Tác nhân: Đầu đọc RFID / Barrier

```mermaid
flowchart TB
  subgraph L_iot["Thiết bị IoT"]
    direction TB
    n1((" "))
    n2("Đọc thẻ RFID tại cổng ra")
    n3("Gửi vehicle_exit(rfid_tag, gate)")
    n6("Barrier đóng, báo nhân viên xử lý")
    n7(((" ")))
    n9("Hiện phí, mở barrier")
    n10(((" ")))
  end
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n4("Tìm phiên đang hoạt động của xe theo thẻ")
    n5{"Có phiên?"}
    n8("complete_session: tính phí (UC14), COMPLETED, ô → FREE")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Không"| n6
  n6 --> n7
  n5 -->|"Có"| n8
  n8 --> n9
  n9 --> n10
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n7,n10 startEnd
  style L_iot fill:#e1d5e7,stroke:#9673a6
  style L_sys fill:#fff2cc,stroke:#d6b656
```

<a id="uc43_phat_su_kien_thoi_gian_thuc_pg_notify"></a>

## UC43 — Phát sự kiện thời gian thực (pg_notify)

Tác nhân: Hệ thống

```mermaid
flowchart TB
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n1((" "))
    n2("Trạng thái ô thay đổi (cấp chỗ, cảm biến, ra bãi, khóa, hết hạn…)")
    n3("Trigger ghi slot_status_log (nguồn, phiên)")
    n4("pg_notify('slot_status', {slot_id, old, new, source})")
  end
  subgraph L_gw["Gateway (đề xuất)"]
    direction TB
    n5{"Có gateway LISTEN?"}
    n7("Đẩy sự kiện qua WebSocket / SSE")
  end
  subgraph L_fe["Giao diện web"]
    direction TB
    n6("Client tự làm mới mỗi 3 giây (GET /slot_states)")
    n8("Cập nhật màu ô trên bản đồ và bảng điều hành")
    n9(((" ")))
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 --> n5
  n5 -->|"Không"| n6
  n5 -->|"Có"| n7
  n7 --> n8
  n8 --> n9
  n6 --> n8
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n9 startEnd
  style L_sys fill:#fff2cc,stroke:#d6b656
  style L_gw fill:#f5f5f5,stroke:#666666
  style L_fe fill:#eef4fc,stroke:#6c8ebf
```

<a id="uc44_tu_dong_huy_giu_cho_qua_han"></a>

## UC44 — Tự động hủy giữ chỗ quá hạn

Tác nhân: Hệ thống

```mermaid
flowchart TB
  subgraph L_sys["Hệ thống (API + CSDL)"]
    direction TB
    n1((" "))
    n2("allocate_slot gọi expire_reservations() trước mỗi lần cấp chỗ (có thể lập lịch chạy định kỳ)")
    n3("Chọn phiên RESERVED có reservation_expires_at ‹ now() (FOR UPDATE SKIP LOCKED)")
    n4{"Còn phiên quá hạn?"}
    n5(((" ")))
    n6("Phiên → EXPIRED; ô RESERVED → FREE; log nguồn EXPIRY")
  end
  n1 --> n2
  n2 --> n3
  n3 --> n4
  n4 -->|"Không"| n5
  n4 -->|"Có"| n6
  n6 --> n3
  classDef startEnd fill:#000,stroke:#000,color:#fff
  class n1,n5 startEnd
  style L_sys fill:#fff2cc,stroke:#d6b656
```
