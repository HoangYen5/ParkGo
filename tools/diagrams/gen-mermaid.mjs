/**
 * Sinh bộ sơ đồ ParkGo 3D dạng mã Mermaid (cùng nội dung với bản draw.io):
 *   node tools/diagrams/gen-mermaid.mjs  →  docs/diagrams/mermaid/
 *     ParkGo3D_TongQuan.md   use case, activity 8 bước, class, site map, luồng người dùng
 *     ParkGo3D_Activity.md   31 sơ đồ hoạt động (mỗi use case một sơ đồ)
 *     ParkGo3D_Sequence.md   31 sơ đồ tuần tự   (mỗi use case một sơ đồ)
 *     mmd/<nhóm>/<tên>.mmd   từng sơ đồ riêng — dán vào https://mermaid.live để xem / xuất ảnh
 */
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UCS } from './uc-specs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(ROOT, 'docs/diagrams/mermaid');

/* ------------------------------ tiện ích ------------------------------ */
// Nhãn trong "...": bỏ thẻ HTML (trừ <br>), thay ký tự Mermaid hiểu nhầm
const lbl = (s) => String(s)
  .replace(/<br\s*\/?>/g, '\u0000')
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '‹').replace(/&gt;/g, '›')
  .replace(/</g, '‹').replace(/>/g, '›')
  .replace(/"([^"]*)"/g, '“$1”').replace(/"/g, '”')
  .replace(/\u0000/g, '<br>');
// Văn bản thông điệp sequence: ';' là ký tự kết thúc lệnh trong Mermaid → đổi thành ' ·'
const msg = (s) => lbl(s).replace(/\s*;\s*/g, ' · ');
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);

const LANES = {
  user: 'Người gửi xe', res: 'Cư dân', staff: 'Nhân viên vận hành', admin: 'Quản trị viên',
  fe: 'Giao diện web', sys: 'Hệ thống (API + CSDL)', iot: 'Thiết bị IoT', gw: 'Gateway (đề xuất)',
};
const LANE_STYLE = {
  user: 'fill:#dae8fc,stroke:#6c8ebf', res: 'fill:#d5e8d4,stroke:#82b366', staff: 'fill:#ffe6cc,stroke:#d79b00',
  admin: 'fill:#f8cecc,stroke:#b85450', fe: 'fill:#eef4fc,stroke:#6c8ebf', sys: 'fill:#fff2cc,stroke:#d6b656',
  iot: 'fill:#e1d5e7,stroke:#9673a6', gw: 'fill:#f5f5f5,stroke:#666666',
};
const PARTS = {
  user: ['actor', 'Người gửi xe'], res: ['actor', 'Cư dân'], staff: ['actor', 'Nhân viên vận hành'], admin: ['actor', 'Quản trị viên'],
  sensor: ['participant', '«device» Cảm biến đỗ xe'], rfid: ['participant', '«device» Đầu đọc RFID'],
  barrier: ['participant', '«device» Barrier / bảng LED'], fe: ['participant', 'Giao diện web'],
  pg: ['participant', 'PostgREST (schema api)'], api: ['participant', 'Hàm API api.*'], ops: ['participant', 'Logic nghiệp vụ ops.*'],
  net: ['participant', 'Mạng chỉ đường net.*'], auth: ['participant', 'Xác thực api.login / auth.*'], iot: ['participant', 'Thu nhận IoT iot.*'],
  db: ['participant', 'Bảng CSDL PostGIS'], gw: ['participant', 'Gateway realtime (đề xuất)'],
};

