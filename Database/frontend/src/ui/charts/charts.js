/**
 * Biểu đồ SVG nhẹ, không phụ thuộc thư viện.
 * Màu lấy từ CSS variables để tự đổi theo light/dark.
 */
const NS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  children.flat().forEach((c) => c && el.append(typeof c === 'string' ? document.createTextNode(c) : c));
  return el;
}

/**
 * Biểu đồ đường + vùng: data [{ label, value }] (value 0..100)
 */
export function lineChart(data, { height = 200, threshold = 90, unit = '%' } = {}) {
  const W = 600;
  const H = height;
  const pad = { l: 36, r: 12, t: 14, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i) => pad.l + (iw * i) / Math.max(1, data.length - 1);
  const y = (v) => pad.t + ih * (1 - v / 100);

  const pts = data.map((d, i) => `${x(i)},${y(d.value)}`).join(' ');
  const area = `${pad.l},${pad.t + ih} ${pts} ${x(data.length - 1)},${pad.t + ih}`;
  const peak = data.reduce((m, d, i) => (d.value > data[m].value ? i : m), 0);

  const grid = [0, 25, 50, 75, 100].map((v) => svg('g', {},
    svg('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), stroke: 'var(--c-border)', 'stroke-dasharray': v ? '3 4' : null }),
    svg('text', { x: pad.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'chart-axis' }, `${v}`)));
  const labels = data.map((d, i) => (i % 3 === 0 || i === data.length - 1) && svg('text', { x: x(i), y: H - 6, 'text-anchor': 'middle', class: 'chart-axis' }, d.label));

  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Tỉ lệ lấp đầy theo giờ' },
    svg('defs', {}, svg('linearGradient', { id: 'occ-grad', x1: 0, x2: 0, y1: 0, y2: 1 },
      svg('stop', { offset: '0%', 'stop-color': 'var(--c-primary)', 'stop-opacity': 0.45 }),
      svg('stop', { offset: '100%', 'stop-color': 'var(--c-primary)', 'stop-opacity': 0.02 }))),
    grid,
    svg('line', { x1: pad.l, x2: W - pad.r, y1: y(threshold), y2: y(threshold), stroke: 'var(--c-danger)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }),
    svg('text', { x: W - pad.r, y: y(threshold) - 5, 'text-anchor': 'end', class: 'chart-axis', fill: 'var(--c-danger)' }, `Ngưỡng ${threshold}${unit}`),
    svg('polygon', { points: area, fill: 'url(#occ-grad)' }),
    svg('polyline', { points: pts, fill: 'none', stroke: 'var(--c-primary-700)', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
    svg('circle', { cx: x(peak), cy: y(data[peak].value), r: 5, fill: 'var(--c-secondary)', stroke: 'var(--c-primary)', 'stroke-width': 2 }),
    svg('text', { x: x(peak), y: y(data[peak].value) - 10, 'text-anchor': 'middle', class: 'chart-value' }, `${data[peak].label} · ${Math.round(data[peak].value)}${unit}`),
    labels);
}

/**
 * Biểu đồ cột chồng: rows [{ label, parts: [{ value, color, name }] }]
 */
export function stackedBars(rows, { height = 200 } = {}) {
  const W = 600;
  const H = height;
  const pad = { l: 44, r: 12, t: 10, b: 26 };
  const max = Math.max(...rows.map((r) => r.parts.reduce((a, p) => a + p.value, 0)), 1);
  const bw = (W - pad.l - pad.r) / rows.length;
  const ih = H - pad.t - pad.b;
  const bars = rows.map((r, i) => {
    let acc = 0;
    const x = pad.l + i * bw + bw * 0.2;
    const rects = r.parts.map((p) => {
      const hgt = (ih * p.value) / max;
      const yPos = pad.t + ih - acc - hgt;
      acc += hgt;
      return svg('rect', { x, y: yPos, width: bw * 0.6, height: Math.max(0, hgt), fill: p.color, rx: 3 }, svg('title', {}, `${r.label} · ${p.name}: ${p.value}`));
    });
    return svg('g', {}, rects, svg('text', { x: x + bw * 0.3, y: H - 6, 'text-anchor': 'middle', class: 'chart-axis' }, r.label));
  });
  const ticks = [0, 0.5, 1].map((k) => svg('g', {},
    svg('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + ih * (1 - k), y2: pad.t + ih * (1 - k), stroke: 'var(--c-border)', 'stroke-dasharray': k ? '3 4' : null }),
    svg('text', { x: pad.l - 6, y: pad.t + ih * (1 - k) + 4, 'text-anchor': 'end', class: 'chart-axis' }, String(Math.round(max * k)))));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Phân bố trạng thái ô theo tầng' }, ticks, bars);
}

/**
 * Bản đồ nhiệt: rows (tầng) × cols (dãy), values[r][c] = 0..100
 */
export function heatmap(rowLabels, colLabels, values) {
  const cell = 46;
  const pad = { l: 40, t: 22 };
  const W = pad.l + colLabels.length * cell + 4;
  const H = pad.t + rowLabels.length * cell + 4;
  const color = (v) => {
    // xanh (trống) → hổ phách → đỏ (đầy)
    const stops = [[46, 125, 50], [255, 193, 7], [211, 47, 47]];
    const t = Math.max(0, Math.min(1, v / 100));
    const [a, b, k] = t < 0.6 ? [stops[0], stops[1], t / 0.6] : [stops[1], stops[2], (t - 0.6) / 0.4];
    return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * k)).join(',')})`;
  };
  const cells = rowLabels.flatMap((r, ri) => colLabels.map((c, ci) => {
    const v = values[ri][ci];
    return svg('g', {},
      svg('rect', { x: pad.l + ci * cell + 2, y: pad.t + ri * cell + 2, width: cell - 4, height: cell - 4, rx: 8, fill: v == null ? 'var(--c-surface-2)' : color(v) }, svg('title', {}, `${r} · dãy ${c}: ${v == null ? '–' : `${Math.round(v)}%`}`)),
      v != null && svg('text', { x: pad.l + ci * cell + cell / 2, y: pad.t + ri * cell + cell / 2 + 4, 'text-anchor': 'middle', class: 'chart-cell', fill: v > 45 && v < 80 ? '#1f1f1f' : '#fff' }, `${Math.round(v)}`));
  }));
  const cols = colLabels.map((c, ci) => svg('text', { x: pad.l + ci * cell + cell / 2, y: 14, 'text-anchor': 'middle', class: 'chart-axis' }, c));
  const rows = rowLabels.map((r, ri) => svg('text', { x: pad.l - 8, y: pad.t + ri * cell + cell / 2 + 4, 'text-anchor': 'end', class: 'chart-axis' }, r));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart chart--heat', role: 'img', 'aria-label': 'Mật độ lấp đầy theo dãy' }, cols, rows, cells);
}
