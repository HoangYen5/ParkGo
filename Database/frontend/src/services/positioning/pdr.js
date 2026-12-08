/**
 * PDR — Pedestrian Dead Reckoning (định vị trong nhà không cần GPS).
 * Chuyển thể từ thuật toán của internal-hospital-map (sensor/StepDetector.kt, HeadingFusion.kt):
 *
 *   - StepDetector : đếm bước từ gia tốc kế (đỉnh → đáy → về 0 = 1 bước),
 *                    chiều dài bước theo Weinberg: k · (đỉnh − đáy)^¼
 *   - HeadingFusion: hướng = góc quay con quay hồi chuyển + độ lệch;
 *                    la bàn (bị nhiễu bởi thép trong tòa nhà) chỉ "kéo nhẹ" độ lệch,
 *                    mẫu la bàn lệch quá ngưỡng bị loại; tuyến đường giúp hiệu chỉnh.
 *
 * Quy ước hướng trên mặt bằng: độ, theo chiều kim đồng hồ, 0 = Bắc (+Y của CSDL), 90 = Đông (+X).
 */

export const PDR_CONFIG = Object.freeze({
  step: { minGap: 0.25, maxGap: 1.6, minPeak: 0.55, minLen: 0.35, maxLen: 1.05, k: 0.47 },
  fusion: { warmup: 8, compassGain: 0.02, gateDeg: 35, relock: 14, routeGain: 0.06 },
  tracker: { axisSnapDeg: 14, minTurn: 30, turnTol: 50, snapM: 4, mergeM: 1.5, offRouteDeg: 60, offRouteM: 6, overshootM: 6, backDeg: 135 },
  driveSpeed: 2.2, // m/s — tốc độ quy định trong hầm (~8 km/h) khi ước lượng lúc lái xe
});

/** Góc có dấu trong (-180, 180] */
export function wrap(deg) {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** Góc trong [0, 360) */
export const norm = (deg) => ((deg % 360) + 360) % 360;

/** Hướng mặt bằng của vector (dx Đông, dy Bắc) */
export const planHeading = (dx, dy) => norm((Math.atan2(dx, dy) * 180) / Math.PI);

/* ---------------------------------------------------------------------------------- */
export class StepDetector {
  constructor(cfg = PDR_CONFIG.step) {
    this.cfg = cfg;
    this.k = cfg.k;
    this.lastT = 0;
    this.smooth = NaN;
    this.base = NaN;
    this.phase = 0; // 0 chờ đỉnh, 1 trong đỉnh, 2 trong đáy
    this.peak = 0;
    this.valley = 0;
    this.typicalPeak = 2;
    this.lastStepT = -1e9;
    this.held = null;
    this.walking = false;
    this.count = 0;
  }

  /** Một mẫu gia tốc (m/s², có trọng lực); t tính bằng giây. Trả về độ dài các bước vừa xác nhận. */
  onSample(t, ax, ay, az) {
    const mag = Math.hypot(ax, ay, az);
    if (Number.isNaN(this.smooth)) {
      this.smooth = mag;
      this.base = mag;
      this.lastT = t;
      return [];
    }
    const dt = Math.min(0.2, Math.max(0.001, t - this.lastT));
    this.lastT = t;
    this.smooth += (mag - this.smooth) * (dt / (0.016 + dt)); // lọc thông thấp ~10 Hz
    this.base += (mag - this.base) * (dt / (1.5 + dt)); // trọng lực + trôi chậm
    const s = this.smooth - this.base;
    const { maxGap, minPeak } = this.cfg;

    if (this.walking && t - this.lastStepT > maxGap) { this.walking = false; this.held = null; }
    if (!this.walking && t - this.lastStepT > 3 * maxGap) this.typicalPeak += (2 - this.typicalPeak) * dt;

    const thr = Math.min(2.5, Math.max(minPeak, this.typicalPeak * 0.4));
    if (this.phase === 0) {
      if (s > thr) { this.phase = 1; this.peak = s; this.valley = s; }
    } else if (this.phase === 1) {
      this.peak = Math.max(this.peak, s);
      if (s < -thr * 0.4) { this.phase = 2; this.valley = s; }
    } else {
      this.valley = Math.min(this.valley, s);
      if (s > 0) { this.phase = 0; return this.#accept(t, this.peak, this.peak - this.valley); }
    }
    return [];
  }

  #accept(t, peakHeight, amplitude) {
    const { minGap, maxGap, minLen, maxLen } = this.cfg;
    const gap = t - this.lastStepT;
    if (gap < minGap) return [];
    this.lastStepT = t;
    const len = Math.min(maxLen, Math.max(minLen, this.k * Math.max(0, amplitude) ** 0.25));
    this.typicalPeak += (peakHeight - this.typicalPeak) * 0.25;
    if (!this.walking) {
      // Một cú rung đơn lẻ không tính: bước đầu được giữ lại cho tới khi có bước thứ hai
      const first = this.held;
      if (first == null || gap > maxGap) { this.held = len; return []; }
      this.walking = true;
      this.held = null;
      this.count += 2;
      return [first, len];
    }
    this.count += 1;
    return [len];
  }
}

/* ---------------------------------------------------------------------------------- */
export class HeadingFusion {
  /** @param {number} planNorthDeg  số đọc la bàn khi quay mặt về hướng +Y của mặt bằng */
  constructor(planNorthDeg = 0, cfg = PDR_CONFIG.fusion) {
    this.planNorth = planNorthDeg;
    this.cfg = cfg;
    this.offset = null;
    this.n = 0;
    this.disagree = 0;
    this.dropped = 0;
  }

  /** compassDeg: tuyệt đối (null nếu không có), yawDeg: con quay (null nếu không có) */
  update(compassDeg, yawDeg) {
    if (yawDeg == null) return compassDeg == null ? null : norm(compassDeg - this.planNorth);
    if (compassDeg != null) {
      const target = wrap(compassDeg - this.planNorth - yawDeg);
      const o = this.offset;
      const err = o == null ? 0 : wrap(target - o);
      if (o == null || this.n < this.cfg.warmup) {
        this.n += 1;
        this.offset = (o ?? target) + err / this.n;
        this.disagree = 0;
      } else if (Math.abs(err) > this.cfg.gateDeg) {
        this.dropped += 1;
        this.disagree += 1;
        if (this.disagree >= this.cfg.relock) { this.n = 0; this.disagree = 0; }
      } else {
        this.offset = o + err * this.cfg.compassGain;
        this.disagree = 0;
      }
    }
    return this.offset == null ? null : norm(yawDeg + this.offset);
  }

  /** Người dùng đang đi thẳng theo một đoạn tuyến hướng lineDeg → kéo độ lệch về tuyến */
  alignTo(lineDeg, yawDeg) {
    if (yawDeg == null || this.offset == null) return;
    this.offset += wrap(lineDeg - yawDeg - this.offset) * this.cfg.routeGain;
  }
}
