// 認証（アクセスコード）・レート制限・1日の利用上限。
// API キー(FAL_KEY)とアクセスコード(ACCESS_CODE)は Vercel の環境変数にだけ置く。ブラウザには一切渡さない。
import { createHash, timingSafeEqual } from 'node:crypto';

const env = (k) => (process.env[k] || '').trim();

export function config() {
  return {
    falKey: env('FAL_KEY'),
    accessCode: env('ACCESS_CODE'),
    dailyBudget: Number(env('DAILY_BUDGET_USD')) || 3, // 1日の上限(USD)
    maxRequest: Number(env('MAX_REQUEST_USD')) || 1.5, // 1回の上限(USD)
    perMinute: Number(env('MAX_REQUESTS_PER_MINUTE')) || 6,
    redisUrl: env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL'),
    redisToken: env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN'),
    allowUnmetered: env('ALLOW_UNMETERED') === '1',
  };
}

export const hasRedis = (c = config()) => Boolean(c.redisUrl && c.redisToken);

async function redis(cmd) {
  const c = config();
  const r = await fetch(c.redisUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.redisToken}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(d.error || `redis ${r.status}`);
  return d.result;
}

// Redis が無い場合の代替（ALLOW_UNMETERED=1 のときだけ。インスタンスごとの目安にしかならない）
const mem = new Map();
const kv = {
  async get(k) { return hasRedis() ? redis(['GET', k]) : mem.get(k) ?? null; },
  // float=true は金額用（INCRBYFLOAT）。回数用は INCRBY。保存済みの値の型と合わせること
  async incr(k, by, ttl, float = false) {
    if (hasRedis()) {
      const v = Number(await redis([float ? 'INCRBYFLOAT' : 'INCRBY', k, String(by)]));
      if (ttl) await redis(['EXPIRE', k, String(ttl)]);
      return v;
    }
    const v = Number(mem.get(k) || 0) + by;
    mem.set(k, v);
    return v;
  },
};

const digest = (s) => createHash('sha256').update(String(s)).digest();
const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
}

export function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function readBody(req) {
  const b = req.body;
  if (b && typeof b === 'object') return b;
  if (typeof b === 'string') { try { return JSON.parse(b); } catch { return {}; } }
  return {};
}

const jstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

/** 準備ができているか（キー・コード・使用量の保存先） */
export function readiness() {
  const c = config();
  const keysOk = Boolean(c.falKey && c.accessCode);
  const metered = hasRedis(c);
  return { keysOk, metered, ready: keysOk && (metered || c.allowUnmetered), c };
}

/**
 * アクセスコードを確認する。誤りが続くIPは一時的にロックする。
 * count=false のときは「コード未入力」を失敗に数えない（状態確認用）。
 */
export async function authorize(req) {
  const { keysOk, c } = readiness();
  if (!keysOk) return { ok: false, status: 503, error: 'not_configured', message: 'サーバーの設定（FAL_KEY / ACCESS_CODE）が未完了です' };
  const ip = clientIp(req);
  const failKey = `aigen:authfail:${ip}`;
  try {
    if (Number(await kv.get(failKey)) >= 10) return { ok: false, status: 429, error: 'locked', message: '失敗が続いたため、しばらく時間をおいてください' };
    const given = String(req.headers['x-access-code'] || '');
    if (!given || !safeEqual(given, c.accessCode)) {
      if (given) await kv.incr(failKey, 1, 900);
      return { ok: false, status: 401, error: 'bad_code', message: given ? 'アクセスコードが違います' : 'アクセスコードを設定してください' };
    }
  } catch (e) {
    console.error('authorize', e.message);
    return { ok: false, status: 503, error: 'storage_error', message: '利用状況の保存先に接続できません' };
  }
  return { ok: true, ip };
}

export async function usage() {
  const c = config();
  const spent = Number((await kv.get(`aigen:spend:${jstDay()}`)) || 0);
  return { spent: Math.round(spent * 10000) / 10000, budget: c.dailyBudget };
}

/** 1分あたりの回数制限 */
export async function rateLimit(ip) {
  const c = config();
  const n = await kv.incr(`aigen:rl:${ip}:${Math.floor(Date.now() / 60000)}`, 1, 120);
  return n <= c.perMinute;
}

/** 実行前に予算を確保する。上限を超えるなら戻して false */
export async function reserve(cost) {
  const c = config();
  const key = `aigen:spend:${jstDay()}`;
  const total = Number(await kv.incr(key, cost, 172800, true));
  if (total > c.dailyBudget + 1e-9) {
    await kv.incr(key, -cost, 0, true);
    return { ok: false, spent: Math.round((total - cost) * 10000) / 10000, budget: c.dailyBudget };
  }
  return { ok: true, spent: Math.round(total * 10000) / 10000, budget: c.dailyBudget };
}

export async function refund(cost) {
  try { await kv.incr(`aigen:spend:${jstDay()}`, -cost, 0, true); } catch (e) { console.error('refund', e.message); }
}
