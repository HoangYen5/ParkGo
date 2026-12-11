/**
 * Kiểm thử thuật toán định vị trong nhà (PDR + bám tuyến) bằng dữ liệu cảm biến tổng hợp.
 *   node tools/test-positioning.mjs
 */
import assert from 'node:assert/strict';
import { StepDetector, HeadingFusion, wrap } from '../frontend/src/services/positioning/pdr.js';
import { RouteTracker } from '../frontend/src/services/positioning/routeTracker.js';
import { wgs84ToLocal } from '../frontend/src/services/positioning/NavigationSession.js';

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log(`  ✔ ${name}`); };

/* Gia tốc kế khi đi bộ: trọng lực + dao động ~2 bước/giây, lấy mẫu 50 Hz */
function walkSignal(seconds, { hz = 2, amp = 2.2, noise = 0.15, rate = 50 } = {}) {
  const out = [];
  for (let i = 0; i < seconds * rate; i += 1) {
    const t = i / rate;
    const a = 9.81 + amp * Math.sin(2 * Math.PI * hz * t) + noise * Math.sin(37 * t);
    out.push([t, 0.3, 0.2, a]);
  }
  return out;
}

console.log('StepDetector');
test('đếm đúng số bước khi đi bộ 10 giây (~20 bước)', () => {
  const d = new StepDetector();
  let n = 0;
  let len = 0;
  for (const [t, x, y, z] of walkSignal(10)) { const s = d.onSample(t, x, y, z); n += s.length; len += s.reduce((a, b) => a + b, 0); }
  assert.ok(n >= 18 && n <= 21, `số bước ${n}`);
  const avg = len / n;
  assert.ok(avg > 0.45 && avg < 0.9, `chiều dài bước TB ${avg.toFixed(2)} m`);
});
test('đứng yên / rung nhẹ không sinh bước', () => {
  const d = new StepDetector();
  let n = 0;
  for (const [t, x, y, z] of walkSignal(8, { amp: 0.2 })) n += d.onSample(t, x, y, z).length;
  assert.equal(n, 0);
});
test('một cú lắc đơn lẻ không được tính là bước', () => {
  const d = new StepDetector();
  let n = 0;
  for (let i = 0; i < 300; i += 1) {
    const t = i / 50;
    const z = 9.81 + (i > 100 && i < 110 ? 4 * Math.sin(((i - 100) / 10) * 2 * Math.PI) : 0);
    n += d.onSample(t, 0, 0, z).length;
  }
  assert.equal(n, 0);
});

console.log('HeadingFusion');
test('la bàn nhiễu bị loại, hướng bám con quay', () => {
  const f = new HeadingFusion(0);
  let h = null;
  for (let i = 0; i < 10; i += 1) h = f.update(90, 0); // khởi động: la bàn 90°, con quay 0
  assert.ok(Math.abs(wrap(h - 90)) < 1);
  h = f.update(200, 0); // nhiễu từ (thép) — lệch 110°
  assert.ok(Math.abs(wrap(h - 90)) < 2, `hướng ${h}`);
  assert.equal(f.dropped, 1);
  h = f.update(null, 30); // xoay người 30° theo con quay
  assert.ok(Math.abs(wrap(h - 120)) < 2, `hướng ${h}`);
});

/* Lộ trình chữ L: đi Bắc 20 m, rẽ phải đi Đông 15 m, thang máy lên tầng, đi Bắc 10 m */
function journey() {
  const pts = [
    { x: 0, y: 0, z: 0, level: 'B2' }, { x: 0, y: 20, z: 0, level: 'B2' }, { x: 15, y: 20, z: 0, level: 'B2' },
    { x: 15, y: 20, z: 21, level: 'L07' }, { x: 15, y: 30, z: 21, level: 'L07' },
  ];
  const steps = [
    { kind: 'MOVE', from: 0, to: 1, distance: 20, duration: 15, title: 'Đi thẳng 20 m rồi rẽ phải', icon: 'turn_right', leg: 0, level: 'B2' },
    { kind: 'MOVE', from: 1, to: 2, distance: 15, duration: 11, title: 'Đi thẳng 15 m tới Thang máy', icon: 'straight', leg: 0, level: 'B2' },
    { kind: 'ELEVATOR', from: 2, to: 3, distance: 21, duration: 30, title: 'Đi thang máy lên Tầng 7', icon: 'elevator', leg: 0, level: 'L07' },
    { kind: 'MOVE', from: 3, to: 4, distance: 10, duration: 8, title: 'Đi thẳng 10 m tới Phòng', icon: 'straight', leg: 0, level: 'L07' },
    { kind: 'ARRIVE', from: 4, to: 4, distance: 0, duration: 0, title: 'Đến Phòng', icon: 'flag', leg: 0, level: 'L07' },
  ];
  return { legs: [{ mode: 'WALKING', plan: { points: pts, steps } }], steps };
}

