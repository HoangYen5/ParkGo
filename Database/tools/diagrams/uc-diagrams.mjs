/**
 * Dựng sơ đồ hoạt động và sơ đồ tuần tự cho từng use case từ uc-specs.mjs.
 */
import { Page, Sequence, C, col, S } from './drawio.mjs';

const LANES = {
  user:  ['Người gửi xe', C.public],
  res:   ['Cư dân', C.resident],
  staff: ['Nhân viên vận hành', C.operator],
  admin: ['Quản trị viên', C.admin],
  fe:    ['Giao diện web (SPA)', C.public],
  sys:   ['Hệ thống (PostgREST + CSDL PostGIS)', C.db],
  iot:   ['Thiết bị IoT (cảm biến, RFID, barrier)', C.device],
  gw:    ['Gateway realtime (đề xuất)', C.system],
};

const PARTS = {
  user:    ['«actor»<br><b>Người gửi xe</b>', C.public],
  res:     ['«actor»<br><b>Cư dân</b>', C.resident],
  staff:   ['«actor»<br><b>Nhân viên vận hành</b>', C.operator],
  admin:   ['«actor»<br><b>Quản trị viên</b>', C.admin],
  sensor:  ['«device»<br><b>Cảm biến đỗ xe</b>', C.device],
  rfid:    ['«device»<br><b>Đầu đọc RFID</b>', C.device],
  barrier: ['«device»<br><b>Barrier / bảng LED</b>', C.device],
  fe:      ['<b>Giao diện web</b>', C.public],
  pg:      ['<b>PostgREST</b><br>schema api', C.system],
  api:     ['<b>Hàm API</b><br>api.*', C.db],
  ops:     ['<b>Logic nghiệp vụ</b><br>ops.*', C.db],
  net:     ['<b>Mạng chỉ đường</b><br>net.*', C.db],
  auth:    ['<b>Xác thực</b><br>api.login / auth.*', C.db],
  iot:     ['<b>Thu nhận IoT</b><br>iot.*', C.db],
  db:      ['<b>Bảng CSDL</b><br>PostGIS', C.db],
  gw:      ['<b>Gateway realtime</b><br>(đề xuất)', C.system],
};

const LW = 560;            // bề rộng làn
const MAIN_DX = 165;       // tâm cột chính trong làn
const SIDE_DX = 425;       // tâm cột nhánh phụ trong làn
const MAIN_W = 290, SIDE_W = 210;

const textH = (t, w) => {
  const plain = t.replace(/<[^>]+>/g, '');
  const perLine = Math.floor(w / 6.4);
  const lines = Math.max(1, Math.ceil(plain.length / perLine));
  return Math.max(46, 18 + lines * 15);
};

function header(p, uc, kind) {
  p.v(`<b>${kind} — ${uc.id}: ${uc.name}</b>`, 20, 10, 1400, 28, 'text;html=1;fontSize=17;align=left;verticalAlign=middle;');
  p.v(`Tác nhân: ${uc.actor}`, 20, 38, 1400, 20, 'text;html=1;fontSize=12;align=left;verticalAlign=middle;fontColor=#555555;');
}

