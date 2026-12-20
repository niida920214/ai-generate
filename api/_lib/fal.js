// fal.ai のキューAPI（https://fal.ai/docs/documentation/model-apis/inference/queue）への呼び出し。
// FAL_KEY は queue.fal.run 系のホストにだけ送る。クライアントから受け取ったURLは必ずホストとパスを検証する。
import { config } from './guard.js';

const QUEUE_BASE = (process.env.FAL_QUEUE_BASE || 'https://queue.fal.run').replace(/\/+$/, '');
const HOSTS = new Set([new URL(QUEUE_BASE).host, 'queue.fal.run', 'queue.falrun.com']);
const REQUEST_PATH = /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/requests\/[0-9a-fA-F-]{36}(\/status)?$/;
const loopback = QUEUE_BASE.startsWith('http://127.0.0.1');

export class FalError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export function isFalRequestUrl(u) {
  try {
    const url = new URL(u);
    const okProto = url.protocol === 'https:' || (loopback && url.protocol === 'http:');
    return okProto && HOSTS.has(url.host) && REQUEST_PATH.test(url.pathname) && !url.search;
  } catch { return false; }
}

const mediaUrl = (u) => typeof u === 'string' && (u.startsWith('https://') || (loopback && u.startsWith('http://127.0.0.1')));

function friendly(status, text) {
  let detail = text;
  try {
    const j = JSON.parse(text);
    const d = j.detail ?? j.error ?? j.message;
    detail = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg || JSON.stringify(x)).join(' / ') : JSON.stringify(d ?? j);
  } catch { /* そのまま */ }
  detail = String(detail || '').slice(0, 300);
  if (status === 401) return ['fal_auth', 'fal.ai のAPIキーが無効です。キーを確認してください'];
  if (status === 403 && /balance|exhaust|locked|billing|credit/i.test(detail)) return ['fal_balance', 'fal.ai の残高が足りません。fal.ai の Billing でチャージしてください'];
  if (status === 429) return ['fal_busy', 'fal.ai が混み合っています。少し待ってからお試しください'];
  if (status === 422 || status === 400) return ['fal_input', `入力が受け付けられませんでした: ${detail}`];
  return ['fal_error', `fal.ai でエラーが起きました (${status}) ${detail}`];
}

async function falFetch(url, init = {}) {
  const { falKey } = config();
  let res;
  try {
    res = await fetch(url, { ...init, headers: { Authorization: `Key ${falKey}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  } catch (e) {
    throw new FalError('fal.ai に接続できませんでした', 502, 'fal_unreachable');
  }
  const text = await res.text();
  return { res, text };
}

export async function submit(endpoint, input) {
  const { res, text } = await falFetch(`${QUEUE_BASE}/${endpoint}`, { method: 'POST', body: JSON.stringify(input) });
  if (!res.ok) { const [code, msg] = friendly(res.status, text); throw new FalError(msg, res.status === 429 ? 429 : 502, code); }
  const j = JSON.parse(text);
  if (!isFalRequestUrl(j.status_url) || !isFalRequestUrl(j.response_url)) throw new FalError('fal.ai の応答が想定と異なります', 502, 'fal_bad_response');
  return { statusUrl: j.status_url, responseUrl: j.response_url };
}

/** 状態確認。完了していれば結果も取得して整形して返す */
export async function poll(statusUrl, responseUrl) {
  if (!isFalRequestUrl(statusUrl) || !isFalRequestUrl(responseUrl)) throw new FalError('URLが正しくありません', 400, 'bad_url');
  const { res, text } = await falFetch(statusUrl);
  if (!(res.status === 200 || res.status === 202)) { const [code, msg] = friendly(res.status, text); throw new FalError(msg, 502, code); }
  const st = JSON.parse(text);
  if (st.status !== 'COMPLETED') return { status: st.status || 'IN_QUEUE', queuePosition: st.queue_position ?? null };
  if (st.error) return { status: 'FAILED', message: String(st.error).slice(0, 300) };

  const out = await falFetch(responseUrl);
  if (!out.res.ok) {
    // 安全フィルターなどで失敗した場合も 4xx で返る
    const [, msg] = friendly(out.res.status, out.text);
    return { status: 'FAILED', message: msg };
  }
  const r = JSON.parse(out.text);
  const images = (r.images || []).filter((i) => mediaUrl(i?.url)).map((i) => ({ url: i.url, width: i.width ?? null, height: i.height ?? null }));
  const video = mediaUrl(r.video?.url) ? { url: r.video.url } : null;
  if (!images.length && !video) return { status: 'FAILED', message: '結果を取得できませんでした（安全フィルターで除外された可能性があります）' };
  return { status: 'COMPLETED', images, video };
}
