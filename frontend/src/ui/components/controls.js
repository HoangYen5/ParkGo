import { h, icon } from '../../core/dom.js';

/**
 * Segmented control.
 * options: [{ id, label, icon? }]  → trả về { el, set(id) }
 */
export function segmented(options, value, onChange, { ariaLabel } = {}) {
  let current = value;
  const buttons = options.map((o) => h('button', {
    type: 'button',
    'aria-pressed': String(o.id === current),
    onclick: () => { set(o.id); onChange(o.id); },
  }, o.icon && icon(o.icon), o.label));
  const el = h('div.segmented', { role: 'group', 'aria-label': ariaLabel }, buttons);
  function set(id) {
    current = id;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i].id === id)));
  }
  return { el, set, get value() { return current; } };
}

/** Công tắc bật/tắt có nhãn */
export function toggle(label, checked, onChange, hint) {
  const input = h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) });
  return h('label.switch', h('span', h('b', label), hint && h('div.muted', { style: { fontSize: 'var(--fs-xs)' } }, hint)), input);
}

/** Select có nhãn — options: [{ value, label, group? }] */
export function selectField(label, options, value, onChange) {
  const groups = new Map();
  for (const o of options) {
    const g = o.group ?? '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(o);
  }
  const select = h('select.select', { onchange: (e) => onChange(e.target.value || null) },
    [...groups].map(([g, opts]) => {
      const nodes = opts.map((o) => h('option', { value: o.value ?? '', selected: o.value === value }, o.label));
      return g ? h('optgroup', { label: g }, nodes) : nodes;
    }));
  return h('label.field', h('span.field__label', label), select);
}

export function statusBadge(meta) {
  return h(`span.badge.badge--${meta.css}`, h(`span.dot.dot--${meta.css}`), meta.label);
}