/* ---------------------- Activity: flowchart + làn ---------------------- */
export function activityMermaid(uc) {
  const { lanes, flow } = uc.act;
  const byLane = Object.fromEntries(lanes.map((k) => [k, []]));
  const edges = [];
  const named = {};
  const pending = [];
  let n = 0;
  const node = (lane, def) => { const id = `n${++n}`; byLane[lane].push(`${id}${def}`); return id; };
  const edge = (a, b, label) => edges.push(label ? `${a} -->|"${lbl(label)}"| ${b}` : `${a} --> ${b}`);

  let lastLane = flow[0][1];
  let prev = node(lastLane, '((" "))');
  const starts = [prev], stops = [];
  let prevLabel = '';
  for (const item of flow) {
    if (item[0] === 'a') {
      const [, lane, text, name] = item;
      const id = node(lane, `("${lbl(text)}")`);
      if (prev) edge(prev, id, prevLabel);
      if (name) named[name] = id;
      prev = id; prevLabel = ''; lastLane = lane;
    } else if (item[0] === 'd') {
      const [, lane, q, mainLabel, branchLabel, branch, target] = item;
      const id = node(lane, `{"${lbl(q)}"}`);
      if (prev) edge(prev, id, prevLabel);
      let bprev = id, blabel = branchLabel, bl = lane;
      for (const [, bLane, bText] of branch) {
        const bid = node(bLane, `("${lbl(bText)}")`);
        edge(bprev, bid, blabel);
        bprev = bid; blabel = ''; bl = bLane;
      }
      if (target === 'end') { const s = node(bl, '(((" ")))'); stops.push(s); edge(bprev, s, blabel); }
      else if (target) pending.push([bprev, target, blabel]);
      prev = id; prevLabel = mainLabel; lastLane = lane;
    } else if (item[0] === 'goto') {
      pending.push([prev, item[1], prevLabel]);
      prev = null;
    }
  }
  if (prev) { const s = node(lastLane, '(((" ")))'); stops.push(s); edge(prev, s, prevLabel); }
  for (const [a, name, label] of pending) {
    if (!named[name]) throw new Error(`${uc.id}: không có nút "${name}"`);
    edge(a, named[name], label);
  }

  const out = ['flowchart TB'];
  lanes.forEach((k) => {
    out.push(`  subgraph L_${k}["${lbl(LANES[k])}"]`, '    direction TB');
    byLane[k].forEach((d) => out.push(`    ${d}`));
    out.push('  end');
  });
  edges.forEach((e) => out.push(`  ${e}`));
  out.push('  classDef startEnd fill:#000,stroke:#000,color:#fff');
  out.push(`  class ${[...starts, ...stops].join(',')} startEnd`);
  lanes.forEach((k) => out.push(`  style L_${k} ${LANE_STYLE[k]}`));
  return out.join('\n');
}

/* ------------------------- Sequence diagram -------------------------- */
export function sequenceMermaid(uc) {
  const { parts, msgs, fe } = uc.seq;
  const out = ['sequenceDiagram', '  autonumber'];
  for (const k of parts) {
    const [kind, label] = PARTS[k];
    const name = k === 'fe' && fe ? `${label} (${fe})` : label;
    out.push(`  ${kind} ${k} as ${msg(name)}`);
  }
  let depth = 1;
  const pad = () => '  '.repeat(depth);
  for (const m of msgs) {
    const [k] = m;
    if (k === '>') out.push(`${pad()}${m[1]}->>${m[2]}: ${msg(m[3])}`);
    else if (k === '<') out.push(`${pad()}${m[1]}-->>${m[2]}: ${msg(m[3])}`);
    else if (k === 'else') out.push(`${'  '.repeat(depth - 1)}else ${msg(m[1].replace(/^\[|\]$/g, ''))}`);
    else if (k === 'end') { depth--; out.push(`${pad()}end`); }
    else { out.push(`${pad()}${k} ${msg(m[1].replace(/^\[|\]$/g, ''))}`); depth++; }
  }
  return out.join('\n');
}

