import { StepDetector, HeadingFusion, PDR_CONFIG, norm } from './pdr.js';

/**
 * Nguồn vị trí cho chế độ dẫn đường. Mỗi nguồn phát sự kiện qua onEvent:
 *   { type: 'move', meters, heading|null }   đã di chuyển một đoạn
 *   { type: 'fix', x, y, accuracy }           vị trí tuyệt đối (GPS) trong hệ CSDL
 *   { type: 'heading', heading }              hướng thiết bị trên mặt bằng
 *   { type: 'status', text }                  trạng thái (hiển thị chẩn đoán)
 *
 *   SensorSource : cảm biến điện thoại (PDR) — đi bộ trong nhà, không cần sóng
 *   GpsSource    : Geolocation API — ngoài trời / sân / cổng (trong hầm thường mất sóng)
 *   SimSource    : mô phỏng đi theo tuyến — demo trên máy tính, không có cảm biến
 */

export const SOURCES = [
  { id: 'sensor', label: 'Cảm biến', icon: 'directions_walk', hint: 'Đếm bước + la bàn (trong nhà)' },
  { id: 'gps', label: 'GPS', icon: 'satellite_alt', hint: 'Vị trí vệ tinh (ngoài trời, cổng)' },
  { id: 'sim', label: 'Mô phỏng', icon: 'smart_display', hint: 'Tự chạy theo tuyến (demo)' },
];

export function sensorsSupported() {
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window && window.isSecureContext && matchMedia('(pointer: coarse)').matches;
}

export function defaultSource() {
  return sensorsSupported() ? 'sensor' : 'sim';
}

/** iOS 13+ bắt buộc xin quyền cảm biến trong thao tác chạm của người dùng */
export async function requestSensorPermission() {
  const ask = async (Ev) => (typeof Ev?.requestPermission === 'function' ? Ev.requestPermission() : 'granted');
  const [m, o] = await Promise.all([ask(window.DeviceMotionEvent), ask(window.DeviceOrientationEvent)]);
  return m === 'granted' && o === 'granted';
}

/* ------------------------------------------------------------------------- */
export class SensorSource {
  /**
   * @param {object} opts
   * @param {number} opts.planNorthDeg  số đọc la bàn khi hướng về +Y mặt bằng
   * @param {() => ('WALK'|'DRIVE')} opts.mode  chặng hiện tại
   * @param {() => (number|null)} opts.course   hướng tuyến hiện tại (để hiệu chỉnh)
   */
  constructor({ planNorthDeg = 0, mode, course }) {
    this.detector = new StepDetector();
    this.fusion = new HeadingFusion(planNorthDeg);
    this.mode = mode;
    this.course = course;
    this.heading = null;
    this.compass = null;
    this.yaw = null;
    this.motion = []; // độ lớn gia tốc tuyến tính gần đây (phát hiện xe đang chạy)
    this.listeners = [];
  }

