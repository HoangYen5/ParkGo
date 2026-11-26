/** Định dạng hiển thị (tiếng Việt) */

const vnd = new Intl.NumberFormat('vi-VN');

export const formatVnd = (v) => `${vnd.format(Math.round(v ?? 0))} đ`;
export const formatNumber = (v) => vnd.format(v ?? 0);
export const formatPct = (v, digits = 1) => `${Number(v ?? 0).toFixed(digits).replace('.', ',')}%`;

export function formatDistance(m) {
  if (m == null) return '–';
  return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`;
}

/** giây → "1 phút", "2 phút 30 giây" */
export function formatDuration(s) {
  if (s == null) return '–';
  const sec = Math.max(0, Math.round(s));
  if (sec < 60) return `${sec} giây`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} phút`;
  return `${Math.floor(min / 60)}g ${min % 60}ph`;
}

/** Khoảng thời gian từ mốc tới hiện tại: "2g 15ph" */
export function formatElapsed(fromIso, to = Date.now()) {
  if (!fromIso) return '–';
  const mins = Math.max(0, Math.floor((to - new Date(fromIso).getTime()) / 60000));
  return mins < 60 ? `${mins}ph` : `${Math.floor(mins / 60)}g ${String(mins % 60).padStart(2, '0')}ph`;
}

export function formatTime(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function formatClock(iso) {
  if (!iso) return '–';
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
