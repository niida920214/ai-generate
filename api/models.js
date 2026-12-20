// 状態確認: サーバーの準備ができているか／アクセスコードが正しいか／今日の利用状況
import { readiness, authorize, usage, json } from './_lib/guard.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'method', message: 'GET のみ対応しています' });
  const { keysOk, metered, ready, c } = readiness();
  const out = { configured: keysOk, metered, ready, authed: false, spent: null, budget: c.dailyBudget, maxRequest: c.maxRequest };
  if (ready && req.headers['x-access-code']) {
    const a = await authorize(req);
    if (a.ok) {
      out.authed = true;
      try { out.spent = (await usage()).spent; } catch { /* 表示のみ */ }
    } else { out.authError = a.error; }
  }
  return json(res, 200, out);
}
