/**
 * Store trạng thái tối giản (pub/sub). Mỗi lần set() nông-gộp patch vào state
 * và báo cho các subscriber có selector trả giá trị thay đổi.
 */
export function createStore(initialState) {
  let state = initialState;
  const listeners = new Set();

  return {
    get: () => state,

    set(patch) {
      const prev = state;
      const next = typeof patch === 'function' ? patch(prev) : patch;
      state = { ...prev, ...next };
      for (const l of listeners) {
        const before = l.selector(prev);
        const after = l.selector(state);
        if (before !== after) l.fn(after, before);
      }
    },

    /** subscribe(selector, fn) → hàm hủy đăng ký */
    subscribe(selector, fn, { immediate = false } = {}) {
      const entry = { selector, fn };
      listeners.add(entry);
      if (immediate) fn(selector(state), undefined);
      return () => listeners.delete(entry);
    },
  };
}
