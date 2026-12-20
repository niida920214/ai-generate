// 設定・履歴（localStorage）と、画面間の受け渡し(pending)

const KEY_HISTORY = 'aig:history:v1';
const KEY_SETTINGS = 'aig:settings:v1';
const MAX_HISTORY = 60;

const LS = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
};

export const DEFAULT_ENDPOINT =
  'https://image.pollinations.ai/prompt/{prompt}?width={width}&height={height}&seed={seed}&nologo=true&model={model}';

export const settings = {
  get() { return { endpoint: DEFAULT_ENDPOINT, ...LS.get(KEY_SETTINGS, {}) }; },
  set(patch) { LS.set(KEY_SETTINGS, { ...LS.get(KEY_SETTINGS, {}), ...patch }); },
  reset() { try { localStorage.removeItem(KEY_SETTINGS); } catch { /* noop */ } },
};

export const history = {
  list() { return LS.get(KEY_HISTORY, []); },
  add(item) {
    const entry = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), ...item };
    let list = [entry, ...this.list()].slice(0, MAX_HISTORY);
    // 容量オーバー時は古いものから減らして再試行
    while (!LS.set(KEY_HISTORY, list) && list.length > 1) list = list.slice(0, Math.floor(list.length * 0.8));
    return entry;
  },
  remove(id) { LS.set(KEY_HISTORY, this.list().filter((x) => x.id !== id)); },
  clear() { try { localStorage.removeItem(KEY_HISTORY); } catch { /* noop */ } },
};

// 画面遷移時の受け渡し（メモリのみ。例: 探索で入力したプロンプトや添付ファイル）
let _pending = null;
export const pending = {
  set(v) { _pending = v; },
  take() { const v = _pending; _pending = null; return v; },
};
