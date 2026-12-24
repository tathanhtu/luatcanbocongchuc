// Máy chủ phát triển cục bộ: phục vụ public/ và /api/* với Postgres chạy trong tiến trình (PGlite).
// Chạy: NODE_PATH=<thư mục có @electric-sql/pglite> node dev/server.js
// Biến môi trường: PORT (mặc định 3000), ADMIN_EMAIL, AI_MOCK=1 (giả lập AI khi kiểm thử)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { useDriver } from '../lib/db.js';

process.env.NODE_ENV = 'development';
const require = createRequire(join(process.env.PGLITE_DIR || process.cwd(), 'x.js'));
const { PGlite } = await import(require.resolve('@electric-sql/pglite'));
const pg = new PGlite(process.env.PGDATA || undefined);
useDriver({
  query: async (t, p) => (await pg.query(t, p)).rows,
  tx: async (list) => pg.transaction(async (trx) => { for (const [t, p] of list) await trx.query(t, p || []); })
});

const { default: api } = await import('../api/index.js');
const ROOT = join(process.cwd(), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) {
    let body = '';
    for await (const c of req) body += c;
    try { req.body = body ? JSON.parse(body) : undefined; } catch { req.body = undefined; }
    return api(req, res);
  }
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const f = normalize(join(ROOT, p));
  if (!f.startsWith(ROOT)) { res.statusCode = 403; return res.end(); }
  try {
    const s = await stat(f);
    if (!s.isFile()) throw 0;
    res.setHeader('Content-Type', TYPES[extname(f)] || 'application/octet-stream');
    // Giống vercel.json: phông chữ lưu lâu, hình 7 ngày, khung app 5 phút, sw.js không lưu
    res.setHeader('Cache-Control', p.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : p.startsWith('/img/') ? 'public, max-age=604800' : p === '/sw.js' || p === '/index.html' ? 'no-cache' : 'public, max-age=300');
    res.end(await readFile(f));
  } catch {
    res.statusCode = 404; res.end('Not found');
  }
});
server.listen(Number(process.env.PORT || 3000), () => console.log('dev server on', process.env.PORT || 3000));
