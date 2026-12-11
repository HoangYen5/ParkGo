import { appStore } from '../state/appStore.js';

/**
 * Bộ mô phỏng luồng IoT thời gian thực (dùng cho demo & bảo vệ đề tài):
 *  - xe mới quẹt RFID ở cổng      → vehicle_entry  (FREE → RESERVED)
 *  - cảm biến phát hiện xe vào ô  → sensor_update(true)  (RESERVED → OCCUPIED)
 *  - xe rời bãi                   → vehicle_exit   (OCCUPIED → FREE)
 * Chỉ gọi qua parkingService nên chạy được cả ở chế độ local lẫn PostgREST.
 * Dùng các hàm thiết bị/cổng → cần đăng nhập quyền vận hành (chỉ có trên Dashboard).
 */
export function createSimulator(parking) {
  let timer = null;
  let counter = Math.floor(Math.random() * 9000) + 1000;
  const myPlate = () => appStore.get().myTicket?.plate;

  async function tick() {
    const roll = Math.random();
    try {
      if (roll < 0.4) {
        counter += 1;
        await parking.vehicleEntry({ rfidTag: `SIM-${counter}`, gate: Math.random() < 0.5 ? 'G1' : 'G2' });
      } else if (roll < 0.75) {
        const reserved = [...appStore.get().slotStates.values()].filter((s) => s.status === 'RESERVED');
        const pick = reserved[Math.floor(Math.random() * reserved.length)];
        if (pick) {
          const sensorId = appStore.get().model.slotById.get(pick.id)?.sensorId;
          if (sensorId) await parking.sensorUpdate(sensorId, true);
        }
      } else {
        const active = await parking.getSessions({ active: true, limit: 400 });
        const leaving = active.filter((s) => s.status === 'PARKED' && s.plate !== myPlate());
        const pick = leaving[Math.floor(Math.random() * leaving.length)];
        if (pick) await parking.vehicleExitByPlate({ plate: pick.plate, gate: Math.random() < 0.5 ? 'G1' : 'G2' });
      }
    } catch (e) {
      console.warn('[simulator]', e.message);
    }
  }

  return {
    get running() { return timer !== null; },
    start(intervalMs = 2500) {
      if (timer) return;
      timer = setInterval(tick, intervalMs);
      appStore.set({ simulation: true });
    },
    stop() {
      clearInterval(timer);
      timer = null;
      appStore.set({ simulation: false });
    },
    /** Nhiều xe vào gần như đồng thời — minh họa cơ chế RESERVED chống cấp trùng */
    async burst(count = 3, gate = 'G1') {
      const tasks = Array.from({ length: count }, () => {
        counter += 1;
        return parking.ds.vehicleEntry({ rfidTag: `SIM-${counter}`, gate });
      });
      const results = await Promise.allSettled(tasks);
      await parking.refreshStates();
      return results;
    },
  };
}
