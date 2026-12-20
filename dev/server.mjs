// ローカル開発サーバー: 静的ファイル + /api/* をそのまま実行する。
//   node dev/server.mjs           … 本物の環境変数（FAL_KEY / ACCESS_CODE / KV_REST_API_*）で動かす
//   node dev/server.mjs --mock    … fal.ai と Redis の代わりに偽サーバーを立てて、課金なしで画面と上限の動作を確認する
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const mock = process.argv.includes('--mock');
const PORT = Number(process.env.PORT || 8798);
const FAL_PORT = PORT + 1;
const REDIS_PORT = PORT + 2;

if (mock) {
  process.env.FAL_KEY ||= 'test-fal-key';
  process.env.ACCESS_CODE ||= 'test-code';
  process.env.FAL_QUEUE_BASE ||= `http://127.0.0.1:${FAL_PORT}`;
  process.env.KV_REST_API_URL ||= `http://127.0.0.1:${REDIS_PORT}`;
  process.env.KV_REST_API_TOKEN ||= 'test-token';
  process.env.DAILY_BUDGET_USD ||= '0.5';
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/plain; charset=utf-8',
};

const readBody = (req) => new Promise((resolve) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
});

// ---- 偽の fal.ai ----
function startMockFal() {
  const jobs = new Map();
  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Key ${process.env.FAL_KEY}`) return send(401, { detail: 'Invalid key' });
    const parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'POST') {
      const input = JSON.parse((await readBody(req)) || '{}');
      if (String(input.prompt || '').includes('FAIL_BALANCE')) return send(403, { detail: 'User is locked. Reason: Exhausted balance.' });
      const id = randomUUID();
      jobs.set(id, { polls: 0, endpoint: parts.join('/'), input });
      const base = `http://127.0.0.1:${FAL_PORT}/${parts[0]}/${parts[1]}/requests/${id}`;
      return send(200, { request_id: id, status_url: `${base}/status`, response_url: base, cancel_url: `${base}/cancel` });
    }
    const i = parts.indexOf('requests');
    const job = jobs.get(parts[i + 1]);
    if (!job) return send(404, { detail: 'not found' });
    if (parts[i + 2] === 'status') {
      job.polls += 1;
      if (job.polls < 3) return send(202, { status: job.polls < 2 ? 'IN_QUEUE' : 'IN_PROGRESS', queue_position: 3 - job.polls });
      return send(200, { status: 'COMPLETED', ...(String(job.input.prompt || '').includes('FAIL_FILTER') ? { error: 'content filtered', error_type: 'content_policy_violation' } : {}) });
    }
    if (job.endpoint.includes('image-to-video')) {
      return send(200, { video: { url: `http://127.0.0.1:${PORT}/mock/video` }, seed: 1 });
    }
    const { width, height } = job.input.image_size || { width: 1024, height: 1024 };
    return send(200, { images: Array.from({ length: job.input.num_images || 1 }, (_, n) => ({ url: `http://127.0.0.1:${PORT}/mock/img?w=${width}&h=${height}&n=${n + 1}`, width, height })) });
  }).listen(FAL_PORT, '127.0.0.1');
}

// ---- 偽の Upstash Redis（REST） ----
function startMockRedis() {
  const store = new Map();
  http.createServer(async (req, res) => {
    const send = (obj) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Bearer ${process.env.KV_REST_API_TOKEN}`) { res.writeHead(401); return res.end('{"error":"unauthorized"}'); }
    const [cmd, key, arg] = JSON.parse((await readBody(req)) || '[]');
    switch (String(cmd).toUpperCase()) {
      case 'GET': return send({ result: store.has(key) ? String(store.get(key)) : null });
      case 'INCR': case 'INCRBY': case 'INCRBYFLOAT': {
        const isInt = cmd.toUpperCase() !== 'INCRBYFLOAT';
        const cur = store.get(key);
        if (isInt && cur != null && !Number.isInteger(Number(cur))) return send({ error: 'ERR value is not an integer or out of range' });
        const v = Number(cur || 0) + Number(arg ?? 1);
        store.set(key, Math.round(v * 1e6) / 1e6);
        return send({ result: isInt ? store.get(key) : String(store.get(key)) });
      }
      case 'EXPIRE': return send({ result: 1 });
      default: return send({ error: `unknown command ${cmd}` });
    }
  }).listen(REDIS_PORT, '127.0.0.1');
}

if (mock) { startMockFal(); startMockRedis(); }

const handlers = new Map();
async function loadHandler(name) {
  if (!/^[a-z]+$/.test(name)) return null;
  if (!handlers.has(name)) {
    handlers.set(name, import(pathToFileURL(join(root, 'api', `${name}.js`)).href).then((m) => m.default).catch(() => null));
  }
  return handlers.get(name);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const handler = await loadHandler(url.pathname.slice(5));
      if (!handler) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"error":"not_found"}'); }
      const raw = await readBody(req);
      try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
      return await handler(req, res);
    }
    if (mock && url.pathname === '/mock/img') {
      const w = Number(url.searchParams.get('w')) || 1024, h = Number(url.searchParams.get('h')) || 1024, n = url.searchParams.get('n') || '1';
      const hue = (Number(n) * 67) % 360;
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*' });
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 45%)"/><stop offset="1" stop-color="hsl(${(hue + 80) % 360} 70% 30%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="50%" fill="#fff" font-size="${Math.round(w / 12)}" text-anchor="middle" font-family="sans-serif">MOCK ${n} (${w}x${h})</text></svg>`);
    }
    if (mock && url.pathname === '/mock/video') { res.writeHead(404); return res.end('mock video not available'); }

    let file = normalize(decodeURIComponent(url.pathname));
    if (file.endsWith(sep) || file === '.') file = join(file, 'index.html');
    const full = join(root, file);
    if (!full.startsWith(root) || /[\\/](\.git|dev|node_modules)[\\/]/.test(full)) { res.writeHead(403); return res.end('forbidden'); }
    const data = await readFile(full);
    res.writeHead(200, { 'content-type': TYPES[extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'EISDIR') { res.writeHead(404); return res.end('not found'); }
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end('server error');
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}/  ${mock ? '(mock: fal/redis 偽サーバー, ACCESS_CODE=' + process.env.ACCESS_CODE + ')' : ''}`));
