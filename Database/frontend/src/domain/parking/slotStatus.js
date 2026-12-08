/** Trạng thái & loại ô đỗ — hằng số hiển thị dùng chung toàn app */

export const SLOT_STATUS = Object.freeze({
  FREE: 'FREE',
  RESERVED: 'RESERVED',
  OCCUPIED: 'OCCUPIED',
  BLOCKED: 'BLOCKED',
});

export const STATUS_META = Object.freeze({
  FREE: { label: 'Trống', color: '#2E7D32', css: 'free' },
  RESERVED: { label: 'Đã giữ chỗ', color: '#F9A825', css: 'reserved' },
  OCCUPIED: { label: 'Có xe', color: '#D32F2F', css: 'occupied' },
  BLOCKED: { label: 'Đang khóa', color: '#8D877C', css: 'blocked' },
});

export const SLOT_TYPE_META = Object.freeze({
  STANDARD: { label: 'Tiêu chuẩn', icon: 'directions_car' },
  EV: { label: 'Sạc EV', icon: 'ev_station' },
  ACCESSIBLE: { label: 'Ưu tiên', icon: 'accessible' },
  WIDE: { label: 'Khoang rộng (SUV)', icon: 'airport_shuttle' },
});

export const VEHICLE_TYPES = Object.freeze([
  { id: 'CAR', label: 'Ô tô', icon: 'directions_car' },
  { id: 'EV', label: 'Xe điện', icon: 'electric_car' },
  { id: 'ACCESSIBLE', label: 'Ưu tiên', icon: 'accessible' },
  { id: 'SUV', label: 'SUV', icon: 'airport_shuttle' },
]);

/** Thứ tự ưu tiên loại ô theo loại xe — khớp ops.compatible_slot_types */
export function compatibleSlotTypes(vehicleType) {
  switch (vehicleType) {
    case 'EV': return ['EV', 'STANDARD', 'WIDE'];
    case 'ACCESSIBLE': return ['ACCESSIBLE', 'STANDARD'];
    case 'SUV': return ['WIDE', 'STANDARD'];
    default: return ['STANDARD', 'WIDE'];
  }
}
