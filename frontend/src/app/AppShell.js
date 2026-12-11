import { h, icon, render } from '../core/dom.js';
import { ROUTES } from './routes.js';
import { appStore } from '../state/appStore.js';
import { services } from './services.js';
import { ACCESS, ROLE_META, hasAccess } from '../domain/auth/roles.js';
import { toast } from '../ui/components/feedback.js';

/**
 * Khung ứng dụng: rail (desktop) + outlet + tab bar (mobile).
 * Menu hiển thị theo quyền: người dân chỉ thấy chức năng công khai;
 * nhân viên đăng nhập thấy thêm nhóm "Quản lý".
 */
export function AppShell() {
  const outlet = h('main.main', { id: 'main' });
  const rail = h('nav.rail', { 'aria-label': 'Điều hướng chính' });
  const tabbar = h('nav.tabbar', { 'aria-label': 'Thanh tab' });
  const el = h('div.app', rail, outlet, tabbar);
  let activePath = null;

  const link = (r, cls) => h(`a.${cls}`, { href: `#${r.path}`, dataset: { path: r.path } }, icon(r.icon), h('span', r.title));

  function refreshNav() {
    const { auth, dataMode } = appStore.get();
    const pub = ROUTES.filter((r) => r.access === ACCESS.PUBLIC && r.nav.includes('rail'));
    const staff = ROUTES.filter((r) => r.access !== ACCESS.PUBLIC && r.nav.includes('rail') && hasAccess(auth, r.access));

    render(rail,
      h('div.rail__logo', { title: 'ParkGo 3D' }, 'P'),
      pub.map((r) => link(r, 'rail__item')),
      staff.length > 0 && h('div.rail__group', 'Quản lý'),
      staff.map((r) => link(r, 'rail__item')),
      h('div.rail__spacer'),
      h('a.rail__item.rail__item--danger', { href: '#/evacuation', dataset: { path: '/evacuation' } }, icon('emergency', 'fill'), h('span', 'Sơ tán')),
      auth
        ? h('button.rail__item.rail__user', { type: 'button', title: `${auth.user.full_name} — bấm để đăng xuất`, onclick: logout },
          h('span.rail__avatar', auth.user.username[0].toUpperCase()), h('span', ROLE_META[auth.user.role].short), h('small', 'Đăng xuất'))
        : h('a.rail__item', { href: '#/login', dataset: { path: '/login' } }, icon('lock'), h('span', 'Quản lý')),
      h('div.rail__mode', dataMode === 'api' ? 'PostGIS · PostgREST' : 'Demo offline'));

    render(tabbar, ROUTES.filter((r) => r.nav.includes('tab')).map((r) => link(r, 'tabbar__item')));
    setActive(activePath);
  }

  function logout() {
    services.auth.logout();
    toast('Đã đăng xuất', { type: 'success' });
    services.navigate('/map');
  }

  function setActive(path) {
    activePath = path;
    el.querySelectorAll('[data-path]').forEach((a) => {
      if (a.dataset.path === path) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  refreshNav();
  return { el, outlet, setActive, refreshNav };
}
