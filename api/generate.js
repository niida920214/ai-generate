// 生成の開始: 検証 → 認証 → 回数制限 → 予算確保 → fal.ai のキューへ投入
import { authorize, readiness, rateLimit, reserve, refund, json, readBody } from './_lib/guard.js';
import { submit, FalError } from './_lib/fal.js';
import { planRequest, PlanError } from '../js/catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method', message: 'POST のみ対応しています' });

  const { ready } = readiness();
  if (!ready) {
    return json(res, 503, { error: 'not_configured', message: 'サーバーの設定（FAL_KEY / ACCESS_CODE / 使用量の保存先）が未完了です' });
  }
  const auth = await authorize(req);
  if (!auth.ok) return json(res, auth.status, { error: auth.error, message: auth.message });

  let plan;
  try {
    plan = planRequest(readBody(req));
  } catch (e) {
    if (e instanceof PlanError) return json(res, 400, { error: 'bad_request', message: e.message });
    throw e;
  }

  const { c } = readiness();
  if (plan.cost > c.maxRequest) {
    return json(res, 400, { error: 'too_expensive', message: `1回の上限（$${c.maxRequest}）を超えます。条件を下げてください（見積り $${plan.cost}）` });
  }

  let reserved = false;
  try {
    if (!(await rateLimit(auth.ip))) return json(res, 429, { error: 'rate_limited', message: '短時間に実行しすぎです。少し待ってからお試しください' });
    const b = await reserve(plan.cost);
    if (!b.ok) {
      return json(res, 429, { error: 'budget', message: `本日の利用上限（$${b.budget}）に達しました。使用済み $${b.spent}`, spent: b.spent, budget: b.budget });
    }
    reserved = true;
    const job = await submit(plan.endpoint, plan.input);
    return json(res, 200, { ...job, cost: plan.cost, spent: b.spent, budget: b.budget });
  } catch (e) {
    if (reserved) await refund(plan.cost);
    if (e instanceof FalError) return json(res, e.status === 429 ? 429 : 502, { error: e.code, message: e.message });
    console.error('generate', e.message);
    return json(res, 503, { error: 'storage_error', message: '利用状況の保存先に接続できません' });
  }
}