/* ============================ TỔNG QUAN =============================== */
const USE_CASE = `flowchart LR
  %% Mermaid không có ký hiệu use case riêng: tác nhân = hình người (stadium), use case = hình bầu dục (stadium)
  visitor(["👤 Khách vãng lai"]) -->|là| driver(["👤 Người gửi xe"])
  resident(["👤 Cư dân"]) -->|là| driver
  admin(["👤 Quản trị viên (ADMIN)"]) -->|kế thừa| op(["👤 Nhân viên vận hành (OPERATOR)"])
  sensor(["📟 Cảm biến đỗ xe"])
  rfid(["📟 Đầu đọc RFID / Barrier"])

  subgraph SYS["Hệ thống ParkGo 3D"]
    subgraph PUB["Phân hệ công khai — không cần đăng nhập"]
      UC01(["UC01 Xem bản đồ 3D/2D theo tầng (LOD)"])
      UC02(["UC02 Gửi xe — tìm và giữ chỗ trống"])
      UC03(["UC03 Nhập biển số, cổng, loại xe"])
      UC04(["UC04 Khai báo chủ xe cư dân"])
      UC05(["UC05 Chỉ đường tới ô / căn hộ"])
      UC06(["UC06 Xem xe của tôi (mở vé)"])
      UC07(["UC07 Tìm xe theo biển số"])
      UC08(["UC08 Hủy giữ chỗ"])
      UC09(["UC09 Xác nhận đã đỗ"])
      UC10(["UC10 Ra bãi và thanh toán"])
      UC11(["UC11 Chỉ đường sơ tán"])
      UC12(["UC12 Xếp hạng ô trống theo đường đi ngắn nhất"])
      UC13(["UC13 Nhận mã vé điện tử"])
      UC14(["UC14 Tính phí gửi xe"])
    end
    subgraph MGR["Phân hệ quản lý — đăng nhập JWT"]
      UC20(["UC20 Đăng nhập / đăng xuất"])
      UC21(["UC21 Giám sát bảng điều hành"])
      UC22(["UC22 Quản lý phiên gửi xe"])
      UC23(["UC23 Đổi trạng thái ô đỗ"])
      UC24(["UC24 Khóa / mở khu vực"])
      UC25(["UC25 Thống kê lấp đầy theo giờ"])
      UC26(["UC26 Cho xe ra theo biển số"])
      UC27(["UC27 Hủy giữ chỗ hộ khách"])
      UC30(["UC30 Quản lý tài khoản nhân viên"])
      UC31(["UC31 Quản lý dữ liệu không gian (LOD0–LOD3)"])
      UC32(["UC32 Đặt lại mật khẩu / khóa tài khoản"])
      UC33(["UC33 Kiểm tra topology mạng chỉ đường"])
    end
    subgraph DEV["Phân hệ thiết bị IoT — tự động"]
      UC40(["UC40 Cập nhật trạng thái ô"])
      UC41(["UC41 Ghi nhận xe cư dân vào bằng thẻ RFID"])
      UC42(["UC42 Ghi nhận xe ra, mở barrier"])
      UC43(["UC43 Phát sự kiện thời gian thực (pg_notify)"])
      UC44(["UC44 Tự động hủy giữ chỗ quá hạn"])
    end
  end

  driver --- UC01
  driver --- UC02
  driver --- UC05
  driver --- UC06
  driver --- UC07
  driver --- UC10
  driver --- UC11
  UC02 -.->|«include»| UC03
  UC02 -.->|«include»| UC12
  UC02 -.->|«include»| UC13
  UC04 -.->|«extend»| UC02
  UC08 -.->|«extend»| UC06
  UC09 -.->|«extend»| UC06
  UC10 -.->|«include»| UC14

  op --- UC20
  op --- UC21
  op --- UC22
  op --- UC23
  op --- UC24
  admin --- UC30
  admin --- UC31
  admin --- UC33
  UC21 -.->|«include»| UC20
  UC25 -.->|«extend»| UC21
  UC26 -.->|«extend»| UC22
  UC27 -.->|«extend»| UC22
  UC32 -.->|«extend»| UC30

  sensor --- UC40
  rfid --- UC41
  rfid --- UC42
  UC40 -.->|«include»| UC43
  UC42 -.->|«include»| UC43
  UC41 -.->|«include»| UC12
  UC42 -.->|«include»| UC14

  classDef actor fill:#fff,stroke:#333,stroke-width:2px
  classDef pub fill:#dae8fc,stroke:#6c8ebf
  classDef res fill:#d5e8d4,stroke:#82b366
  classDef opr fill:#ffe6cc,stroke:#d79b00
  classDef adm fill:#f8cecc,stroke:#b85450
  classDef dev fill:#e1d5e7,stroke:#9673a6
  class visitor,resident,driver,op,admin,sensor,rfid actor
  class UC01,UC02,UC03,UC05,UC06,UC07,UC08,UC09,UC10,UC11,UC12,UC13,UC14 pub
  class UC04 res
  class UC20,UC21,UC22,UC23,UC24,UC25,UC26,UC27 opr
  class UC30,UC31,UC32,UC33 adm
  class UC40,UC41,UC42,UC43,UC44 dev`;

