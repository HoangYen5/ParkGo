/**
 * Router theo hash (#/map, #/find?slot=B2-C-014 …).
 * Mỗi route khai báo { path, page: () => import(...), title, nav, access }.
 * Page module export default: (ctx) => { el, destroy? }
 *
 * canAccess(route) → false thì chuyển tới onDenied(route) (thường là trang đăng nhập).
 */
export function createRouter({ routes, outlet, fallback = '/map', onChange, canAccess = () => true, onDenied }) {
  let current = null;

  function parse() {
    const raw = location.hash.replace(/^#/, '') || fallback;
    const [path, query = ''] = raw.split('?');
    return { path, params: Object.fromEntries(new URLSearchParams(query)) };
  }

  async function resolve() {
    const { path, params } = parse();
    const route = routes.find((r) => r.path === path);
    if (!route) {
      navigate(fallback);
      return;
    }
    if (!canAccess(route)) {
      onDenied ? onDenied(route, navigate) : navigate(fallback);
      return;
    }
    current?.instance?.destroy?.();
    const mod = await route.page();
    const instance = mod.default({ params, navigate });
    outlet.replaceChildren(instance.el);
    current = { route, instance };
    document.title = `${route.title} · ParkGo 3D`;
    onChange?.(route, params);
  }

  function navigate(path, params) {
    const query = params ? `?${new URLSearchParams(params)}` : '';
    const target = `#${path}${query}`;
    if (location.hash === target) resolve();
    else location.hash = target;
  }

  window.addEventListener('hashchange', resolve);
  return {
    start: resolve,
    navigate,
    /** Kiểm tra lại quyền trang hiện tại (gọi sau khi đăng xuất) */
    recheck: () => { if (current && !canAccess(current.route)) resolve(); },
    current: () => current,
  };
}
