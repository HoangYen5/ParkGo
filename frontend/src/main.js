import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { appStore } from './state/appStore.js';
import { createDataSource } from './services/dataSource.js';
import { createParkingService } from './services/parkingService.js';
import { createRoutingService } from './services/routingService.js';
import { createSimulator } from './services/simulator.js';
import { createAuthService } from './services/authService.js';
import { hasAccess, isStaff } from './domain/auth/roles.js';
import { BuildingModel } from './domain/model/BuildingModel.js';
import { initMapHost } from './gis/mapHost.js';
import { createRouter } from './core/router.js';
import { AppShell } from './app/AppShell.js';
import { ROUTES } from './app/routes.js';
import { services } from './app/services.js';
import { h } from './core/dom.js';

/**
 * Khởi động:
 *  1. chọn nguồn dữ liệu (backend REST / demo offline)
 *  2. nạp mô hình Indoor GIS tĩnh → BuildingModel
 *  3. khởi tạo bản đồ 3D dùng chung + dịch vụ
 *  4. khôi phục đăng nhập nhân viên (nếu có) — người dân không cần đăng nhập
 *  5. nạp trạng thái động, bật cập nhật định kỳ, khởi chạy router có kiểm tra quyền
 */
async function bootstrap() {
  const root = document.getElementById('app');
  try {
    const ds = await createDataSource();
    const model = new BuildingModel(await ds.loadModel());
    appStore.set({ model, dataMode: ds.kind });

    services.parking = createParkingService(ds);
    services.routing = createRoutingService(ds, () => appStore.get().model);
    services.simulator = createSimulator(services.parking);
    services.auth = createAuthService(ds);
    services.auth.restore();

    // Nhãn 3D vẽ bằng canvas cần font biểu tượng đã sẵn sàng
    await Promise.allSettled([
      document.fonts.load('48px "Material Symbols Rounded"', 'elevator'),
      document.fonts.load('600 44px "Be Vietnam Pro"'),
    ]);
    initMapHost(model);
    await services.parking.refreshStates();
    services.parking.startPolling();

    const shell = AppShell();
    root.replaceChildren(shell.el);
    const router = createRouter({
      routes: ROUTES,
      outlet: shell.outlet,
      onChange: (r) => shell.setActive(r.path),
      canAccess: (r) => hasAccess(appStore.get().auth, r.access),
      onDenied: (r, navigate) => navigate('/login', { next: r.path }),
    });
    services.navigate = router.navigate;

    // Đổi trạng thái đăng nhập → cập nhật menu, dữ liệu theo quyền, chặn trang không còn quyền
    appStore.subscribe((s) => s.auth, (auth) => {
      if (!isStaff(auth)) services.simulator.stop();
      shell.refreshNav();
      services.parking.refreshStates().catch(console.error);
      router.recheck();
    });
    await router.start();
  } catch (e) {
    console.error(e);
    root.replaceChildren(h('div.boot', h('div.boot__logo', '!'), h('p', 'Không khởi động được ứng dụng'), h('pre.mono', String(e.message ?? e))));
  }
}

bootstrap();