const ACTIVITY_8_BUOC = `flowchart TB
  subgraph L1["Người gửi xe (web / mobile)"]
    direction TB
    s0((" ")) --> a1("Bước 1 — Tới cổng vào, mở Gửi xe: nhập biển số, cổng, loại xe, điểm đến")
    a1 --> d1{"Chủ xe là cư dân?"}
    d1 -->|Có| a2("Khai báo họ tên, SĐT, căn hộ")
    a5("Thông báo bãi đã đầy") --> e1(((" ")))
    a9("Bước 5 — Nhận vé điện tử, xem tuyến 3D, chỉ dẫn từng bước")
    a10("Lái xe tới ô và đỗ xe")
    a13("Đi tới căn hộ / tiện ích. Khi về: Xe của tôi → tìm xe")
    a14("Bước 7 — Ra cổng: biển số + mã vé (cư dân có thể quẹt thẻ RFID)")
  end
  subgraph L2["Hệ thống ParkGo (PostgREST + PostGIS)"]
    direction TB
    a3("Chuẩn hóa biển số, kiểm tra phiên đang mở, lưu ops.vehicle")
    a4("Bước 2 — Xếp hạng ô FREE theo thời gian lái + đi bộ tới điểm đến")
    d2{"Còn ô phù hợp?"}
    a6("Bước 3 — Khóa ô (FOR UPDATE SKIP LOCKED) → RESERVED, tạo phiên + mã vé")
    f1[" "]
    a7("Bước 4 — net.shortest_path (DRIVING) → GeoJSON 3D")
    a12("Bước 6 — ingest_sensor → confirm_parked: ô OCCUPIED, phiên PARKED")
    a15("complete_session: tính phí theo ops.tariff, phiên COMPLETED")
    a16("Bước 8 — Trả ô về FREE, cập nhật bản đồ") --> e2(((" ")))
  end
  subgraph L3["Thiết bị IoT (barrier, cảm biến)"]
    direction TB
    a8("Mở barrier cổng vào")
    a11("Cảm biến phát hiện xe (occupied = true)")
    a17("Mở barrier cổng ra")
  end
  d1 -->|Không| a3
  a2 --> a3 --> a4 --> d2
  d2 -->|Không| a5
  d2 -->|Có| a6 --> f1
  f1 --> a7 & a8
  a7 --> a9 --> a10 --> a11 --> a12 --> a13 --> a14 --> a15
  a15 --> a17
  a15 --> a16
  classDef startEnd fill:#000,stroke:#000,color:#fff
  classDef bar fill:#000,stroke:#000,color:#000
  class s0,e1,e2 startEnd
  class f1 bar
  style L1 fill:#dae8fc,stroke:#6c8ebf
  style L2 fill:#fff2cc,stroke:#d6b656
  style L3 fill:#e1d5e7,stroke:#9673a6`;

