import { h } from '../../core/dom.js';
import { appStore } from '../../state/appStore.js';

/**
 * Bộ chọn tầng dọc: tầng hầm (kèm % lấp đầy) | tầng tháp.
 * Đồng bộ hai chiều với appStore.activeLevel.
 */
export function FloorSwitcher({ levels = null, compact = false } = {}) {
  const model = appStore.get().model;
  const list = (levels ?? model.levels.filter((l) => l.kind !== 'ROOF')).slice().sort((a, b) => b.ordinal - a.ordinal);
  const items = new Map();

  const el = h('nav.floor-switcher', { 'aria-label': 'Chọn tầng' });
  let lastWasTower = null;
  for (const l of list) {
    const isTower = l.kind !== 'PARKING';
    if (lastWasTower !== null && lastWasTower !== isTower) el.append(h('div.floor-switcher__sep'));
    lastWasTower = isTower;
    const small = h('small');
    const btn = h('button.floor-switcher__item', {
      type: 'button',
      title: l.name,
      'aria-pressed': 'false',
      onclick: () => appStore.set({ activeLevel: l.id }),
    }, l.shortName, !compact && small);
    items.set(l.id, { btn, small });
    el.append(btn);
  }

  const syncActive = (id) => {
    for (const [lid, { btn }] of items) btn.setAttribute('aria-pressed', String(lid === id));
    // Cuộn trong chính bộ chọn (không cuộn cả trang) để tầng đang chọn nằm giữa
    requestAnimationFrame(() => {
      const btn = items.get(id)?.btn;
      if (btn) el.scrollTo({ top: btn.offsetTop - el.clientHeight / 2 + btn.offsetHeight / 2, behavior: 'smooth' });
    });
  };
  const syncStats = (stats) => {
    for (const s of stats) {
      const it = items.get(s.id);
      if (it) it.small.textContent = `${Math.round(s.occupancy_pct)}%`;
    }
  };

  const un1 = appStore.subscribe((s) => s.activeLevel, syncActive, { immediate: true });
  const un2 = appStore.subscribe((s) => s.levelStats, syncStats, { immediate: true });
  return { el, destroy: () => { un1(); un2(); } };
}
