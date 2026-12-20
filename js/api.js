// 有料モデル用の中継API（/api/*）クライアント。FAL_KEY はサーバーにだけあり、ブラウザは持たない。
import { sleep } from './ui.js';

const CODE_KEY = 'aig:code:v1';
export const getCode = () => { try { return localStorage.getItem(CODE_KEY) || ''; } catch { return ''; } };
export const setCode = (c) => {
  try { if (c) localStorage.setItem(CODE_KEY, c); else localStorage.removeItem(CODE_KEY); } catch { /* noop */ }
};

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

// state: unknown(確認前) / none(この環境に /api が無い) / ready(応答あり)
export const info = { state: 'unknown', configured: false, ready: false, authed: false, spent: null, budget: null, maxRequest: null };

async function call(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch('api/' + path, {
      method, signal, cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-access-code': getCode() },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError('サーバーに接続できませんでした', 0, 'network');
  }
  let data = null;
  try { data = await res.json(); } catch { /* HTMLなど */ }
  if (res.status === 401 || data?.error === 'locked') info.authed = false; // コードが無効になった（変更・失効）→ 次の操作で設定へ誘導
  if (!res.ok) throw new ApiError(data?.message || `サーバーエラー (${res.status})`, res.status, data?.error || 'http');
  if (!data) throw new ApiError('サーバーの応答が不正です', res.status, 'bad_response');
  return data;
}

let probing = null;
export function probe(force = false) {
  if (!probing || force) {
    probing = call('models')
      .then((d) => { Object.assign(info, { authed: false, spent: null, authError: null }, d, { state: 'ready' }); })
      .catch(() => { info.state = 'none'; info.ready = false; info.authed = false; })
      .then(() => info);
  }
  return probing;
}

/** サーバーが使える状態か（コードの有無は問わない） */
export const paidAvailable = () => info.state === 'ready' && info.ready;
/** 実際に課金モデルを呼べる状態か */
export const canUsePaid = () => paidAvailable() && info.authed;

export const openSettings = () => document.dispatchEvent(new Event('aig:open-settings'));

/** コードが無い・誤っている場合に、設定ダイアログへ誘導する。使えるなら true */
export async function ensurePaid() {
  if (!canUsePaid()) await probe(true);
  if (canUsePaid()) return true;
  openSettings();
  return false;
}

/**
 * 生成を開始し、完了まで待つ。
 * params: /api/generate に渡す内容（model, prompt, ... ）
 * 戻り値: { images?, video?, cost }。失敗時は ApiError。
 * ※ 中断(abort)しても、fal.ai側で処理が進んでいれば課金は発生しうる。
 */
export async function runJob(params, { signal, onTick } = {}) {
  const sub = await call('generate', { method: 'POST', body: params, signal });
  info.spent = sub.spent;
  info.budget = sub.budget;
  const t0 = Date.now();
  const interval = params.model.startsWith('wan') ? 4000 : 2000;
  let fails = 0;
  for (;;) {
    await sleep(interval, signal);
    if (Date.now() - t0 > 15 * 60 * 1000) throw new ApiError('時間がかかりすぎたため待つのをやめました（課金は発生している可能性があります）', 504, 'timeout');
    let st;
    try {
      st = await call('status', { method: 'POST', body: { statusUrl: sub.statusUrl, responseUrl: sub.responseUrl }, signal });
      fails = 0;
    } catch (e) {
      const permanent = e.name === 'AbortError' || (e.status >= 400 && e.status < 500 && e.status !== 429);
      if (permanent || ++fails > 4) throw e;
      continue;
    }
    onTick?.(st, Date.now() - t0);
    if (st.status === 'COMPLETED') return { ...st, cost: sub.cost };
    if (st.status === 'FAILED') throw new ApiError(st.message || '生成に失敗しました', 502, 'failed');
  }
}
