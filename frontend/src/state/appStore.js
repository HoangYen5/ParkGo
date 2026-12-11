import { createStore } from '../core/store.js';
import { CONFIG } from '../config.js';
import { loadTicket } from '../services/deviceTicket.js';

/**
 * Trạng thái toàn cục của ứng dụng.
 * Dữ liệu tĩnh (mô hình không gian) nằm trong `model`;
 * dữ liệu động (trạng thái ô, phiên, KPI) được làm mới định kỳ bởi parkingService.
 */
export const appStore = createStore({
  /** @type {import('../domain/model/BuildingModel.js').BuildingModel|null} */
  model: null,
  dataMode: 'local',

  /** Đăng nhập bộ phận quản lý: { token, expiresAt, user: { username, full_name, role } } | null */
  auth: null,

  /** Map slotId → { status, sensor_status, (nhân viên:) plate, owner_kind, session_id } */
  slotStates: new Map(),
  slotVersion: 0,
  levelStats: [],
  kpi: null,

  /** Người gửi xe trên thiết bị này (không đăng nhập): { plate, ticket } */
  myTicket: loadTicket(),
  mySession: null,
  destination: CONFIG.defaultDestination,

  /** Bản đồ */
  activeLevel: 'B2',
  viewMode: '3D',          // '3D' | '2D'
  lodMode: 'AUTO',         // 'AUTO' | 0 (dấu chân) | 1 (khối) | 2 (có mái) | 3 (kiến trúc) | 4 (nội thất)
  selectedSlotId: null,

  emergency: false,
  simulation: false,
});

export const getModel = () => appStore.get().model;
