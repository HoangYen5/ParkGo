/** Bảng giá — khớp ops.tariff / ops.calc_fee */
export const TARIFF = Object.freeze({
  CAR: { block: 60, first: 15000, next: 10000, free: 10 },
  EV: { block: 60, first: 15000, next: 10000, free: 10 },
  ACCESSIBLE: { block: 60, first: 0, next: 0, free: 10 },
  SUV: { block: 60, first: 20000, next: 12000, free: 10 },
});

export function calcFee(vehicleType, fromIso, to = new Date()) {
  const t = TARIFF[vehicleType] ?? TARIFF.CAR;
  const mins = Math.ceil((new Date(to) - new Date(fromIso)) / 60000);
  if (mins <= t.free) return 0;
  return t.first + (Math.ceil(mins / t.block) - 1) * t.next;
}
