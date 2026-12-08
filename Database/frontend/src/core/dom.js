/** Tiện ích DOM nhỏ gọn — tránh phụ thuộc framework */

/**
 * h('div.card.card--x', { onclick, dataset, style, ... }, ...children)
 * Thẻ có thể kèm class bằng cú pháp CSS: 'button.btn.btn--primary'
 */
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props === null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) {
    children.unshift(props);
    props = {};
  }
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = [el.className, value].filter(Boolean).join(' ');
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'html') el.innerHTML = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Biểu tượng Material Symbols Rounded */
export const icon = (name, cls = '') => h(`span.ms${cls ? `.${cls}` : ''}`, { 'aria-hidden': 'true' }, name);

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Thay toàn bộ nội dung của một phần tử */
export function render(target, ...children) {
  target.replaceChildren();
  append(target, children);
  return target;
}
