import { h, icon } from '../../core/dom.js';

/* ------------------------------ Toast ------------------------------ */
let toastRoot = null;

export function toast(message, { type = 'info', timeout = 3200 } = {}) {
  if (!toastRoot) {
    toastRoot = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    document.body.append(toastRoot);
  }
  const ic = { success: 'check_circle', error: 'error', info: 'info' }[type] ?? 'info';
  const el = h(`div.toast.toast--${type}`, icon(ic, 'fill'), h('span', message));
  toastRoot.append(el);
  setTimeout(() => el.remove(), timeout);
}

/** Bọc thao tác async: hiển thị lỗi nghiệp vụ dạng toast */
export async function withToast(promise, successMessage) {
  try {
    const result = await promise;
    if (successMessage) toast(typeof successMessage === 'function' ? successMessage(result) : successMessage, { type: 'success' });
    return result;
  } catch (e) {
    toast(e.message ?? 'Có lỗi xảy ra', { type: 'error', timeout: 4500 });
    throw e;
  }
}

/* ------------------------------ Modal ------------------------------ */
/**
 * openModal({ title, body, actions: [{ label, variant, onClick, close }] })
 * Trả Promise resolve giá trị `value` của nút được bấm.
 */
export function openModal({ title, body, actions = [{ label: 'Đóng', value: null }] }) {
  return new Promise((resolve) => {
    const close = (value) => { backdrop.remove(); resolve(value); };
    const backdrop = h('div.modal-backdrop', { onclick: (e) => { if (e.target === backdrop) close(null); } },
      h('div.modal', { role: 'dialog', 'aria-modal': 'true' },
        title && h('h2', { style: { fontSize: 'var(--fs-lg)' } }, title),
        body,
        h('div.modal__actions', actions.map((a) => h(`button.btn.btn--${a.variant ?? 'ghost'}`, { onclick: () => close(a.value) }, a.icon && icon(a.icon), a.label))),
      ));
    document.body.append(backdrop);
  });
}
