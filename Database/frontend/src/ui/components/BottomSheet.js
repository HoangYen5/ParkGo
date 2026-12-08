import { h } from '../../core/dom.js';

/**
 * Bottom sheet kéo được (mobile) — trên desktop CSS biến thành panel nổi bên trái.
 * snaps: tỉ lệ phần nhìn thấy so với chiều cao sheet (0..1).
 */
export function BottomSheet({ snaps = [0.28, 0.6, 0.92], initial = 1 } = {}) {
  const body = h('div.sheet__body');
  const handle = h('div.sheet__handle', { role: 'separator', 'aria-label': 'Kéo để mở rộng' });
  const el = h('section.sheet', handle, body);
  let snap = initial;

  const apply = () => {
    const hgt = el.getBoundingClientRect().height || el.parentElement?.clientHeight * 0.88 || 600;
    el.style.transform = `translateY(${hgt * (1 - snaps[snap])}px)`;
  };

  let start = null;
  handle.addEventListener('pointerdown', (e) => {
    start = { y: e.clientY, snap };
    handle.setPointerCapture(e.pointerId);
    el.style.transition = 'none';
  });
  handle.addEventListener('pointermove', (e) => {
    if (!start) return;
    const hgt = el.getBoundingClientRect().height;
    const base = hgt * (1 - snaps[start.snap]);
    el.style.transform = `translateY(${Math.max(0, base + (e.clientY - start.y))}px)`;
  });
  handle.addEventListener('pointerup', (e) => {
    if (!start) return;
    el.style.transition = '';
    const dy = e.clientY - start.y;
    if (Math.abs(dy) < 6) snap = (start.snap + 1) % snaps.length;
    else if (dy < -30) snap = Math.min(snaps.length - 1, start.snap + 1);
    else if (dy > 30) snap = Math.max(0, start.snap - 1);
    start = null;
    apply();
  });

  requestAnimationFrame(apply);
  window.addEventListener('resize', apply);

  return {
    el,
    body,
    setSnap(i) { snap = i; apply(); },
    destroy() { window.removeEventListener('resize', apply); },
  };
}