const CLASS_DIAGRAM = `classDiagram
  direction LR
  namespace indoor {
    class Building {
      +text building_id «PK»
      +text code
      +text name
      +text address
      +Point4326 anchor_wgs84
      +float anchor_rotation_deg
      +PolygonZ footprint «LOD0»
      +PolygonZ podium_footprint
      +to_wgs84(geom) geometry
      +building_model() json
    }
    class ModelAsset {
      +bigint asset_id «PK»
      +int lod 0..3
      +text uri
      +text format = GLB
      +float min_distance_m
      +float max_distance_m
    }
    class Level {
      +text level_id «PK»
      +text name
      +text short_name
      +int ordinal
      +float elevation_m
      +text floorplan_uri
      +PolygonZ footprint «LOD1»
    }
    class Space {
      +text space_id «PK»
      +text space_class
      +text name
      +jsonb properties
      +PolygonZ geom «LOD2»
      +float area_m2 «generated»
    }
    class ParkingSlot {
      +text slot_id «PK»
      +text zone
      +int slot_number
      +SlotType slot_type
      +SlotStatus status
      +float heading_deg
      +PointZ center
      +timestamptz status_changed_at
      +rank_free_slots(gate, type, dest)
      +allocate_slot(vehicle, gate)
      +confirm_parked(slot)
      +slot_vacated(slot)
      +set_slot_status(slot, status)
    }
  }
  namespace net {
    class Node {
      +bigint node_id «PK»
      +text code
      +text node_type
      +text label
      +PointZ geom
    }
    class Edge {
      +bigint edge_id «PK»
      +text edge_type
      +TravelMode[] allowed_modes
      +bool is_closed
      +LineStringZ geom
      +float length_m «generated»
      +float dz_m «generated»
      +edge_cost(mode) float
      +shortest_path(src, targets, mode)
      +travel_costs_from(src, mode)
      +topology_report() json
    }
    class SlotTravelCost {
      +bigint gate_node_id «PK,FK»
      +text slot_id «PK,FK»
      +float drive_cost_s
      +refresh_slot_travel_cost()
    }
  }
  namespace iot {
    class Device {
      +text device_id «PK»
      +text device_type
      +text status
      +timestamptz last_seen_at
      +PointZ geom «LOD3»
      +ingest_sensor(device, occupied, cm)
    }
    class SensorEvent {
      +bigint event_id «PK»
      +bool occupied
      +real distance_cm
      +timestamptz observed_at
    }
  }
  namespace ops {
    class Vehicle {
      +text vehicle_id «PK»
      +text plate
      +text plate_key «unique»
      +VehicleType vehicle_type
      +OwnerKind owner_kind
      +text owner_name
      +text owner_phone
      +text rfid_tag
      +plate_key(plate) text
    }
    class ParkingSession {
      +bigint session_id «PK»
      +text entry_gate
      +text exit_gate
      +SessionStatus status
      +text ticket_code
      +timestamptz entered_at
      +timestamptz reserved_at
      +timestamptz reservation_expires_at
      +timestamptz parked_at
      +timestamptz exited_at
      +int fee_vnd
      +text allocation_strategy
      +check_in(plate, gate) json
      +session_by_ticket(plate, ticket)
      +complete_session(id, gate)
      +cancel_reservation(id)
      +expire_reservations() int
    }
    class SlotStatusLog {
      +bigint log_id «PK»
      +SlotStatus old_status
      +SlotStatus new_status
      +text source
      +timestamptz changed_at
    }
    class ZoneLock {
      +bigint lock_id «PK»
      +text reason
      +Polygon geom
      +timestamptz locked_from
      +timestamptz locked_until
      +timestamptz released_at
      +text created_by
      +lock_zone(level, wkt, reason)
      +release_zone(id)
    }
    class Tariff {
      +VehicleType vehicle_type «PK»
      +int block_minutes
      +int first_block_vnd
      +int next_block_vnd
      +int free_minutes
      +calc_fee(type, from, to) int
    }
  }
  namespace auth {
    class StaffUser {
      +text username «PK»
      +text password_hash
      +text full_name
      +StaffRole role
      +bool active
      +timestamptz last_login_at
      +login(user, pass) token
      +create_staff()
      +update_staff()
      +reset_staff_password()
    }
    class AuthSettings {
      +text jwt_secret
      +interval token_ttl = 8h
      +sign_jwt(payload) text
      +hash_password(pw) text
    }
  }
  class SlotStatus {
    <<enumeration>>
    FREE
    RESERVED
    OCCUPIED
    BLOCKED
  }
  class SessionStatus {
    <<enumeration>>
    RESERVED
    PARKED
    COMPLETED
    CANCELLED
    EXPIRED
  }
  class TravelMode {
    <<enumeration>>
    DRIVING
    WALKING
    ACCESSIBLE
    EVACUATION
  }
  class SlotType {
    <<enumeration>>
    STANDARD
    EV
    ACCESSIBLE
    WIDE
  }
  class VehicleType {
    <<enumeration>>
    CAR
    EV
    ACCESSIBLE
    SUV
  }
  class OwnerKind {
    <<enumeration>>
    RESIDENT
    VISITOR
  }
  class StaffRole {
    <<enumeration>>
    OPERATOR
    ADMIN
  }
  Building "1" *-- "1..*" Level : có
  Building "1" *-- "0..4" ModelAsset : LOD0–3
  Level "1" *-- "*" Space : chứa
  Space "1" -- "0..1" ParkingSlot : là ô đỗ
  Space "0..1" -- "*" Node : đại diện (dual graph)
  Node "1" -- "*" Edge : source / target
  ParkingSlot "1" -- "1" Node : node_id
  SlotTravelCost "*" -- "1" ParkingSlot
  Device "*" -- "0..1" ParkingSlot : gắn với
  Device "1" *-- "*" SensorEvent : phát
  Vehicle "1" -- "*" ParkingSession : gửi
  ParkingSession "*" -- "0..1" ParkingSlot : chiếm
  ParkingSession "0..1" -- "*" SlotStatusLog
  Vehicle "*" -- "0..1" Space : căn hộ (cư dân)
  ParkingSession ..> Tariff : «use» calc_fee
  ZoneLock ..> StaffUser : created_by
  StaffUser ..> AuthSettings : «use»`;

