import { PDR_CONFIG, planHeading, wrap, norm } from './pdr.js';

/**
 * RouteTracker — bám người dùng dọc theo lộ trình (port rút gọn của IndoorPdrTracker):
 *   - chấm vị trí trượt dọc tuyến theo từng bước chân / quãng đường ước lượng;
 *   - tới góc rẽ thì CHỜ cho tới khi người dùng thật sự rẽ (hướng khớp góc rẽ);
 *   - quay ngược lại thì trượt lùi (không lùi quá góc rẽ vừa qua);
 *   - đi sai hướng đủ xa → rời tuyến (offRoute), chấm đi tự do theo hướng thật;
 *   - tới điểm chuyển tầng (thang máy / thang bộ) thì dừng, chờ xác nhận đã tới tầng.
 *
 * Toạ độ là mét (hệ cục bộ CSDL), quãng đường dọc tuyến tính theo độ dài 3D của cạnh.
 */
const TRANSFER = new Set(['ELEVATOR', 'STAIR']);

export class RouteTracker {
  constructor(journey, cfg = PDR_CONFIG.tracker) {
    this.cfg = cfg;
    this.journey = journey;
    this.legs = journey.legs.map((leg, li) => buildLeg(leg, li, journey.steps, cfg));
    this.legIndex = 0;
    this.s = 0;
    this.free = null; // { x, y } khi rời tuyến
    this.offMeters = 0;
    this.overshoot = 0;
    this.waiting = null; // bước chuyển tầng đang chờ xác nhận
    this.legDone = false;
    this.arrived = false;
    this.cornerS = 0;
    this.nextCorner = 0; // chỉ số góc rẽ kế tiếp chưa đi qua
  }

  get leg() { return this.legs[this.legIndex]; }

  /** Hướng của đoạn tuyến tại vị trí hiện tại (để xoay camera theo tuyến) */
  courseHeading() {
    if (this.free) return null;
    return headingAt(this.leg, Math.max(0, this.s - 1e-3));
  }

  /**
   * Một bước đi / quãng đường di chuyển.
   * @param {number} meters
   * @param {number|null} heading  hướng thật trên mặt bằng (null = không rõ → đi theo tuyến)
   */
  onMoved(meters, heading = null) {
    if (meters <= 0 || this.arrived || this.waiting || this.legDone) return;
    const leg = this.leg;
    const cfg = this.cfg;

    if (this.free) {
      const h = heading ?? 0;
      this.free = { x: this.free.x + meters * Math.sin(rad(snapToAxis(h, cfg))), y: this.free.y + meters * Math.cos(rad(snapToAxis(h, cfg))) };
      return;
    }

    const course = headingAt(leg, this.s);
    const c = leg.corners[this.nextCorner];
    let target = this.s + meters;

    if (heading != null && course != null) {
      const turned = wrap(heading - course);
      const turningAtCorner = c && Math.abs(wrap(turned - c.turn)) <= cfg.turnTol && c.s - this.s <= cfg.snapM;
      if (turningAtCorner) {
        // Đã rẽ ở góc: nhảy tới góc rồi đi tiếp theo hướng mới
        target = c.s + meters;
        this.cornerS = c.s;
        this.nextCorner += 1;
        this.offMeters = 0;
        this.overshoot = 0;
      } else if (Math.abs(turned) >= cfg.backDeg) {
        // Quay ngược: trượt lùi nhưng không qua góc vừa rẽ
        const back = this.s - meters;
        if (back >= this.cornerS) { this.s = back; return; }
        this.offMeters += this.cornerS - back;
        this.s = this.cornerS;
        if (this.offMeters >= cfg.offRouteM) this.#leave(heading);
        return;
      } else {
        this.offMeters = Math.abs(turned) > cfg.offRouteDeg ? this.offMeters + meters : 0;
        if (c && target > c.s) { this.overshoot += target - c.s; target = c.s; } // chưa rẽ: chờ ở góc
        if (this.offMeters >= cfg.offRouteM || this.overshoot >= cfg.overshootM) {
          this.s = target;
          this.#leave(heading);
          return;
        }
      }
    } else {
      // Không có hướng: đi thẳng theo tuyến, góc vừa vượt qua coi như đã rẽ
      while (leg.corners[this.nextCorner] && leg.corners[this.nextCorner].s <= target) {
        this.cornerS = leg.corners[this.nextCorner].s;
        this.nextCorner += 1;
      }
    }

    // Dừng ở điểm chuyển tầng
    const tr = leg.transfers.find((t) => t.s0 >= this.s - 1e-3 && t.s0 <= target);
    if (tr) {
      this.s = tr.s0;
      this.waiting = tr;
      return;
    }
    this.s = Math.min(target, leg.length);
    if (this.s >= leg.length - 0.3) {
      if (this.legIndex === this.legs.length - 1) this.arrived = true;
      else this.legDone = true;
    }
  }

