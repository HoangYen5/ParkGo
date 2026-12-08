import './login.css';
import { h, icon, render } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';
import { services } from '../../app/services.js';
import { ROUTES } from '../../app/routes.js';
import { ACCESS, ROLE_META, hasAccess } from '../../domain/auth/roles.js';
import { CONFIG } from '../../config.js';

/**
 * Đăng nhập dành riêng cho BỘ PHẬN QUẢN LÝ (vận hành, quản trị).
 * Người dân / khách không cần tài khoản — có lối tắt quay lại chức năng gửi xe.
 */
export default function LoginPage({ params }) {
  const error = h('p.login-error', { role: 'alert', hidden: true });
  const username = h('input.input', { name: 'username', autocomplete: 'username', required: true, placeholder: 'vd: vanhanh' });
  const password = h('input.input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const submit = h('button.btn.btn--primary.btn--block', { type: 'submit' }, icon('login'), 'Đăng nhập');
  const required = ROUTES.find((r) => r.path === params.next)?.access;

  async function onSubmit(e) {
    e.preventDefault();
    error.hidden = true;
    submit.disabled = true;
    try {
      const user = await services.auth.login(username.value, password.value);
      const next = params.next && hasAccess(appStore.get().auth, required) ? params.next : user.role === 'ADMIN' ? '/admin' : '/dashboard';
      services.navigate(next);
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      password.value = '';
      password.focus();
    } finally {
      submit.disabled = false;
    }
  }

  const demo = appStore.get().dataMode === 'local' && h('div.login-demo',
    h('b', icon('science'), 'Tài khoản demo (chế độ offline)'),
    CONFIG.demo.staff.map((d) => h('button.chip', {
      type: 'button',
      onclick: () => { username.value = d.username; password.value = d.password; },
    }, `${d.role}: ${d.username}`)));

  const body = h('div.login');
  const auth = appStore.get().auth;
  if (auth) {
    render(body, h('section.card.login-card',
      h('div.login-icon', icon(ROLE_META[auth.user.role].icon, 'fill')),
      h('h1', auth.user.full_name),
      h('p.muted', `Đang đăng nhập · ${ROLE_META[auth.user.role].label}`),
      required && !hasAccess(auth, required) && h('p.login-error', 'Tài khoản này không có quyền vào trang vừa yêu cầu.'),
      h('button.btn.btn--primary.btn--block', { onclick: () => services.navigate(auth.user.role === 'ADMIN' ? '/admin' : '/dashboard') }, icon('arrow_forward'), 'Vào trang quản lý'),
      h('button.btn.btn--outline.btn--block', { onclick: () => { services.auth.logout(); services.navigate('/login'); } }, icon('logout'), 'Đăng xuất')));
  } else {
    render(body,
      h('section.card.login-card',
        h('div.login-icon', icon('shield_person', 'fill')),
        h('h1', 'Đăng nhập bộ phận quản lý'),
        h('p.muted', 'Dành cho nhân viên vận hành bãi xe và quản trị hệ thống.'),
        required && required !== ACCESS.PUBLIC && h('p.login-note', icon('lock'), 'Trang bạn vừa mở yêu cầu đăng nhập.'),
        h('form.login-form', { onsubmit: onSubmit },
          h('label.field', h('span.field__label', 'Tên đăng nhập'), username),
          h('label.field', h('span.field__label', 'Mật khẩu'), password),
          error,
          submit),
        demo),
      h('section.card.login-public',
        icon('directions_car', 'fill'),
        h('div', h('b', 'Bạn là cư dân hoặc khách gửi xe?'), h('p.muted', 'Không cần tài khoản — chỉ cần biển số xe để gửi xe, xem đường và tìm xe.')),
        h('button.btn.btn--dark', { onclick: () => services.navigate('/find') }, 'Gửi xe ngay')));
  }

  requestAnimationFrame(() => username.focus?.());
  return { el: h('div.page.page--login', body) };
}
