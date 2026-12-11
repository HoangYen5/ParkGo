# Kiến trúc hệ thống ParkGo 3D (Indoor GIS)

## 1. Tổng quan

```mermaid
flowchart LR
    U[Người dùng / Điều hành viên] --> W[Web app Vite + Three.js]
    W -->|REST JSON /api| P[Backend Node + Express<br/>routes → controllers → services]
    P -->|SQL có tham số, SET ROLE theo JWT| D[(PostgreSQL + PostGIS)]
    D --> N[Mạng node/edge 3D<br/>pgRouting hoặc Dijkstra PL/pgSQL]
    I[IoT: cảm biến, RFID, camera] -->|MQTT → HTTP| P
    B[Blender .blend] -->|export_lod.py| G[GLB LOD0/1/2]
    B -->|render mặt bằng| F[Floor_Pic]
    F -->|số hóa: building-layout.mjs| S[generate-seed.mjs]
    S --> D
    S --> J[building.json<br/>chế độ demo offline]
    G --> W
```

- **Kiến trúc 3 lớp**: Trình bày (`frontend/`) → Nghiệp vụ (`backend/`: Express nhận REST, xác thực JWT, kiểm tra input, phân quyền) → Dữ liệu (PostgreSQL/PostGIS). Quy tắc lõi (giữ chỗ, chống cấp trùng ô, tính phí, tìm đường) là hàm PL/pgSQL trong schema `api`/`ops`/`net` mà backend gọi — phân tích không gian chạy ngay trong CSDL, bảo đảm tính đúng khi nhiều xe vào cùng lúc.
- **Một nguồn sự thật cho hình học**: `tools/layout/building-layout.mjs` → sinh cả seed SQL lẫn JSON cho frontend.
- **Realtime**: trigger `ops.trg_slot_status_changed` ghi log + `pg_notify('slot_status')`; frontend poll `api.slot_states` mỗi 3 s (có thể thay bằng gateway WebSocket LISTEN kênh này).

## 2. ERD rút gọn

```mermaid
erDiagram
    BUILDING ||--o{ LEVEL : "LOD0 → LOD1"
    LEVEL ||--o{ SPACE : "LOD1 → LOD2"
    SPACE ||--o| PARKING_SLOT : "1-1"
    LEVEL ||--o{ NODE : chứa
    SPACE ||--o{ NODE : "đối ngẫu (State)"
    NODE ||--o{ EDGE : "source/target (Transition)"
    PARKING_SLOT ||--o| NODE : node_id
    PARKING_SLOT ||--o| DEVICE : "cảm biến (LOD3)"
    DEVICE ||--o{ SENSOR_EVENT : ghi
    VEHICLE ||--o{ PARKING_SESSION : có
    PARKING_SLOT ||--o{ PARKING_SESSION : gán
    PARKING_SLOT ||--o{ SLOT_STATUS_LOG : lịch_sử
    NODE ||--o{ SLOT_TRAVEL_COST : "cổng → ô"

    BUILDING { text building_id PK geometry_PolygonZ footprint float height_m geometry_Point anchor_wgs84 }
    LEVEL { text level_id PK int ordinal float elevation_m float height_m text kind geometry_PolygonZ footprint }
    SPACE { text space_id PK text space_class geometry_PolygonZ geom float height_m float area_m2 }
    PARKING_SLOT { text slot_id PK slot_type slot_type slot_status status geometry_PointZ center bigint node_id }
    NODE { bigint node_id PK text code text node_type text space_id geometry_PointZ geom }
    EDGE { bigint edge_id PK text edge_type travel_mode_arr allowed_modes bool is_closed geometry_LineStringZ geom float length_m float dz_m }
    PARKING_SESSION { bigint session_id PK session_status status timestamptz reservation_expires_at int fee_vnd }
```

## 3. Vòng đời ô đỗ

```mermaid
stateDiagram-v2
    [*] --> FREE
    FREE --> RESERVED: allocate_slot (FOR UPDATE SKIP LOCKED)
    RESERVED --> OCCUPIED: cảm biến xác nhận (confirm_parked)
    RESERVED --> FREE: hết 15 phút / hủy (expire_reservations, cancel_reservation)
    OCCUPIED --> FREE: xe rời ô / qua cổng ra (slot_vacated, vehicle_exit)
    FREE --> BLOCKED: lock_zone (bảo trì)
    BLOCKED --> FREE: release_zone
```

Chống cấp trùng khi nhiều xe vào cùng lúc: dòng ô được khóa bằng `FOR UPDATE SKIP LOCKED` trước khi đổi sang RESERVED, cộng với chỉ mục unique "một phiên hoạt động / ô" và "một phiên hoạt động / xe".

## 4. Tìm chỗ & chỉ đường

1. `net.slot_travel_cost` tiền tính thời gian lái từ mỗi cổng tới mọi ô (Dijkstra one-to-all, làm mới khi khóa/mở khu vực).
2. `ops.rank_free_slots`: `score = lái(cổng→ô) + đi bộ(ô→điểm đến) + phạt loại ô + phạt khác tầng` (giây). Đi bộ tính bằng một Dijkstra từ điểm đến.
3. `api.route(from, to[], mode)`: đường ngắn nhất tới đích gần nhất trong tập (dùng cho sơ tán: tập lối EXIT).
4. Frontend sinh hướng dẫn rẽ trái/phải, thang máy, ramp từ danh sách node (`domain/routing/instructions.js`).

Chi phí cạnh (`net.edge_cost`, đồng bộ với `frontend/src/domain/routing/costModel.js`):

| Phương thức | Quy tắc |
|---|---|
| DRIVING | 2.8 m/s; ramp 2.2 m/s; vào ô +6 s; qua cổng +8 s |
| WALKING | 1.2 m/s; thang máy 15 s chờ mỗi đầu + 1.5 m/s; thang bộ 0.35 m/s theo phương đứng |
| ACCESSIBLE | 0.9 m/s; cấm thang bộ |
| EVACUATION | 1.5 m/s; cấm thang máy |

## 5. LOD trên bản đồ 3D

| LOD | Khoảng cách camera | Hiển thị |
|---|---|---|
| LOD0 | > 260 m | khối tháp + khối đế (hoặc `building_lod0.glb`) |
| LOD1 | 140–260 m | sàn các tầng + ảnh mặt bằng tầng đang xem; tầng phía trên bị cắt (cutaway) |
| LOD2 | < 140 m | phòng/lõi thang đùn 3D, ô đỗ màu theo trạng thái, xe, nhãn |
| LOD3 | < 60 m | thêm cảm biến, camera, RFID, barrier |