const SITE_MAP = `flowchart TB
  root["ParkGo 3D — SPA (Vite + Three.js), định tuyến #/route"]
  root --> pub["Khu công khai<br>người gửi xe, khách — không đăng nhập"]
  root --> mgr["Khu quản lý<br>bộ phận quản lý — đăng nhập JWT"]
  pub --> map["Bản đồ /map<br>menu rail + tab"]
  pub --> find["Gửi xe /find<br>menu rail + tab"]
  pub --> nav["Chỉ đường /navigate<br>menu rail"]
  pub --> mycar["Xe của tôi /my-car<br>menu rail + tab"]
  pub --> more["Tiện ích /more<br>menu tab (mobile)"]
  pub --> evac["Sơ tán /evacuation"]
  pub --> login["Đăng nhập quản lý /login"]
  mgr --> dash["Điều hành /dashboard<br>quyền OPERATOR, ADMIN"]
  mgr --> adm["Dữ liệu và TK /admin<br>chỉ ADMIN"]
  map --- f_map["• Mô hình 3D, LOD theo khoảng cách camera<br>• Mặt bằng 2D từng tầng<br>• Chọn tầng, cắt tầng<br>• Màu trạng thái ô (3 giây)<br>• Bấm ô / phòng xem thông tin"]
  find --- f_find["B1 Biển số; Khách vãng lai / Cư dân (họ tên, SĐT, căn hộ)<br>B2 Cổng vào, loại xe<br>B3 Điểm đến<br>• Ô gợi ý (Dijkstra)<br>• Giữ chỗ → vé 6 ký tự"]
  nav --- f_nav["• Lái xe: cổng → ô<br>• Đi bộ: ô → căn hộ<br>• Chế độ xe lăn<br>• Chỉ dẫn từng bước<br>• Xác nhận đã đỗ"]
  mycar --- f_mycar["Tab Xe đang đỗ: vé, vị trí, phí tạm tính, Hủy giữ chỗ, Ra bãi<br>Tab Tìm biển số: vị trí xe<br>• Mở vé bằng biển số + mã vé"]
  more --- f_more["• Điểm đến mặc định<br>• Lối tắt Sơ tán, Chỉ đường<br>• Đăng nhập / Đăng xuất"]
  evac --- f_evac["• Tuyến tới lối thoát gần nhất<br>• Không dùng thang máy<br>• Né khu vực bị khóa"]
  login --- f_login["• Tên đăng nhập + mật khẩu<br>• JWT hạn 8 giờ<br>• Quay lại trang yêu cầu"]
  dash --- f_dash["• KPI, bản đồ trạng thái theo tầng<br>• Biểu đồ lấp đầy theo giờ<br>• Danh sách phiên + chủ xe cư dân<br>• Cho xe ra, hủy giữ chỗ<br>• Đổi trạng thái ô<br>• Khóa / mở khu vực"]
  adm --- f_adm["Tab Dữ liệu không gian (LOD)<br>Tab Mạng chỉ đường (topology)<br>Tab Người dùng và phân quyền"]
  find -.->|Bắt đầu dẫn đường| nav
  find -.->|Xem xe của tôi| mycar
  mycar -.->|Chỉ đường tới xe| nav
  more -.->|Sơ tán| evac
  more -.->|Đăng nhập| login
  login -.->|Đăng nhập thành công| dash
  dash -.->|ADMIN| adm
  classDef pubc fill:#dae8fc,stroke:#6c8ebf
  classDef opc fill:#ffe6cc,stroke:#d79b00
  classDef adc fill:#f8cecc,stroke:#b85450
  classDef feat fill:#fff,stroke:#999,text-align:left
  class pub,map,find,nav,mycar,more,evac,login pubc
  class mgr,dash opc
  class adm adc
  class f_map,f_find,f_nav,f_mycar,f_more,f_evac,f_login,f_dash,f_adm feat`;