  /** Vị trí đo được (GPS) → chiếu lên tuyến; xa tuyến thì coi như rời tuyến */
  onFix(x, y, accuracy = 10) {
    if (this.arrived || this.waiting || this.legDone) return;
    const proj = project(this.leg, x, y, this.s - 15);
    if (!proj || proj.dist > Math.max(12, accuracy * 1.2)) {
      this.free = { x, y };
      return;
    }
    this.free = null;
    this.offMeters = 0;
    const tr = this.leg.transfers.find((t) => t.s0 >= this.s - 1e-3 && t.s0 <= proj.s);
    if (tr) { this.s = tr.s0; this.waiting = tr; return; }
    this.s = Math.max(this.s - 3, proj.s); // GPS dao động: không lùi quá 3 m
    this.#syncCorner();
    if (this.s >= this.leg.length - 1.5) {
      if (this.legIndex === this.legs.length - 1) this.arrived = true;
      else this.legDone = true;
    }
  }

  /** Người dùng xác nhận đã tới tầng đích của bước chuyển tầng */
  confirmTransfer() {
    if (!this.waiting) return;
    this.s = this.waiting.s1;
    this.cornerS = this.s;
    this.waiting = null;
    this.#syncCorner();
  }

  /** Sang chặng kế tiếp (VD: đã đỗ xe → bắt đầu đi bộ) */
  nextLeg() {
    if (this.legIndex >= this.legs.length - 1) return;
    this.legIndex += 1;
    Object.assign(this, { s: 0, cornerS: 0, nextCorner: 0, offMeters: 0, overshoot: 0, free: null, waiting: null, legDone: false });
  }

  /** Nhảy tới một bước (người dùng bấm vào danh sách bước) */
  jumpToStep(globalIndex) {
    const step = this.journey.steps[globalIndex];
    if (!step) return;
    this.legIndex = step.leg;
    const leg = this.leg;
    Object.assign(this, { s: leg.cum[Math.min(step.from, leg.cum.length - 1)], cornerS: 0, offMeters: 0, overshoot: 0, free: null, waiting: null, legDone: false, arrived: false });
    this.cornerS = this.s;
    this.#syncCorner();
    const tr = leg.transfers.find((t) => Math.abs(t.s0 - this.s) < 1e-3);
    if (tr) this.waiting = tr;
  }

  #syncCorner() {
    const i = this.leg.corners.findIndex((k) => k.s > this.s + 1e-3);
    this.nextCorner = i < 0 ? this.leg.corners.length : i;
  }

  #leave(heading) {
    const p = pointAt(this.leg, this.s);
    this.free = { x: p.x, y: p.y };
    this.offMeters = 0;
    this.overshoot = 0;
    this.onMoved(0.01, heading);
  }

  /** Trạng thái hiện tại cho giao diện */
  state() {
    const leg = this.leg;
    const p = this.free ? { ...pointAt(leg, this.s), ...this.free } : pointAt(leg, this.s);
    const stepIndex = this.#stepIndex();
    const step = this.journey.steps[stepIndex];
    const stepEnd = leg.stepRanges.get(stepIndex)?.[1] ?? leg.length;
    const remainingLeg = leg.length - this.s;
    const remaining = remainingLeg + this.legs.slice(this.legIndex + 1).reduce((a, l) => a + l.length, 0);
    const restDuration = this.journey.steps.slice(stepIndex + 1).reduce((a, s) => a + (s.duration ?? 0), 0)
      + (step?.duration ?? 0) * Math.max(0, Math.min(1, (stepEnd - this.s) / Math.max(1, step?.distance ?? 1)));
    return {
      legIndex: this.legIndex,
      mode: leg.mode,
      s: this.s,
      position: p,
      course: this.courseHeading(),
      stepIndex,
      step,
      toStepEnd: Math.max(0, stepEnd - this.s),
      remaining,
      remainingDuration: restDuration,
      progress: 1 - remaining / Math.max(1, this.legs.reduce((a, l) => a + l.length, 0)),
      offRoute: Boolean(this.free),
      waiting: this.waiting,
      legDone: this.legDone,
      arrived: this.arrived,
    };
  }

  /** Bước đang thực hiện: bước chuyển tầng đang chờ, hoặc bước có [đầu, cuối) chứa vị trí hiện tại */
  #stepIndex() {
    if (this.waiting) return this.waiting.step;
    const ranges = [...this.leg.stepRanges];
    if (!(this.legDone || this.arrived)) {
      for (const [idx, [a, b]] of ranges) if (this.s >= a - 1e-3 && this.s < b - 1e-3) return idx;
    }
    return ranges.at(-1)[0]; // cuối chặng: bước "tới nơi"
  }
}

