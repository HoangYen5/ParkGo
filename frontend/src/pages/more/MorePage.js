import './more.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { selectField } from '../../ui/components/controls.js';
import { ROLE_META, ACCESS, hasAccess } from '../../domain/auth/roles.js';
import { CONFIG } from '../../config.js';

/**
 * Màn hình "Tiện ích".
 *  - Người dân: KHÔNG có tài khoản — chỉ có vé gửi xe trên thiết bị (biển số + mã vé).
 *  - Bộ phận quản lý: lối vào đăng nhập / thông tin phiên đăng nhập + chức năng theo quyền.
 */
export default function MorePage() {
  const body = h('div.account');
  const el = h('div.page.page--account', body);

  function draw() {
    const { model, destination, dataMode, myTicket, mySession, auth } = appStore.get();

    render(body,
      h('header.profile',
        h('div.profile__avatar', icon(auth ? ROLE_META[auth.user.role].icon : 'directions_car', 'fill')),
        h('div',
          h('h1', auth ? auth.user.full_name : 'Xin chào!'),
          h('p.muted', auth ? `${ROLE_META[auth.user.role].label} · @${auth.user.username}` : 'Gửi xe, xem đường, tìm xe — không cần đăng nhập'))),

      h('section.card.account-card',
        h('h2', icon('confirmation_number'), 'Vé gửi xe trên thiết bị này'),
        myTicket
          ? h('a.account-link', { href: '#/my-car' }, h('span.icon-tile.icon-tile--primary', icon('directions_car')),
            h('div', h('b', `${myTicket.plate} · mã vé ${myTicket.ticket}`), h('small.muted', mySession ? `Ô ${mySession.slot_id} · ${mySession.status === 'PARKED' ? 'đang đỗ' : 'đang giữ chỗ'}` : 'Đang kiểm tra…')), icon('chevron_right'))
          : h('a.account-link', { href: '#/find' }, h('span.icon-tile', icon('local_parking')),
            h('div', h('b', 'Chưa có vé'), h('small.muted', 'Khách vãng lai: chỉ cần biển số · Cư dân: thêm họ tên, SĐT, căn hộ')), icon('chevron_right')),
        selectField('Điểm đến mặc định khi tìm chỗ', model.destinations().map((s) => ({ value: s.id, label: s.name, group: model.levelName(s.level) })), destination, (v) => appStore.set({ destination: v }))),

      h('section.card.account-card',
        h('h2', icon('health_and_safety'), 'An toàn'),
        link('emergency', 'Chế độ sơ tán khẩn cấp', 'Lối thoát gần nhất, không dùng thang máy', '/evacuation')),

      h('section.card.account-card',
        h('h2', icon('shield_person'), 'Bộ phận quản lý'),
        auth
          ? [
            hasAccess(auth, ACCESS.OPERATOR) && link('monitoring', 'Bảng điều khiển vận hành', 'KPI, sơ đồ hầm, khóa khu vực, nhật ký vào/ra', '/dashboard'),
            hasAccess(auth, ACCESS.ADMIN) && link('deployed_code', 'Dữ liệu tòa nhà & tài khoản', 'CSDL Indoor GIS, mạng, LOD, tài khoản nhân viên', '/admin'),
            h('button.btn.btn--outline.btn--block', { onclick: () => { services.auth.logout(); draw(); } }, icon('logout'), 'Đăng xuất'),
          ]
          : [
            h('p.muted', 'Chỉ dành cho nhân viên vận hành và quản trị hệ thống.'),
            h('a.btn.btn--dark.btn--block', { href: '#/login' }, icon('login'), 'Đăng nhập quản lý'),
          ]),

      h('section.card.account-card',
        h('h2', icon('database'), 'Nguồn dữ liệu'),
        h('p', dataMode === 'api'
          ? `Đang kết nối PostgreSQL/PostGIS qua REST API Express (${CONFIG.apiUrl}).`
          : 'Đang chạy chế độ demo offline: dữ liệu sinh từ cùng đặc tả với CSDL và engine nghiệp vụ trong trình duyệt.'),
        h('p.muted', `Cập nhật trạng thái mỗi ${CONFIG.pollMs / 1000}s · ${model.slots.length} ô đỗ · ${model.nodes.length} node · ${model.edges.length} cạnh`)));
  }

  function link(ic, title, sub, path) {
    return h('a.account-link', { href: `#${path}` }, h('span.icon-tile', icon(ic)), h('div', h('b', title), h('small.muted', sub)), icon('chevron_right'));
  }

  const unsubs = [
    appStore.subscribe((s) => s.mySession, draw),
    appStore.subscribe((s) => s.auth, draw),
  ];
  draw();
  return { el, destroy: () => unsubs.forEach((u) => u()) };
}