const USER_FLOWS = `flowchart TB
  subgraph V["Khách vãng lai — không đăng nhập"]
    direction LR
    v1["Bản đồ /map"] --> v2["Gửi xe /find<br>nhập biển số"] --> v3["Chọn ô gợi ý<br>→ nhận vé"] --> v4["Chỉ đường /navigate<br>cổng → ô"] --> v5["Xác nhận đã đỗ"] --> v6["Xe của tôi /my-car<br>tìm xe khi về"] --> v7["Ra bãi: biển số<br>+ mã vé, trả phí"]
  end
  subgraph R["Cư dân — không đăng nhập"]
    direction LR
    r1["Gửi xe /find<br>chọn Cư dân"] --> r2["Khai báo họ tên,<br>SĐT, căn hộ"] --> r3["Điểm đến = căn hộ<br>→ ô gần thang máy"] --> r4["Vé + chỉ đường<br>ô → căn hộ"] --> r5["Xe của tôi /my-car"] --> r6["Ra bãi: mã vé<br>hoặc thẻ RFID"]
  end
  subgraph O["Nhân viên vận hành — OPERATOR"]
    direction LR
    o1["Tiện ích /more<br>→ Đăng nhập"] --> o2["/login<br>JWT role operator"] --> o3["Điều hành /dashboard<br>KPI"] --> o4["Cho xe ra, hủy giữ chỗ,<br>đổi trạng thái ô"] --> o5["Khóa / mở khu vực"] --> o6["Đăng xuất"]
    o3 -.-> o7["Thử mở /admin → 403 từ chối"]
  end
  subgraph A["Quản trị viên — ADMIN"]
    direction LR
    a1["/login<br>JWT role gis_admin"] --> a2["Điều hành /dashboard"] --> a3["Dữ liệu và TK /admin"] --> a4["Quản lý tài khoản<br>nhân viên"] --> a5["Kiểm tra LOD,<br>topology mạng"] --> a6["Đăng xuất"]
  end
  V ~~~ R ~~~ O ~~~ A
  style V fill:#dae8fc,stroke:#6c8ebf
  style R fill:#d5e8d4,stroke:#82b366
  style O fill:#ffe6cc,stroke:#d79b00
  style A fill:#f8cecc,stroke:#b85450
  classDef deny fill:#fff,stroke:#b85450,stroke-dasharray:4,color:#b85450
  class o7 deny`;

