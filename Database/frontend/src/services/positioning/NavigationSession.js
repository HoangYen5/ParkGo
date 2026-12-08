import { RouteTracker } from './routeTracker.js';
import { SensorSource, GpsSource, SimSource } from './sources.js';
import { VoiceGuide } from './voice.js';

/**
 * NavigationSession — phiên dẫn đường thời gian thực ("kiểu GPS"):
 * nguồn vị trí (cảm biến / GPS / mô phỏng) → RouteTracker → trạng thái cho giao diện + giọng nói.
 *
 *   const nav = new NavigationSession({ journey, model, source: 'sensor' });
 *   nav.on('update', (state) => …);  nav.start();  …  nav.stop();
 */
export class NavigationSession {
  constructor({ journey, model, source = 'sim', voice = true }) {
    this.model = model;
    this.sourceId = source;
    this.listeners = new Map();
    this.voice = new VoiceGuide(voice);
    this.heading = null;
    this.status = '';
    this.#setJourney(journey);
  }

  #setJourney(journey) {
    this.journey = journey;
    this.tracker = new RouteTracker(journey);
    this.lastStep = -1;
    this.spokenNear = new Set();
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit(event, payload) { this.listeners.get(event)?.forEach((fn) => fn(payload)); }

  start() {
    const mode = () => (this.tracker.leg.mode === 'DRIVING' ? 'DRIVE' : 'WALK');
    const course = () => this.tracker.courseHeading();
    const anchor = this.model.building.anchor ?? { lon: 0, lat: 0, rotationDeg: 0 };
    if (this.sourceId === 'sensor') this.source = new SensorSource({ planNorthDeg: -(anchor.rotationDeg ?? 0), mode, course });
    else if (this.sourceId === 'gps') this.source = new GpsSource({ toLocal: (lon, lat) => wgs84ToLocal(anchor, lon, lat) });
    else this.source = new SimSource({ mode, course });
    this.source.start((e) => this.#onEvent(e));
    this.#publish();
  }

  stop() {
    this.source?.stop();
    this.voice.cancel();
  }

  /** Đổi nguồn vị trí giữa chừng (giữ nguyên tiến độ) */
  switchSource(id) {
    this.source?.stop();
    this.sourceId = id;
    this.start();
  }

  setVoice(on) { this.voice.enabled = on; if (!on) this.voice.cancel(); }

  setSimRate(rate) { if (this.source instanceof SimSource) this.source.rate = rate; }

  setPaused(p) { if (this.source instanceof SimSource) this.source.paused = p; }

  /** Đã tới tầng đích (thang máy / thang bộ) */
  confirmTransfer() {
    this.tracker.confirmTransfer();
    this.#publish();
  }

  /** Sang chặng kế (VD: đã đỗ xe → đi bộ tới căn hộ) */
  nextLeg() {
    this.tracker.nextLeg();
    this.#publish();
  }

  jumpToStep(i) {
    this.tracker.jumpToStep(i);
    this.#publish();
  }

  /** Thay lộ trình (tìm lại đường) nhưng giữ nguồn vị trí */
  replaceJourney(journey) {
    this.#setJourney(journey);
    this.#publish();
  }

  #onEvent(e) {
    if (e.type === 'move') this.tracker.onMoved(e.meters, e.heading);
    else if (e.type === 'fix') this.tracker.onFix(e.x, e.y, e.accuracy);
    else if (e.type === 'heading') this.heading = e.heading;
    else if (e.type === 'status') this.status = e.text;
    this.#publish();
  }

  #publish() {
    const st = this.tracker.state();
    st.heading = this.heading ?? st.course;
    st.source = this.sourceId;
    st.status = this.status;
    this.#announce(st);
    this.state = st;
    this.emit('update', st);
  }

  /** Giọng nói: đọc bước mới, nhắc trước khi rẽ, báo lệch tuyến / tới nơi */
  #announce(st) {
    if (st.arrived && this.lastStep !== 'arrived') {
      this.lastStep = 'arrived';
      this.voice.say(`${st.step?.title ?? 'Đã tới nơi'}. Bạn đã tới nơi.`);
      return;
    }
    if (st.offRoute && !this.offSpoken) { this.offSpoken = true; this.voice.say('Bạn đang đi lệch tuyến.'); }
    if (!st.offRoute) this.offSpoken = false;
    if (st.stepIndex !== this.lastStep) {
      this.lastStep = st.stepIndex;
      if (st.step) this.voice.say(liveTitle(st.step, st.toStepEnd));
      return;
    }
    const turn = st.step?.kind === 'MOVE' && /turn|u_turn/.test(st.step.icon);
    if (turn && st.toStepEnd <= 10 && st.toStepEnd > 2 && !this.spokenNear.has(st.stepIndex)) {
      this.spokenNear.add(st.stepIndex);
      this.voice.say(`Còn ${Math.round(st.toStepEnd)} mét, ${TURN_VERB[st.step.icon] ?? 'rẽ'}`);
    }
  }
}

const TURN_VERB = { turn_left: 'rẽ trái', turn_right: 'rẽ phải', u_turn_left: 'quay đầu' };

/** Tiêu đề bước với quãng đường còn lại cập nhật theo vị trí ("Đi thẳng 8 m rồi rẽ trái") */
export function liveTitle(step, toEnd) {
  if (!step) return '';
  if (step.kind !== 'MOVE') return step.title;
  return step.title.replace(/\d+ m/, `${Math.max(1, Math.round(toEnd))} m`);
}

/** WGS84 → hệ cục bộ CSDL (nghịch đảo indoor.to_wgs84 trong db/sql/07_reporting.sql) */
export function wgs84ToLocal(anchor, lon, lat) {
  const r = ((anchor.rotationDeg ?? 0) * Math.PI) / 180;
  const mx = 111320 * Math.cos((anchor.lat * Math.PI) / 180);
  const my = 110574;
  const dx = (lon - anchor.lon) * mx;
  const dy = (lat - anchor.lat) * my;
  return { x: Math.cos(r) * dx + Math.sin(r) * dy, y: -Math.sin(r) * dx + Math.cos(r) * dy };
}
