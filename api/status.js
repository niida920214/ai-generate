// 進行状況の確認。完了していれば結果（画像/動画のURL）を返す
import { authorize, readiness, json, readBody } from './_lib/guard.js';
import { poll, FalError } from './_lib/fal.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method', message: 'POST のみ対応しています' });
  if (!readiness().ready) return json(res, 503, { error: 'not_configured', message: 'サーバーの設定が未完了です' });
  const auth = await authorize(req);
  if (!auth.ok) return json(res, auth.status, { error: auth.error, message: auth.message });

  const { statusUrl, responseUrl } = readBody(req);
  try {
    return json(res, 200, await poll(String(statusUrl || ''), String(responseUrl || '')));
  } catch (e) {
    if (e instanceof FalError) return json(res, e.status === 400 ? 400 : 502, { error: e.code, message: e.message });
    console.error('status', e.message);
    return json(res, 502, { error: 'fal_error', message: '状態を取得できませんでした' });
  }
}
