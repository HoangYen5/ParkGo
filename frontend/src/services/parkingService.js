import { appStore } from '../state/appStore.js';
import { CONFIG } from '../config.js';
import { isStaff } from '../domain/auth/roles.js';
import { saveTicket } from './deviceTicket.js';

/**
 * Dịch vụ nghiệp vụ bãi xe: bọc adapter dữ liệu + đồng bộ vào appStore.
 * Các trang (pages) chỉ gọi service, không gọi adapter trực tiếp.
 *
 *  - Người dân: gửi xe bằng biển số → nhận mã vé lưu trên thiết bị (myTicket)
 *  - Nhân viên: thấy thêm biển số trên từng ô, KPI, nhật ký (theo quyền CSDL)
 */
export function createParkingService(ds) {
  let timer = null;

  async function refreshStates() {
    const staff = isStaff(appStore.get().auth);
    const [states, levelStats, kpi] = await Promise.all([
      staff ? ds.getSlotOccupancy() : ds.getSlotStates(),
      ds.getLevelStats(),
      staff ? ds.getKpi() : Promise.resolve(null),
    ]);
    const map = new Map(states.map((s) => [s.id, s]));
    appStore.set((st) => ({ slotStates: map, slotVersion: st.slotVersion + 1, levelStats, kpi }));
    await refreshMySession();
  }

  /** Phiên gửi xe của thiết bị này (biển số + mã vé) */
  async function refreshMySession() {
    const { myTicket, mySession: prev } = appStore.get();
    let session = null;
    if (myTicket) {
      try {
        session = await ds.mySession(myTicket);
      } catch {
        // Phiên đã kết thúc (lấy xe / hết hạn giữ chỗ / nhân viên cho ra) → quên vé
        setTicket(null);
      }
    }
    if (JSON.stringify(prev) !== JSON.stringify(session)) appStore.set({ mySession: session });
  }

  function setTicket(ticket) {
    saveTicket(ticket);
    appStore.set({ myTicket: ticket, ...(ticket ? {} : { mySession: null }) });
  }

  /** Sau mỗi thao tác ghi: làm mới để mọi màn hình nhìn thấy trạng thái mới */
  const mutate = (fn) => async (...args) => {
    const result = await fn(...args);
    await refreshStates();
    return result;
  };
  const myTicket = () => {
    const t = appStore.get().myTicket;
    if (!t) throw new Error('Thiết bị này chưa có vé gửi xe');
    return t;
  };

  return {
    ds,
    refreshStates,
    refreshMySession,

    startPolling() {
      this.stopPolling();
      timer = setInterval(() => refreshStates().catch(console.error), CONFIG.pollMs);
    },
    stopPolling() { clearInterval(timer); timer = null; },

    /* ---------------- người dân (không đăng nhập) ---------------- */
    rankSlots: (args) => ds.rankSlots(args),
    findCar: (plate) => ds.findCar(plate),

    /** Gửi xe: vãng lai chỉ biển số; cư dân kèm ownerName, ownerPhone, apartment */
    checkIn: mutate(async (args) => {
      const s = await ds.checkIn({ holdMinutes: CONFIG.holdMinutes, ...args });
      setTicket({ plate: s.plate, ticket: s.ticket_code });
      return s;
    }),
    /** Mở lại vé trên thiết bị khác: kiểm tra biển số + mã vé rồi lưu */
    openTicket: async (plate, ticket) => {
      const s = await ds.mySession({ plate, ticket });
      setTicket({ plate: s.plate, ticket: s.ticket_code });
      appStore.set({ mySession: s });
      return s;
    },
    forgetTicket: () => setTicket(null),
    cancelMyReservation: mutate(() => ds.cancelMyReservation(myTicket())),
    confirmMyParking: mutate(() => ds.confirmMyParking(myTicket())),
    checkOut: mutate(async (gate) => {
      const s = await ds.checkOut({ ...myTicket(), gate });
      setTicket(null);
      return s;
    }),

    /* ---------------- bộ phận quản lý (đăng nhập) ---------------- */
    getSessions: (args) => ds.getSessions(args),
    getVehicles: () => ds.getVehicles(),
    getOccupancyHourly: () => ds.getOccupancyHourly(),
    getZoneLocks: () => ds.getZoneLocks(),
    topologyReport: () => ds.topologyReport(),
    vehicleEntry: mutate((args) => ds.vehicleEntry(args)),
    vehicleExitByPlate: mutate((args) => ds.vehicleExitByPlate(args)),
    cancelReservation: mutate((id) => ds.cancelReservation(id)),
    confirmParked: mutate((slotId) => ds.confirmParked(slotId)),
    sensorUpdate: mutate((deviceId, occupied) => ds.sensorUpdate(deviceId, occupied)),
    setSlotStatus: mutate((slotId, status) => ds.setSlotStatus(slotId, status)),
    lockZone: mutate((args) => ds.lockZone(args)),
    releaseZone: mutate((id) => ds.releaseZone(id)),

    /* ---------------- quản trị tài khoản ---------------- */
    staffUsers: () => ds.staffUsers(),
    createStaff: (args) => ds.createStaff(args),
    updateStaff: (args) => ds.updateStaff(args),
    resetStaffPassword: (args) => ds.resetStaffPassword(args),
    saveSpaceEdits: (args) => ds.saveSpaceEdits(args), // chỉ có ở chế độ API
  };
}