  start(onEvent) {
    this.onEvent = onEvent;
    const on = (type, fn) => { window.addEventListener(type, fn); this.listeners.push([type, fn]); };
    on('devicemotion', (e) => this.#onMotion(e));
    // la bàn tuyệt đối: Android 'deviceorientationabsolute', iOS webkitCompassHeading
    on('deviceorientationabsolute', (e) => { if (e.alpha != null) this.compass = norm(360 - e.alpha + screenAngle()); });
    on('deviceorientation', (e) => {
      if (e.webkitCompassHeading != null) this.compass = norm(e.webkitCompassHeading + screenAngle());
      if (e.alpha != null && !e.absolute) this.yaw = norm(360 - e.alpha + screenAngle()); // con quay (tương đối)
      else if (e.alpha != null && this.compass == null) this.compass = norm(360 - e.alpha + screenAngle());
    });
    this.timer = setInterval(() => this.#fuse(), 250);
    this.lastDrive = performance.now();
    this.samples = 0;
    // Không có dữ liệu sau 3 giây (máy tính, trình duyệt chặn, trang không phải HTTPS) → báo cho người dùng
    this.watchdog = setTimeout(() => {
      if (!this.samples) onEvent({ type: 'status', text: 'Không nhận được dữ liệu cảm biến — hãy dùng GPS hoặc Mô phỏng' });
    }, 3000);
    onEvent({ type: 'status', text: 'Đang đọc cảm biến…' });
  }

  stop() {
    this.listeners.forEach(([t, fn]) => window.removeEventListener(t, fn));
    this.listeners = [];
    clearInterval(this.timer);
    clearTimeout(this.watchdog);
  }

  #fuse() {
    this.heading = this.fusion.update(this.compass, this.yaw);
    if (this.heading != null) this.onEvent({ type: 'heading', heading: this.heading });
    // Lái xe: không đếm được bước → ước lượng quãng đường khi máy đang rung theo xe chạy
    const now = performance.now();
    if (this.mode() === 'DRIVE') {
      const dt = (now - this.lastDrive) / 1000;
      if (this.#moving()) this.onEvent({ type: 'move', meters: PDR_CONFIG.driveSpeed * dt, heading: null });
    }
    this.lastDrive = now;
  }

  #moving() {
    if (this.motion.length < 10) return false;
    const mean = this.motion.reduce((a, b) => a + b, 0) / this.motion.length;
    const sd = Math.sqrt(this.motion.reduce((a, b) => a + (b - mean) ** 2, 0) / this.motion.length);
    return sd > 0.12;
  }

  #onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (g?.x != null) this.samples += 1;
    const t = (e.timeStamp || performance.now()) / 1000;
    if (e.acceleration?.x != null) {
      const a = e.acceleration;
      this.motion.push(Math.hypot(a.x, a.y, a.z));
      if (this.motion.length > 60) this.motion.shift();
    }
    if (!g || g.x == null || this.mode() === 'DRIVE') return;
    const steps = this.detector.onSample(t, g.x, g.y, g.z);
    for (const len of steps) {
      const course = this.course();
      // Đi thẳng theo tuyến → dùng tuyến hiệu chỉnh hướng (la bàn trong nhà sai 15–30°)
      if (course != null && this.heading != null && Math.abs(((this.heading - course + 540) % 360) - 180) < 20) this.fusion.alignTo(course, this.yaw);
      this.onEvent({ type: 'move', meters: len, heading: this.heading });
    }
    if (steps.length) this.onEvent({ type: 'status', text: `${this.detector.count} bước` });
  }
}

function screenAngle() {
  return (screen.orientation?.angle ?? window.orientation ?? 0) || 0;
}

/* ------------------------------------------------------------------------- */
export class GpsSource {
  /** @param {{toLocal:(lon:number, lat:number)=>{x:number,y:number}}} opts */
  constructor({ toLocal }) {
    this.toLocal = toLocal;
  }

  start(onEvent) {
    if (!('geolocation' in navigator)) {
      onEvent({ type: 'status', text: 'Thiết bị không hỗ trợ GPS' });
      return;
    }
    this.watch = navigator.geolocation.watchPosition(
      (pos) => {
        const { longitude, latitude, accuracy, heading } = pos.coords;
        const p = this.toLocal(longitude, latitude);
        onEvent({ type: 'fix', x: p.x, y: p.y, accuracy });
        if (heading != null && !Number.isNaN(heading)) onEvent({ type: 'heading', heading });
        onEvent({ type: 'status', text: `GPS ±${Math.round(accuracy)} m${accuracy > 25 ? ' (yếu — trong nhà?)' : ''}` });
      },
      (err) => onEvent({ type: 'status', text: `GPS lỗi: ${err.message}` }),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    );
  }

  stop() {
    if (this.watch != null) navigator.geolocation.clearWatch(this.watch);
  }
}

/* ------------------------------------------------------------------------- */
export class SimSource {
  /** @param {{speed:(mode:string)=>number, mode:()=>string, course:()=>(number|null)}} opts */
  constructor({ mode, course }) {
    this.mode = mode;
    this.course = course;
    this.rate = 1;
    this.paused = false;
  }

  start(onEvent) {
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      const dt = ((now - last) / 1000) * this.rate;
      last = now;
      if (this.paused) return;
      const v = this.mode() === 'DRIVE' ? 3.2 : 1.35; // m/s
      const h = this.course();
      if (h != null) onEvent({ type: 'heading', heading: h });
      onEvent({ type: 'move', meters: v * dt, heading: null }); // mô phỏng = đi đúng tuyến (qua góc rẽ không chờ)
    }, 100);
    onEvent({ type: 'status', text: 'tự chạy theo tuyến' });
  }

  stop() { clearInterval(this.timer); }
}