console.log('RouteTracker');
test('đi thẳng theo tuyến: bước hiện tại và quãng còn lại cập nhật', () => {
  const tr = new RouteTracker(journey());
  for (let i = 0; i < 10; i += 1) tr.onMoved(0.7, 0);
  const st = tr.state();
  assert.equal(st.stepIndex, 0);
  assert.ok(Math.abs(st.toStepEnd - 13) < 0.01);
  assert.ok(Math.abs(st.position.y - 7) < 0.01);
});
test('chưa rẽ thì chấm chờ ở góc; đi thẳng quá xa mới coi là lệch tuyến', () => {
  const tr = new RouteTracker(journey());
  for (let i = 0; i < 23; i += 1) tr.onMoved(1, 0); // đi Bắc 23 m, góc ở 20 m
  assert.ok(Math.abs(tr.s - 20) < 0.01, `s=${tr.s}`);
  assert.equal(tr.state().offRoute, false);
  for (let i = 0; i < 5; i += 1) tr.onMoved(1, 0); // vượt góc > 6 m
  assert.equal(tr.state().offRoute, true);
});
test('rẽ phải tại góc → sang bước 2', () => {
  const tr = new RouteTracker(journey());
  for (let i = 0; i < 28; i += 1) tr.onMoved(0.7, 0); // 19,6 m
  tr.onMoved(0.7, 90); // rẽ phải (Đông)
  const st = tr.state();
  assert.equal(st.stepIndex, 1);
  assert.equal(st.offRoute, false);
  assert.ok(st.position.x > 0.5);
});
test('đi sai hướng 6 m → lệch tuyến', () => {
  const tr = new RouteTracker(journey());
  for (let i = 0; i < 5; i += 1) tr.onMoved(0.7, 0);
  for (let i = 0; i < 10; i += 1) tr.onMoved(0.7, 270); // đi về hướng Tây
  assert.equal(tr.state().offRoute, true);
});
test('quay đầu đi lùi: chấm trượt lùi, không lệch tuyến', () => {
  const tr = new RouteTracker(journey());
  for (let i = 0; i < 10; i += 1) tr.onMoved(1, 0);
  for (let i = 0; i < 3; i += 1) tr.onMoved(1, 180);
  assert.ok(Math.abs(tr.s - 7) < 0.01);
  assert.equal(tr.state().offRoute, false);
});
test('dừng ở thang máy, xác nhận thì sang tầng 7 và tới nơi', () => {
  const tr = new RouteTracker(journey());
  for (let i = 0; i < 20; i += 1) tr.onMoved(1, 0);
  for (let i = 0; i < 20; i += 1) tr.onMoved(1, 90);
  let st = tr.state();
  assert.ok(st.waiting, 'đang chờ thang máy');
  assert.equal(st.step.kind, 'ELEVATOR');
  tr.confirmTransfer();
  st = tr.state();
  assert.equal(st.position.level, 'L07');
  for (let i = 0; i < 12; i += 1) tr.onMoved(1, 0);
  st = tr.state();
  assert.equal(st.arrived, true);
  assert.equal(st.step.kind, 'ARRIVE');
});
test('GPS: điểm gần tuyến được chiếu lên tuyến, điểm xa → lệch tuyến', () => {
  const tr = new RouteTracker(journey());
  tr.onFix(1.5, 9, 5);
  assert.ok(Math.abs(tr.s - 9) < 0.01);
  tr.onFix(-40, 9, 5);
  assert.equal(tr.state().offRoute, true);
});

console.log('Toạ độ');
test('WGS84 → cục bộ là nghịch đảo của indoor.to_wgs84', () => {
  const anchor = { lon: 106.7656, lat: 10.8935, rotationDeg: 12 };
  const r = (anchor.rotationDeg * Math.PI) / 180;
  const mx = 111320 * Math.cos((anchor.lat * Math.PI) / 180);
  const [x, y] = [37.5, 21.25];
  const lon = anchor.lon + (Math.cos(r) * x - Math.sin(r) * y) / mx;
  const lat = anchor.lat + (Math.sin(r) * x + Math.cos(r) * y) / 110574;
  const p = wgs84ToLocal(anchor, lon, lat);
  assert.ok(Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6);
});

console.log(`\n${passed} kiểm thử đạt`);
