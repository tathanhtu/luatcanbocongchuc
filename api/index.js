// Điểm vào duy nhất của API: /api/* được chuyển về đây (xem vercel.json)
import { ensureSchema } from '../lib/schema.js';
import { ROUTES } from '../lib/routes.js';
import { HttpError } from '../lib/util.js';

const compiled = ROUTES.map(([method, path, fn]) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  return { method, re, keys, fn };
});

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  let path = url.searchParams.get('__p');
  path = '/' + (path != null ? path : url.pathname.replace(/^\/api\/?/, '')).replace(/^\/+/, '');
  req.query = req.query || Object.fromEntries(url.searchParams);
  const method = req.method === 'HEAD' ? 'GET' : req.method;

  // Chống CSRF: yêu cầu thay đổi dữ liệu phải đến từ chính trang web này và gửi JSON
  if (method !== 'GET') {
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (origin && (() => { try { return new URL(origin).host !== host; } catch { return true; } })()) {
      return send(res, 403, { error: 'Yêu cầu không hợp lệ (nguồn gửi khác trang web)' });
    }
    if (!String(req.headers['content-type'] || '').includes('application/json')) {
      return send(res, 415, { error: 'Yêu cầu phải gửi dạng JSON' });
    }
  }

  let match = null, params = {}, allowed = false;
  for (const r of compiled) {
    const m = path.match(r.re);
    if (!m) continue;
    allowed = true;
    if (r.method !== method) continue;
    match = r;
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    break;
  }
  if (!match) return send(res, allowed ? 405 : 404, { error: allowed ? 'Phương thức không được hỗ trợ' : 'Không tìm thấy API' });

  try {
    await ensureSchema();
    const out = await match.fn(req, params, res);
    send(res, 200, out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error('API error', path, e);
    send(res, 500, { error: 'Lỗi máy chủ, vui lòng thử lại' });
  }
}