export const OVERVIEW = [
  ['1_Use_case', 'Sơ đồ Use case tổng quát', USE_CASE],
  ['2_Activity_tong_quan_8_buoc', 'Sơ đồ hoạt động tổng quan — luồng gửi xe 8 bước', ACTIVITY_8_BUOC],
  ['3_Class_diagram', 'Sơ đồ lớp — Indoor GIS, mô hình mạng, LOD, vận hành', CLASS_DIAGRAM],
  ['4_Site_map', 'Site map — cấu trúc màn hình và quyền truy cập', SITE_MAP],
  ['5_Luong_theo_nguoi_dung', 'Luồng hoạt động theo từng loại người dùng', USER_FLOWS],
];

/* ============================== GHI FILE ============================== */
function writeAll() {
  rmSync(OUT, { recursive: true, force: true });
  const groups = {
    tong_quan: OVERVIEW.map(([file, title, code]) => ({ file, title, code })),
    activity: UCS.map((uc) => ({ file: slug(`${uc.id} ${uc.name}`), title: `${uc.id} — ${uc.name}`, actor: uc.actor, code: activityMermaid(uc) })),
    sequence: UCS.map((uc) => ({ file: slug(`${uc.id} ${uc.name}`), title: `${uc.id} — ${uc.name}`, actor: uc.actor, code: sequenceMermaid(uc) })),
  };
  const mdNames = { tong_quan: 'ParkGo3D_TongQuan.md', activity: 'ParkGo3D_Activity.md', sequence: 'ParkGo3D_Sequence.md' };
  const mdTitles = {
    tong_quan: 'Sơ đồ tổng quan ParkGo 3D (Mermaid)',
    activity: 'Sơ đồ hoạt động theo từng use case (Mermaid)',
    sequence: 'Sơ đồ tuần tự theo từng use case (Mermaid)',
  };
  for (const [g, items] of Object.entries(groups)) {
    mkdirSync(resolve(OUT, 'mmd', g), { recursive: true });
    const md = [`# ${mdTitles[g]}`, '', '> Sinh tự động bởi `tools/diagrams/gen-mermaid.mjs` — sửa nội dung trong `tools/diagrams/uc-specs.mjs` rồi chạy lại.', ''];
    md.push('## Mục lục', '', ...items.map((it) => `- [${it.title}](#${slug(it.title).toLowerCase()})`), '');
    for (const it of items) {
      writeFileSync(resolve(OUT, 'mmd', g, `${it.file}.mmd`), `${it.code}\n`);
      md.push(`<a id="${slug(it.title).toLowerCase()}"></a>`, '', `## ${it.title}`, '');
      if (it.actor) md.push(`Tác nhân: ${it.actor}`, '');
      md.push('```mermaid', it.code, '```', '');
    }
    writeFileSync(resolve(OUT, mdNames[g]), md.join('\n'));
    console.log(`Đã ghi docs/diagrams/mermaid/${mdNames[g]} (${items.length} sơ đồ)`);
  }
  return groups;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeAll();
export { writeAll };