/* --------------------------- Sơ đồ hoạt động --------------------------- */
export function activityPage(uc) {
  const { lanes, flow } = uc.act;
  const p = new Page(`${uc.id} ${uc.name}`.slice(0, 60), lanes.length * LW + 60, 800);
  header(p, uc, 'Sơ đồ hoạt động');
  const X0 = 20, Y0 = 70;
  const lx = Object.fromEntries(lanes.map((k, i) => [k, X0 + i * LW]));
  const main = (k) => lx[k] + MAIN_DX;
  const side = (k) => lx[k] + SIDE_DX;
  const color = (k) => LANES[k][1];
  const E = S.arrow;

  const named = {};
  const pending = [];
  const geo = {};      // id → {x, y, w, h, lane, col}
  const put = (id, x, yy, w, h, lane, colKind) => { geo[id] = { x, y: yy, w, h, lane, col: colKind }; return id; };
  const sideBusy = {};
  let y = Y0 + 50;
  let lastLane = flow[0][1];

  const stopAt = (cx, yy) => p.v('', cx - 16, yy, 32, 32, 'ellipse;html=1;shape=endState;fillColor=#000000;strokeColor=#000000;');
  let prev = p.v('', main(lastLane) - 15, y, 30, 30, 'ellipse;html=1;fillColor=#000000;strokeColor=#000000;');
  let prevLabel = '';
  let prevIsDec = false;
  y += 62;

  const link = (a, b, label = '', extra = '') => p.e(a, b, label, E + extra);

  for (const item of flow) {
    const [kind] = item;
    if (kind === 'a') {
      const [, lane, text, name] = item;
      const h = textH(text, MAIN_W);
      const id = put(p.v(text, main(lane) - MAIN_W / 2, y, MAIN_W, h, `${S.action}${col(color(lane))}`), main(lane) - MAIN_W / 2, y, MAIN_W, h, lane, 'main');
      if (prev) link(prev, id, prevLabel, prevIsDec ? 'exitX=0.5;exitY=1;exitDx=0;exitDy=0;' : '');
      if (name) named[name] = id;
      prevIsDec = false;
      prev = id; prevLabel = ''; lastLane = lane;
      y += h + 36;
    } else if (kind === 'd') {
      const [, lane, q, mainLabel, branchLabel, branch, target] = item;
      const id = put(p.v(q, main(lane) - 95, y, 190, 76, 'rhombus;whiteSpace=wrap;html=1;fontSize=11;fillColor=#ffffff;strokeColor=#000000;'), main(lane) - 95, y, 190, 76, lane, 'main');
      if (prev) link(prev, id, prevLabel, prevIsDec ? 'exitX=0.5;exitY=1;exitDx=0;exitDy=0;' : '');
      let bprev = id, blabel = branchLabel, by = y + 6, bl = lane;
      branch.forEach(([, bLane, bText], i) => {
        by = Math.max(by, sideBusy[bLane] ?? 0);
        const h = textH(bText, SIDE_W);
        const bid = put(p.v(bText, side(bLane) - SIDE_W / 2, by, SIDE_W, h, `${S.action}${col(color(bLane))}`), side(bLane) - SIDE_W / 2, by, SIDE_W, h, bLane, 'side');
        link(bprev, bid, blabel, i === 0 && bLane === lane ? 'exitX=1;exitY=0.5;exitDx=0;exitDy=0;' : '');
        bprev = bid; blabel = ''; bl = bLane;
        by += h + 30;
        sideBusy[bLane] = by;
      });
      if (target === 'end') {
        by = Math.max(by, sideBusy[bl] ?? 0);
        const s = stopAt(side(bl), by);
        link(bprev, s, blabel, bprev === id ? 'exitX=1;exitY=0.5;exitDx=0;exitDy=0;' : '');
        sideBusy[bl] = by + 50;
      } else if (target) {
        pending.push([bprev, target, blabel, bprev === id]);
      }
      prev = id; prevLabel = mainLabel; lastLane = lane; prevIsDec = true;
      y += 76 + 36;
    } else if (kind === 'goto') {
      pending.push([prev, item[1], prevLabel, false]);
      prev = null;
    }
  }
  if (prev) link(prev, stopAt(main(lastLane), y), prevLabel, prevIsDec ? 'exitX=0.5;exitY=1;exitDx=0;exitDy=0;' : '');
  y += 50;
  // Mũi tên nhảy tới / quay lại: đi theo rãnh lề làn để không cắt qua các nút
  for (const [a, name, label] of pending) {
    const b = named[name];
    if (!b) throw new Error(`${uc.id}: không có nút "${name}"`);
    const A = geo[a], B = geo[b];
    const acy = A.y + A.h / 2, bcy = B.y + B.h / 2;
    const fromSide = A.col === 'side';
    const gx = fromSide ? lx[A.lane] + LW - 12 : lx[A.lane] + 10;
    const exit = fromSide ? 'exitX=1;exitY=0.5;' : 'exitX=0;exitY=0.5;';
    const entry = gx > B.x + B.w / 2 ? 'entryX=1;entryY=0.5;' : 'entryX=0;entryY=0.5;';
    p.e(a, b, label, `edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;fontSize=11;${exit}exitDx=0;exitDy=0;${entry}entryDx=0;entryDy=0;`,
      [[gx, acy], [gx, bcy]]);
  }

  const bottom = Math.max(y, ...Object.values(sideBusy)) + 20;
  const laneCells = lanes.map((k) => p.v(`<b>${LANES[k][0]}</b>`, lx[k], Y0, LW, bottom - Y0,
    `swimlane;startSize=34;html=1;fontSize=13;${col(LANES[k][1])}swimlaneFillColor=#ffffff;`));
  // đưa làn xuống lớp dưới cùng
  const n = laneCells.length;
  p.cells.unshift(...p.cells.splice(p.cells.length - n, n));
  p.height = bottom + 40;
  return p;
}

/* --------------------------- Sơ đồ tuần tự ----------------------------- */
export function sequencePage(uc) {
  const { parts, msgs, fe } = uc.seq;
  const p = new Page(`${uc.id} ${uc.name}`.slice(0, 60), 1600, 900);
  header(p, uc, 'Sơ đồ tuần tự');
  const q = new Sequence(p, parts.map((k) => {
    const [label, c] = PARTS[k];
    return [k, k === 'fe' && fe ? `${label}<br>${fe}` : label, c];
  }), { top: 70, gap: 245 });
  for (const m of msgs) {
    const [k] = m;
    if (k === '>') q.msg(m[1], m[2], m[3]);
    else if (k === '<') q.msg(m[1], m[2], m[3], true);
    else if (k === 'else') q.else(m[1]);
    else if (k === 'end') q.end();
    else q.begin(k, m[1], m[2], m[3]);
  }
  q.finish();
  return p;
}
