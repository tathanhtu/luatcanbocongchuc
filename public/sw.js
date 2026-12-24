// Bộ nhớ đệm: app mở tức thì ở lần sau, hình và phông chữ không tải lại. API luôn đi thẳng lên máy chủ.
const V = 'hl600-v1';
const SHELL = ['/', '/app.css', '/app.js', '/staff.js', '/icon.svg', '/manifest.webmanifest',
  '/fonts/be-vietnam-pro-latin-400-normal.woff2', '/fonts/be-vietnam-pro-vietnamese-400-normal.woff2', '/fonts/be-vietnam-pro-latin-800-normal.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Hình câu hỏi, phông chữ: dùng bản đã lưu, chỉ tải khi chưa có
  if (url.pathname.startsWith('/img/') || url.pathname.startsWith('/fonts/')) {
    e.respondWith(caches.open(V).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  // Khung app: trả bản đã lưu ngay, đồng thời cập nhật bản mới cho lần mở sau
  const key = req.mode === 'navigate' ? '/' : req;
  e.respondWith(caches.open(V).then(async (c) => {
    const hit = await c.match(key);
    const net = fetch(req).then((res) => { if (res.ok) c.put(key, res.clone()); return res; }).catch(() => hit);
    if (hit) { e.waitUntil(net); return hit; }
    return net;
  }));
});