/* ------------------------------------------------------------------ hình học */
const rad = (d) => (d * Math.PI) / 180;

function snapToAxis(h, cfg) {
  const a = Math.round(h / 90) * 90;
  return Math.abs(wrap(h - a)) <= cfg.axisSnapDeg ? norm(a) : h;
}

function buildLeg(leg, li, steps, cfg) {
  const pts = leg.plan.points;
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0)));
  }
  const length = cum.at(-1) ?? 0;
  const stepRanges = new Map();
  const transfers = [];
  steps.forEach((st, idx) => {
    if (st.leg !== li) return;
    const s0 = cum[Math.min(st.from, cum.length - 1)];
    const s1 = cum[Math.min(st.to, cum.length - 1)];
    stepRanges.set(idx, [s0, s1]);
    if (TRANSFER.has(st.kind)) transfers.push({ s0, s1, kind: st.kind, step: idx, level: st.level, title: st.title });
  });
  // Góc rẽ trên các đoạn ngang (bỏ phần thẳng đứng của thang)
  const corners = [];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    if (l1 < 0.3 || l2 < 0.3) continue;
    const turn = wrap(planHeading(c.x - b.x, c.y - b.y) - planHeading(b.x - a.x, b.y - a.y));
    const prev = corners.at(-1);
    if (prev && cum[i] - prev.s < cfg.mergeM) prev.turn = wrap(prev.turn + turn);
    else corners.push({ s: cum[i], turn });
  }
  return {
    mode: leg.mode, pts, cum, length, stepRanges, transfers,
    corners: corners.filter((k) => Math.abs(k.turn) >= cfg.minTurn),
  };
}

function segmentAt(leg, s) {
  const { cum } = leg;
  for (let i = 1; i < cum.length; i += 1) if (s <= cum[i] + 1e-6) return i - 1;
  return cum.length - 2;
}

export function pointAt(leg, s) {
  const { pts, cum } = leg;
  if (pts.length === 1) return { ...pts[0] };
  const i = Math.max(0, segmentAt(leg, s));
  const a = pts[i];
  const b = pts[i + 1];
  const t = cum[i + 1] - cum[i] < 1e-6 ? 1 : (s - cum[i]) / (cum[i + 1] - cum[i]);
  const k = Math.max(0, Math.min(1, t));
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    z: a.z + (b.z - a.z) * k,
    level: k >= 0.999 ? b.level : a.level,
  };
}

function headingAt(leg, s) {
  const { pts } = leg;
  let i = Math.max(0, segmentAt(leg, s));
  // bỏ qua đoạn thẳng đứng / quá ngắn
  for (let j = i; j < pts.length - 1; j += 1) {
    const dx = pts[j + 1].x - pts[j].x;
    const dy = pts[j + 1].y - pts[j].y;
    if (Math.hypot(dx, dy) > 0.3) return planHeading(dx, dy);
  }
  for (i -= 1; i >= 0; i -= 1) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    if (Math.hypot(dx, dy) > 0.3) return planHeading(dx, dy);
  }
  return null;
}

/** Chiếu điểm lên tuyến (chỉ các đoạn ngang, từ quãng sMin trở đi) */
function project(leg, x, y, sMin = 0) {
  const { pts, cum } = leg;
  let best = null;
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (cum[i + 1] < sMin) continue;
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const dist = Math.hypot(x - px, y - py);
    if (!best || dist < best.dist) best = { dist, s: cum[i] + (cum[i + 1] - cum[i]) * t };
  }
  return best;
}
