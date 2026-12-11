import { edgeAllowed, edgeCost } from './costModel.js';

/** Hàng đợi ưu tiên nhị phân (min-heap) */
class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(key, value) {
    const a = this.items;
    a.push({ key, value });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].key <= a[i].key) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].key < a[m].key) m = l;
        if (r < a.length && a[r].key < a[m].key) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Dijkstra trên BuildingModel.
 * @param {BuildingModel} model
 * @param {number} source       node xuất phát
 * @param {number[]|null} targets  null → duyệt toàn bộ (one-to-all)
 * @param {string} mode         DRIVING | WALKING | ACCESSIBLE | EVACUATION
 * @returns {{ dist: Map, prev: Map, reached: number|null }}
 */
export function dijkstra(model, source, targets, mode) {
  const dist = new Map([[source, 0]]);
  const prev = new Map();
  const done = new Set();
  const targetSet = targets ? new Set(targets) : null;
  const heap = new MinHeap();
  heap.push(0, source);
  let reached = null;

  while (heap.size) {
    const { key: d, value: u } = heap.pop();
    if (done.has(u)) continue;
    done.add(u);
    if (targetSet?.has(u)) { reached = u; break; }
    for (const { edge, other } of model.adjacency.get(u) ?? []) {
      if (done.has(other) || !edgeAllowed(edge, mode)) continue;
      const nd = d + edgeCost(edge, mode);
      if (nd < (dist.get(other) ?? Infinity)) {
        dist.set(other, nd);
        prev.set(other, { node: u, edge: edge.id });
        heap.push(nd, other);
      }
    }
  }
  return { dist, prev, reached };
}

/**
 * Tìm đường tới đích gần nhất trong `targets`.
 * Kết quả có cùng hình dạng với api.route() của PostgREST.
 */
export function shortestPath(model, source, targets, mode) {
  const { dist, prev, reached } = dijkstra(model, source, targets, mode);
  if (reached === null) return null;

  const chain = [];
  for (let cur = reached; cur !== undefined; cur = prev.get(cur)?.node) {
    chain.push({ node: cur, inEdge: prev.get(cur)?.edge ?? null });
    if (cur === source) break;
  }
  chain.reverse();

  let length = 0;
  const path = chain.map((step, i) => {
    const next = chain[i + 1];
    const edge = next ? model.edgeById.get(next.inEdge) : null;
    if (edge) length += edge.length;
    return {
      seq: i + 1,
      node: step.node,
      edge: edge ? edge.id : -1,
      cost: edge ? edgeCost(edge, mode) : 0,
      agg_cost: dist.get(step.node),
    };
  });
  return { mode, from: source, to: reached, total_cost_s: dist.get(reached), length_m: length, path };
}

/** Khoảng cách một-tới-tất-cả: Map<nodeId, seconds> */
export function travelCostsFrom(model, source, mode) {
  return dijkstra(model, source, null, mode).dist;
}
