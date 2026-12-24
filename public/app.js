// HọcLái600 — giao diện học viên. Dữ liệu và chấm thi nằm trên máy chủ (/api).
export const CH = ['', 'Quy định chung và quy tắc giao thông đường bộ', 'Văn hóa giao thông, đạo đức người lái xe, PCCC và cứu hộ, cứu nạn', 'Kỹ thuật lái xe', 'Cấu tạo và sửa chữa', 'Báo hiệu đường bộ', 'Giải thế sa hình và kỹ năng xử lý tình huống giao thông'];
const GOAL = 20, SRS_GAP = [0, 1, 2, 4, 7, 15];
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = (d, time) => { if (!d) return '–'; const x = new Date(d); return x.toLocaleDateString('vi-VN') + (time ? ' ' + x.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''); };
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const dayNum = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };
const fmt = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

export let ME = null;
let INFO = { settings: {}, questions: 600, liet: 60, freeChapters: [1, 2] };
let Q = [], byId = {}, TOTAL = 600, S = blank(), view = null, timerId = null;
const AICACHE = {};

function blank() { return { done: {}, exams: [], xp: 0, best: {}, badges: {}, streak: 0, lastDay: '', srs: {}, days: {}, daily: {}, goalHit: {}, sound: true, ts: 0 }; }
const isPremium = () => !!(ME && ME.premium);
const unlockedCh = (c) => isPremium() || (INFO.freeChapters || []).includes(c);

// ---------- gọi máy chủ ----------
export async function api(path, { method = 'GET', body } = {}) {
  if (method !== 'GET' && body === undefined) body = {};
  let r;
  try {
    r = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    const e = new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'); e.status = 0; throw e;
  }
  let j = {};
  try { j = await r.json(); } catch {}
  if (!r.ok) {
    const e = new Error(j.error || 'Lỗi ' + r.status); e.status = r.status;
    if (r.status === 401 && ME && !path.startsWith('/auth/')) sessionLost();
    throw e;
  }
  return j;
}
function sessionLost() {
  try { localStorage.removeItem(QKEY); } catch {}
  ME = null; Q = []; S = blank(); view = null; stopTimer();
  toast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại', true);
  location.hash = '#/dangnhap'; route();
}

// ---------- lưu tiến độ: máy này + đồng bộ tài khoản ----------
const LKEY = () => 'hl600-u' + (ME ? ME.id : 0);
let pushT = null, pushing = false, dirty = false;
function save() {
  S.ts = Date.now();
  try { localStorage.setItem(LKEY(), JSON.stringify(S)); } catch {}
  dirty = true; clearTimeout(pushT); pushT = setTimeout(pushState, 2500);
}
async function pushState(keepalive) {
  if (!ME || !dirty) return;
  if (keepalive) {
    try { fetch('/api/state', { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: S }) }); dirty = false; } catch {}
    return;
  }
  if (pushing) { clearTimeout(pushT); pushT = setTimeout(pushState, 2000); return; }
  pushing = true; dirty = false;
  try { await api('/state', { method: 'PUT', body: { state: S } }); } catch (e) { if (e.status !== 401) dirty = true; }
  pushing = false;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pushState(true); });

// Bộ đề được giữ trên máy theo mã phiên bản; máy chủ chỉ gửi lại khi đề thay đổi hoặc đổi gói
const QKEY = 'hl600-q';
let BOOT = null;
function setQ(list, total) { Q = list || []; TOTAL = total || 600; byId = {}; for (const q of Q) byId[q.id] = q; }
function qCache() { try { return JSON.parse(localStorage.getItem(QKEY)); } catch { return null; } }
function saveQCache(qv, list) { try { localStorage.setItem(QKEY, JSON.stringify({ qv, list })); } catch {} }
async function bootFetch() {
  const c = qCache();
  let m = await api('/boot' + (c && c.qv && c.list ? '?qv=' + encodeURIComponent(c.qv) : ''));
  if (m.user && !m.qlist && !(c && c.list)) m = await api('/boot');
  ME = m.user; INFO = m;
  if (ME) {
    if (m.qlist) saveQCache(m.qv, m.qlist);
    setQ(m.qlist || c.list, m.total);
    BOOT = { state: m.state };
  } else { Q = []; BOOT = null; }
}
async function loadQuestions() {
  const qs = await api('/questions');
  setQ(qs.questions, qs.total); saveQCache(qs.qv, qs.questions);
  if (ME) ME.premium = qs.premium;
}
async function loadData() {
  if (!BOOT) await bootFetch();
  const st = BOOT || { state: null }; BOOT = null;
  let local = null;
  try { local = JSON.parse(localStorage.getItem(LKEY())); } catch {}
  const server = st.state;
  let chosen = server;
  if (local && local.done && (!server || (local.ts || 0) > (server.ts || 0))) chosen = local;
  if (!chosen) {
    try {
      const old = JSON.parse(localStorage.getItem('laixe-b-v1'));
      if (old && old.done && Object.keys(old.done).length) { chosen = old; setTimeout(() => toast('Đã chuyển tiến độ ôn tập cũ trên máy này vào tài khoản'), 600); }
    } catch {}
  }
  S = Object.assign(blank(), chosen || {});
  if (chosen && chosen !== server) save();
}
async function refreshMe() {
  const m = await api('/me');
  ME = m.user; INFO = m;
}

// ---------- tiện ích giao diện ----------
export function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 3600 : 2400);
}
// modal({title, html, ok, okClass, cancel, onOk(card) -> false để giữ mở, wide})
export function modal({ title, html = '', ok = 'Đồng ý', okClass = 'p', cancel = 'Hủy', onOk, wide, noOk }) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card${wide ? ' wide' : ''}" role="dialog" aria-modal="true"><p class="qt">${esc(title)}</p><div class="mb">${html}</div>
   <p class="err" data-err></p><div class="nav"><span class="sp"></span>${cancel ? `<button class="btn" data-x>${esc(cancel)}</button>` : ''}${noOk ? '' : `<button class="btn ${okClass}" data-ok>${esc(ok)}</button>`}</div></div>`;
  document.body.appendChild(m);
  const card = m.firstElementChild, close = () => { m.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const x = $('[data-x]', m); if (x) x.onclick = close;
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  const okB = $('[data-ok]', m);
  if (okB) okB.onclick = async () => {
    if (!onOk) return close();
    okB.disabled = true; $('[data-err]', m).textContent = '';
    try { const keep = await onOk(card); if (keep !== false) close(); } catch (e) { $('[data-err]', m).textContent = e.message; }
    okB.disabled = false;
  };
  const f = $('input,select,textarea', card) || okB; if (f) f.focus();
  return { el: m, card, close };
}
export function setErr(card, msg) { const e = $('[data-err]', card); if (e) e.textContent = msg; }
function setPage(kind) {
  const full = kind === 'landing' || kind === 'auth';
  $('#shell').classList.toggle('guest', !ME || full);
  $('#top').hidden = full;
  $('#app').className = full ? '' : 'wrap';
  window.scrollTo(0, 0);
}
export function header(title, sub, back) {
  $('#top').innerHTML = `<div class="in">${back ? `<button class="back" id="bk">← Quay lại</button>` : ''}<h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
  if (back) $('#bk').onclick = () => confirmLeave(() => (typeof back === 'function' ? back() : route()));
}
const stopTimer = () => { if (timerId) { clearInterval(timerId); timerId = null; } };
function confirmLeave(fn) {
  if (view && view.type === 'exam' && !view.submitted) { modal({ title: 'Thoát bài thi thử?', html: '<p>Bài đang làm sẽ không được chấm.</p>', ok: 'Thoát', okClass: 'r', cancel: 'Ở lại', onOk: () => { stopTimer(); view = null; fn(); } }); return false; }
  if (view && view.type === 'game' && !view.over) { modal({ title: 'Dừng trò chơi?', html: '<p>Lượt chơi này sẽ không được tính kỷ lục.</p>', ok: 'Dừng', okClass: 'r', cancel: 'Ở lại', onOk: () => { view.over = true; stopTimer(); view = null; fn(); } }); return false; }
  stopTimer(); view = null; fn(); return true;
}

// ---------- biểu tượng ----------
const I = {
  learn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 5l9 5-9 5-9-5z"/><path d="M7 12.5V17c3 2 7 2 10 0v-4.5"/></svg>',
  exam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  game: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v4M5 13h4"/><circle cx="16" cy="12" r="1" fill="currentColor"/><circle cx="18" cy="14.5" r="1" fill="currentColor"/></svg>',
  rank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  class: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.5 0 4 1.5 4.5 4"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  ai: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>'
};
const NAV = [['', 'Học', 'learn'], ['thi', 'Thi thử', 'exam'], ['choi', 'Trò chơi', 'game'], ['xephang', 'Xếp hạng', 'rank'], ['taikhoan', 'Tài khoản', 'user']];
function curRoute() { return (location.hash.replace(/^#\/?/, '').split('/')[0] || ''); }
function renderNav() {
  if (!ME) { $('#side').innerHTML = ''; $('#tabbar').innerHTML = ''; return; }
  const items = NAV.slice();
  if (ME.role === 'teacher' || ME.role === 'admin') items.push(['giaovien', 'Lớp học', 'class']);
  if (ME.role === 'admin') items.push(['quantri', 'Quản trị', 'admin']);
  const r = curRoute(), brand = esc(INFO.settings.brand_name || 'HọcLái600');
  $('#side').innerHTML = `<div class="brand"><img src="icon.svg" alt="">${brand}</div>` +
    items.map(([k, t, ic]) => `<button class="nv${r === k ? ' on' : ''}" data-nav="${k}">${I[ic]}<span>${t}</span></button>`).join('') +
    `<div class="who"><b>${esc(ME.name)}</b><span>${ME.guest ? 'Chưa lưu tài khoản' : esc(ME.email)}</span><div style="margin-top:6px"><span class="plan${ME.premium ? ' pro' : ''}">${ME.premium ? 'Premium' : 'Miễn phí'}</span></div></div>`;
  $('#tabbar').innerHTML = NAV.map(([k, t, ic]) => `<button class="${r === k ? 'on' : ''}" data-nav="${k}" aria-label="${t}">${I[ic]}<span>${t}</span></button>`).join('');
  $$('[data-nav]').forEach((b) => (b.onclick = () => go(b.dataset.nav)));
}
export function go(k) { confirmLeave(() => { const h = '#/' + k; if (location.hash === h || (!k && (location.hash === '' || location.hash === '#/'))) route(); else location.hash = h; }); }

// ---------- âm thanh, pháo giấy ----------
let AC = null;
function tone(f, t0, dur, type, vol) { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); const o = AC.createOscillator(), g = AC.createGain(); o.type = type || 'sine'; o.frequency.value = f; g.gain.setValueAtTime(vol || 0.12, AC.currentTime + t0); g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + t0 + dur); o.connect(g); g.connect(AC.destination); o.start(AC.currentTime + t0); o.stop(AC.currentTime + t0 + dur + 0.02); } catch {} }
const sfx = {
  ok: () => { if (!S.sound) return; tone(660, 0, 0.12, 'triangle'); tone(990, 0.09, 0.16, 'triangle'); },
  no: () => { if (!S.sound) return; tone(180, 0, 0.22, 'sawtooth', 0.08); try { navigator.vibrate && navigator.vibrate(90); } catch {} },
  win: () => { if (!S.sound) return; [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.22, 'triangle')); }
};
function confetti() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas'); c.id = 'fx'; document.body.appendChild(c);
  const W = (c.width = innerWidth), H = (c.height = innerHeight), x = c.getContext('2d'), cols = ['#1559b5', '#ffd200', '#d7261e', '#178a46', '#ffffff'];
  const P = Array.from({ length: 140 }, () => ({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 11 - 3, r: Math.random() * 6 + 4, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  (function fr(t) { x.clearRect(0, 0, W, H); for (const p of P) { p.vy += 0.32; p.x += p.vx; p.y += p.vy; p.a += p.va; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); } if (t - t0 < 1800) requestAnimationFrame(fr); else c.remove(); })(t0);
}

// ---------- cấp độ, huy hiệu, ghi nhận ----------
const RANKS = [[0, 'Học viên'], [300, 'Tập lái'], [800, 'Lái xe mới'], [1600, 'Lái xe vững tay'], [3000, 'Lái xe an toàn'], [5000, 'Tài xế 5 sao']];
const rankOf = (xp) => { let i = 0; while (i < RANKS.length - 1 && xp >= RANKS[i + 1][0]) i++; return i; };
const dayStr = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
function addXP(n) {
  if (n <= 0) return; const before = rankOf(S.xp); S.xp += n;
  const today = dayStr(new Date()), y = new Date(); y.setDate(y.getDate() - 1);
  if (S.lastDay !== today) { S.streak = S.lastDay === dayStr(y) ? S.streak + 1 : 1; S.lastDay = today; }
  save(); const after = rankOf(S.xp); if (after > before) { toast('Lên cấp: ' + RANKS[after][1] + '!'); sfx.win(); confetti(); }
}
function record(id, ok) {
  const d = S.done[id] || { ok: false, w: 0, n: 0 }; d.n++; d.ok = ok; if (!ok) d.w++; S.done[id] = d;
  const s = S.srs[id] || { b: 0, d: 0 }, t = dayNum();
  if (ok) { s.b = Math.min(s.b + 1, 5); s.d = t + SRS_GAP[s.b]; } else { s.b = 1; s.d = t; }
  S.srs[id] = s;
  const k = String(t); S.days[k] = (S.days[k] || 0) + 1; save();
  if (S.days[k] >= GOAL && !S.goalHit[k]) { S.goalHit[k] = 1; save(); setTimeout(() => { toast('Hoàn thành mục tiêu hôm nay: ' + GOAL + ' câu!'); sfx.win(); confetti(); }, 400); }
}
const chList = (c) => Q.filter((q) => q.ch === c);
const chMastery = (c) => { const l = chList(c); if (!l.length) return 0; return l.filter((q) => S.done[q.id] && S.done[q.id].ok).length / l.length; };
const chStars = (c) => { const m = chMastery(c); return m >= 0.9 ? 3 : m >= 0.6 ? 2 : m >= 0.3 ? 1 : 0; };
const BADGES = [
  ['liet', 'Không sợ điểm liệt', 'Trả lời đúng cả 60 câu điểm liệt', () => { const L = Q.filter((q) => q.liet); return L.length > 0 && L.every((q) => S.done[q.id] && S.done[q.id].ok); }],
  ['exam', 'Đỗ thi thử', 'Đạt một đề thi thử', () => S.exams.some((e) => e.pass)],
  ['exam5', 'Đỗ 5 lần', 'Đạt 5 đề thi thử', () => S.exams.filter((e) => e.pass).length >= 5],
  ['race', 'Tay đua', 'Đường đua 60 giây: đúng từ 15 câu', () => (S.best.race || 0) >= 15],
  ['surv', 'Sống sót', 'Sinh tồn: vượt qua cả 60 câu điểm liệt', () => !!S.best.survWin],
  ['sign', 'Mắt đọc biển', 'Thử thách biển báo: đúng 15/15', () => (S.best.sign || 0) >= 15],
  ['combo', 'Combo 10', 'Đúng liên tiếp 10 câu trong trò chơi', () => (S.best.combo || 0) >= 10],
  ['all', 'Học hết 600', 'Đã làm qua cả 600 câu', () => Object.keys(S.done).length >= 600],
  ['streak', 'Chăm chỉ 7 ngày', 'Học 7 ngày liên tiếp', () => S.streak >= 7],
  ['goal', 'Đều đặn', 'Hoàn thành mục tiêu 20 câu trong một ngày', () => Object.keys(S.goalHit).length >= 1],
  ['daily7', 'Đề của ngày ×7', 'Làm Đề của ngày 7 lần', () => Object.keys(S.daily).length >= 7],
  ['tf', 'Phản xạ nhanh', 'Đúng hay Sai: đúng từ 20 câu', () => (S.best.tf || 0) >= 20],
  ['star', 'Ba sao', 'Đạt 3 sao ở một chặng', () => [1, 2, 3, 4, 5, 6].some((c) => chStars(c) >= 3)]
];
function checkBadges() { for (const [k, name, , f] of BADGES) { if (!S.badges[k] && f()) { S.badges[k] = 1; save(); toast('Huy hiệu mới: ' + name); sfx.win(); } } }
function readiness() {
  const ids = Object.keys(S.done), ok = ids.filter((k) => S.done[k].ok).length;
  const cover = Math.min(ids.length / TOTAL, 1), acc = ids.length ? ok / ids.length : 0;
  const L = Q.filter((q) => q.liet), liet = L.length ? L.filter((q) => S.done[q.id] && S.done[q.id].ok).length / L.length : 0;
  const last = S.exams.slice(-3), ex = last.length ? last.filter((e) => e.pass).length / last.length : 0;
  return Math.round((cover * 0.3 + acc * cover * 0.3 + liet * 0.25 + ex * 0.15) * 100);
}
const stat = (list) => { let done = 0, ok = 0; for (const q of list) { const d = S.done[q.id]; if (d) { done++; if (d.ok) ok++; } } return { done, ok, n: list.length }; };
const wrongList = () => Q.filter((q) => S.done[q.id] && !S.done[q.id].ok);
function smartQueue() {
  const t = dayNum();
  const due = Q.filter((q) => S.srs[q.id] && S.srs[q.id].d <= t).sort((a, b) => S.srs[a.id].b - S.srs[b.id].b);
  const fresh = Q.filter((q) => !S.done[q.id]).sort((a, b) => (b.liet - a.liet) || (a.id - b.id));
  return { due: due.length, list: due.concat(fresh).slice(0, 20) };
}
const prefetch = (q) => { for (const f of (q && q.img) || []) { const i = new Image(); i.src = 'img/' + encodeURIComponent(f); } };
const imgs = (q) => (q.img || []).map((f) => `<img class="qimg" loading="lazy" src="img/${encodeURIComponent(f)}" alt="Hình minh họa câu ${q.id}">`).join('');

// ---------- gia sư AI ----------
const aiBtn = (qid) => `<div class="aiw" data-aiw="${qid}"><button class="btn sm aibtn" data-ai="${qid}">${I.ai.replace('<svg', '<svg width="18" height="18"')} Hỏi gia sư AI vì sao</button></div>`;
function aiHtml(r) {
  const text = esc(r.text).replace(/(Mẹo nhớ:)/g, '<b>$1</b>').replace(/\n+/g, '</p><p>');
  return `<div class="ai"><div class="h">${I.ai}Gia sư AI giải thích</div><p>${text}</p><small>${r.status === 'approved' ? 'Lời giải đã được kiểm duyệt.' : 'Lời giải do AI soạn dựa trên đáp án chính thức; đáp án của bộ đề luôn là căn cứ cuối cùng.'}</small></div>`;
}
function bindAI(root = document) {
  $$('[data-ai]', root).forEach((b) => (b.onclick = async () => {
    const qid = +b.dataset.ai, w = b.closest('[data-aiw]');
    if (!isPremium()) { upsell('Gia sư AI giải thích từng câu, mô tả hình và đưa mẹo nhớ — có trong gói Premium.'); return; }
    if (AICACHE[qid]) { w.innerHTML = aiHtml(AICACHE[qid]); return; }
    b.disabled = true; b.textContent = 'Gia sư đang soạn lời giải…';
    try { const r = await api('/ai/explain', { method: 'POST', body: { qid } }); AICACHE[qid] = r; w.innerHTML = aiHtml(r); }
    catch (e) { b.disabled = false; b.textContent = 'Thử hỏi lại gia sư AI'; toast(e.message, true); }
  }));
}

// ---------- nâng cấp Premium (mã kích hoạt) ----------
export async function upsell(reason) {
  try { await refreshMe(); } catch {}
  if (!ME) return route();
  const s = INFO.settings || {};
  if (ME.guest) return claimModal(() => upsell(reason), `${reason ? reason + ' ' : ''}Mở trọn bộ chỉ ${priceShort()}. Trước tiên hãy lưu tài khoản để gói Premium gắn với bạn, không bị mất.`);
  modal({
    title: 'Nâng cấp Premium', ok: 'Kích hoạt', cancel: 'Để sau',
    html: `${reason ? `<p>${esc(reason)}</p>` : ''}
     <ul style="margin:8px 0 12px;padding-left:20px"><li>Đủ 600 câu, 6 chương, 318 hình sa hình và biển báo</li><li>Thi thử không giới hạn, chấm như thật</li><li>Gia sư AI giải thích từng câu</li><li>Mở khóa trò Thử thách biển báo</li></ul>
     ${s.price_text ? `<div class="qa pre">${esc(s.price_text)}</div>` : ''}
     ${s.contact_text ? `<p class="pre muted" style="font-size:14px">${esc(s.contact_text)}</p>` : '<p class="muted" style="font-size:14px">Liên hệ trung tâm đào tạo hoặc quản trị viên để nhận mã kích hoạt.</p>'}
     <label class="fld"><span>Đã có mã kích hoạt? Nhập vào đây</span><input class="inp code" id="rc" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters"></label>`,
    onOk: async (card) => {
      const code = $('#rc', card).value.trim();
      if (!code) throw new Error('Vui lòng nhập mã kích hoạt');
      const r = await api('/me/redeem', { method: 'POST', body: { code } });
      await refreshMe(); await loadQuestions();
      toast(`Đã kích hoạt Premium ${r.days} ngày!`); sfx.win(); confetti(); route();
    }
  });
}

// ---------- định tuyến ----------
let lastHash = location.hash;
export async function route() {
  const r = curRoute();
  if (view && ((view.type === 'exam' && !view.submitted) || (view.type === 'game' && !view.over))) {
    const target = location.hash;
    history.replaceState(null, '', lastHash || '#/');
    confirmLeave(() => { lastHash = target; history.replaceState(null, '', target); route(); });
    return;
  }
  lastHash = location.hash; stopTimer(); view = null;
  if (!ME) {
    renderNav();
    if (r === 'dangnhap') return authPage('login');
    if (r === 'dangky') return authPage('register');
    return landing();
  }
  if (r === 'dangnhap' || r === 'dangky') { history.replaceState(null, '', '#/'); }
  if (!Q.length || BOOT) {
    setPage('app'); header('Đang tải bộ câu hỏi…', ''); $('#app').innerHTML = '<div class="boot"><div class="spin"></div></div>';
    try { await loadData(); } catch (e) { $('#app').innerHTML = `<div class="card"><p class="qt">Không tải được dữ liệu</p><p>${esc(e.message)}</p><button class="btn p" id="rt">Thử lại</button></div>`; $('#rt').onclick = route; return; }
  }
  setPage('app'); renderNav();
  const k = curRoute();
  if (k === 'thi') return examHub();
  if (k === 'choi') return gamesHub();
  if (k === 'xephang') return leaderboard();
  if (k === 'taikhoan') return account();
  if (k === 'giaovien' && (ME.role === 'teacher' || ME.role === 'admin')) return (await import('./staff.js')).teacher();
  if (k === 'quantri' && ME.role === 'admin') return (await import('./staff.js')).admin();
  return home();
}
window.addEventListener('hashchange', route);

// Giá ngắn gọn lấy từ bảng giá trong cài đặt (vd "99.000đ")
function priceShort() {
  const t = (INFO.settings && INFO.settings.price_text) || '';
  const m = t.match(/\d{1,3}(?:[.,]\d{3})+\s*(?:đ|₫|vnđ|VNĐ)|\d+\s*k\b/i);
  return m ? m[0].replace(/\s+/g, '') : 'Premium';
}
async function tryGuest(btn) {
  if (btn) btn.disabled = true;
  try {
    const r = await api('/auth/guest', { method: 'POST' });
    ME = r.user; Q = []; S = blank();
    await bootFetch();
    history.replaceState(null, '', '#/'); route();
    setTimeout(() => toast('Chào bạn! Học thử ngay, không cần đăng ký'), 400);
  } catch (e) { if (btn) btn.disabled = false; toast(e.message, true); }
}
// Khách lưu tài khoản để giữ tiến độ (sau đó mới mua Premium / vào lớp)
function claimModal(after, reason) {
  modal({
    title: 'Lưu tài khoản của bạn', ok: 'Lưu tài khoản',
    html: `<p class="muted" style="margin-top:-4px">${esc(reason || 'Giữ nguyên toàn bộ tiến độ đang học, đăng nhập lại được trên mọi máy.')}</p>
      <label class="fld"><span>Họ và tên</span><input class="inp" id="cn" autocomplete="name" maxlength="60"></label>
      <label class="fld"><span>Email</span><input class="inp" id="ce2" type="email" autocomplete="email" maxlength="190"></label>
      <label class="fld"><span>Mật khẩu</span><input class="inp" id="cp" type="password" autocomplete="new-password" maxlength="128"><small>Ít nhất 8 ký tự, gồm cả chữ và số.</small></label>`,
    onOk: async (c) => {
      await pushState();
      await api('/me/claim', { method: 'POST', body: { name: $('#cn', c).value.trim(), email: $('#ce2', c).value.trim(), password: $('#cp', c).value } });
      await refreshMe(); renderNav(); toast('Đã lưu tài khoản!');
      if (after) setTimeout(after, 300); else route();
    }
  });
}

// ---------- trang giới thiệu ----------
function landing() {
  setPage('landing');
  const s = INFO.settings || {}, brand = esc(s.brand_name || 'HọcLái600');
  const f = (bg, ic, t, d) => `<div class="card"><div class="ic" style="background:${bg}">${ic}</div><b>${t}</b><p>${d}</p></div>`;
  $('#app').innerHTML = `
  <section class="land"><div class="in">
   <div class="lnav"><div class="brand"><img src="icon.svg" alt="">${brand}</div><span class="sp"></span>
    <a class="btn sm ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" href="#/dangnhap">Đăng nhập</a><button class="btn sm y" data-try>Học thử</button></div>
   <div class="lhero">
    <div><h1>Đậu lý thuyết lái xe hạng B <em>ngay lần đầu</em></h1>
     <p>Ôn đủ ${INFO.questions || 600} câu hỏi sát hạch theo bộ đề hiện hành, thi thử chấm như thật, chơi mà nhớ, và có gia sư AI giải thích từng câu bạn làm sai.</p>
     <div class="nav"><button class="btn y" data-try>Học thử ngay · không cần đăng ký</button><button class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" id="seeprice">Trọn bộ ${esc(priceShort())}</button></div>
     <p style="font-size:14px;opacity:.85;margin:10px 0 0">Bấm một chạm là học: ôn 60 câu điểm liệt, chương 1–2 và ${esc(s.free_exams_per_day || '2')} đề thi thử miễn phí mỗi ngày.</p>
     <div class="trust"><div><b>${INFO.questions || 600}</b>câu hỏi chính thức</div><div><b>${INFO.liet || 60}</b>câu điểm liệt</div><div><b>30 câu · 20 phút</b>đề thi thử chuẩn hạng B</div></div></div>
    <div class="phone" aria-hidden="true"><div class="scr">
     <div class="meta"><span class="chip">Câu 19</span><span class="chip l">Điểm liệt</span></div>
     <p class="qt">Hành vi nào dưới đây bị nghiêm cấm?</p>
     <div class="opt"><span class="n">1</span><span>Sử dụng xe đạp đi trên các tuyến quốc lộ.</span></div>
     <div class="opt ok"><span class="n">2</span><span>Rải vật sắc nhọn, đổ chất gây trơn trượt trên đường bộ.</span></div>
     <div class="opt"><span class="n">3</span><span>Cả hai ý trên.</span></div>
     <div class="ai"><div class="h">${I.ai}Gia sư AI giải thích</div><small>Vì sao ý 2 đúng, vì sao ý khác sai, kèm mẹo nhớ nhanh.</small></div>
    </div></div>
   </div></div></section>
  <section class="sec"><div class="in"><h2>Mọi thứ để thi đậu, trong một ứng dụng</h2><p class="lead">Thiết kế cho người bận rộn: mỗi ngày 15 phút, ứng dụng tự biết bạn cần ôn câu nào.</p>
   <div class="feat">
    ${f('#e8effb', '<svg viewBox="0 0 24 24" fill="none" stroke="#1559b5" stroke-width="2"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/><path d="M12 8v4l3 2"/></svg>', 'Ôn thông minh', 'Câu sai quay lại đúng lúc sắp quên (sau 1, 2, 4, 7, 15 ngày). Câu điểm liệt được ưu tiên.')}
    ${f('#fff6cc', '<svg viewBox="0 0 24 24" fill="none" stroke="#8a6d00" stroke-width="2"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>', 'Thi thử chấm như thật', 'Đề 30 câu đúng cấu trúc hạng B, có câu điểm liệt, đồng hồ 20 phút, chấm trên máy chủ.')}
    ${f('#f1ebff', I.ai.replace('stroke="currentColor"', 'stroke="#6b3fd1"'), 'Gia sư AI', 'Giải thích vì sao đúng, vì sao sai, mô tả hình sa hình và biển báo, kèm mẹo nhớ.')}
    ${f('#fdeceb', '<svg viewBox="0 0 24 24" fill="none" stroke="#d7261e" stroke-width="2"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v4M5 13h4"/></svg>', 'Vừa học vừa chơi', 'Đường đua 60 giây, Sinh tồn điểm liệt, Thử thách biển báo, Đúng hay Sai, Đề của ngày.')}
    ${f('#e6f5ec', '<svg viewBox="0 0 24 24" fill="none" stroke="#178a46" stroke-width="2"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/></svg>', 'Cấp độ, huy hiệu, xếp hạng', 'XP, chuỗi ngày học, 13 huy hiệu và bảng xếp hạng cả nước hoặc trong lớp.')}
    ${f('#e8effb', '<svg viewBox="0 0 24 24" fill="none" stroke="#1559b5" stroke-width="2"><rect x="3" y="4" width="13" height="10" rx="2"/><rect x="14" y="9" width="7" height="11" rx="1.5"/></svg>', 'Học trên mọi thiết bị', 'Tiến độ lưu theo tài khoản: học trên điện thoại, thi tiếp trên máy tính.')}
   </div></div></section>
  <section class="sec" style="background:var(--card)"><div class="in"><h2>Dành cho trung tâm đào tạo lái xe</h2><p class="lead">Tạo lớp, phát mã kích hoạt cho học viên, theo dõi ai đã sẵn sàng đi thi.</p>
   <div class="steps"><div class="card"><b>Tạo lớp, chia mã lớp</b><p class="muted">Học viên nhập mã 6 ký tự để vào lớp của bạn.</p></div>
    <div class="card"><b>Phát mã Premium</b><p class="muted">Tạo lô mã theo hạn mức, xuất danh sách để in hoặc gửi Zalo.</p></div>
    <div class="card"><b>Theo dõi mức sẵn sàng</b><p class="muted">Xem số câu đã làm, câu điểm liệt, điểm thi thử của từng học viên.</p></div></div></div></section>
  <section class="sec" id="gia"><div class="in"><h2>Chọn gói phù hợp</h2><p class="lead">Bắt đầu miễn phí, nâng cấp khi bạn muốn ôn trọn bộ.</p>
   <div class="price">
    <div class="card"><h3>Miễn phí</h3><p class="muted">Làm quen và ôn câu điểm liệt</p>
     <ul><li>Chương 1, 2 và đủ ${INFO.liet || 60} câu điểm liệt</li><li>${esc(s.free_exams_per_day || '1')} đề thi thử mỗi ngày</li><li>Trò chơi, Đề của ngày, xếp hạng</li><li class="no">Chương 3–6 (sa hình, biển báo…)</li><li class="no">Gia sư AI</li></ul>
     <button class="btn w" data-try>Học thử ngay</button></div>
    <div class="card pro"><h3>Premium</h3><p style="font-size:30px;font-weight:800;margin:2px 0">${esc(priceShort())}</p><p class="muted">Ôn trọn bộ, thi không giới hạn</p>
     <ul><li>Đủ ${INFO.questions || 600} câu, 6 chương, 318 hình</li><li>Thi thử không giới hạn</li><li>Gia sư AI giải thích từng câu</li><li>Mọi trò chơi và huy hiệu</li></ul>
     ${s.price_text ? `<div class="qa pre">${esc(s.price_text)}</div>` : ''}
     <p class="muted pre" style="font-size:14px">${s.contact_text ? esc(s.contact_text) : 'Kích hoạt bằng mã do trung tâm đào tạo hoặc quản trị viên cấp.'}</p>
     <button class="btn y w" data-try>Học thử trước, mua sau</button></div>
   </div></div></section>
  <footer class="foot">Bộ câu hỏi: 600 câu hỏi dùng cho sát hạch lái xe cơ giới đường bộ ban hành kèm Công văn 2262/CSGT-P5 ngày 07/5/2025 (áp dụng từ 01/6/2025).<br>© ${new Date().getFullYear()} ${brand}</footer>`;
  $('#seeprice').onclick = () => $('#gia').scrollIntoView({ behavior: 'smooth' });
  $$('[data-try]').forEach((b) => (b.onclick = () => tryGuest(b)));
}

// ---------- đăng nhập / đăng ký ----------
function authPage(kind) {
  setPage('auth');
  const reg = kind === 'register', s = INFO.settings || {};
  $('#app').innerHTML = `<div class="auth"><form class="card" id="af" novalidate>
   <a class="brand" href="#/" style="text-decoration:none"><img src="icon.svg" alt="">${esc(s.brand_name || 'HọcLái600')}</a>
   <h1>${reg ? 'Tạo tài khoản miễn phí' : 'Đăng nhập'}</h1><p class="muted" style="margin:0 0 16px">${reg ? 'Tiến độ ôn tập được lưu theo tài khoản, học trên mọi thiết bị.' : 'Chào mừng bạn quay lại.'}</p>
   ${reg ? '<label class="fld"><span>Họ và tên</span><input class="inp" name="name" autocomplete="name" required maxlength="60"></label>' : ''}
   <label class="fld"><span>Email</span><input class="inp" name="email" type="email" autocomplete="email" required maxlength="190"></label>
   <label class="fld"><span>Mật khẩu</span><div class="pw"><input class="inp" name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required maxlength="128"><button type="button" id="eye">Hiện</button></div>${reg ? '<small>Ít nhất 8 ký tự, gồm cả chữ và số.</small>' : ''}</label>
   <p class="err" id="ae"></p>
   <button class="btn p w" id="as" type="submit">${reg ? 'Đăng ký' : 'Đăng nhập'}</button>
   <button type="button" class="btn ghost w" style="margin-top:10px" data-try>Học thử ngay, không cần đăng ký</button>
   <p style="text-align:center;margin:14px 0 0">${reg ? 'Đã có tài khoản? <a href="#/dangnhap">Đăng nhập</a>' : 'Chưa có tài khoản? <a href="#/dangky">Đăng ký miễn phí</a>'}</p>
   ${reg ? '' : `<p class="muted" style="font-size:13px;text-align:center;margin:10px 0 0">Quên mật khẩu? Liên hệ trung tâm hoặc quản trị viên để được cấp mật khẩu tạm.${s.contact_text ? '<br>' + esc(s.contact_text) : ''}</p>`}
  </form></div>`;
  const f = $('#af');
  $$('[data-try]').forEach((b) => (b.onclick = () => tryGuest(b)));
  $('#eye').onclick = () => { const p = f.password; p.type = p.type === 'password' ? 'text' : 'password'; $('#eye').textContent = p.type === 'password' ? 'Hiện' : 'Ẩn'; };
  f.onsubmit = async (e) => {
    e.preventDefault(); $('#ae').textContent = '';
    const body = { email: f.email.value.trim(), password: f.password.value };
    if (reg) body.name = f.name.value.trim();
    if (reg && body.name.length < 2) { $('#ae').textContent = 'Vui lòng nhập họ tên'; return; }
    if (!body.email || !body.password) { $('#ae').textContent = 'Vui lòng nhập email và mật khẩu'; return; }
    $('#as').disabled = true;
    try {
      const r = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body });
      ME = r.user; Q = []; S = blank();
      await bootFetch();
      toast(reg ? 'Tạo tài khoản thành công!' : 'Đăng nhập thành công');
      history.replaceState(null, '', '#/'); route();
    } catch (err) { $('#ae').textContent = err.message; $('#as').disabled = false; }
  };
  (f.name || f.email).focus();
}

// ---------- trang chủ học tập ----------
const STAR = (x, y, on) => `<path transform="translate(${x} ${y}) scale(.8)" d="M0-10 2.9-3.1 10-3.1 4.3 1.4 6.5 8.4 0 4.2-6.5 8.4-4.3 1.4-10-3.1-2.9-3.1z" fill="${on ? '#ffd200' : 'rgba(255,255,255,.28)'}"/>`;
const JPATH = 'M24 140 C110 140 110 52 200 52 S300 140 380 140 S470 52 560 52 S620 90 620 110';
function journeySVG() {
  return `<svg viewBox="0 0 640 186" role="img" aria-label="Hành trình 6 chặng ôn thi"><path id="jr" d="${JPATH}" fill="none" stroke="#2b3440" stroke-width="30" stroke-linecap="round"/><path d="${JPATH}" fill="none" stroke="#fff" stroke-width="2.5" stroke-dasharray="12 12" opacity=".75"/><path id="jdone" d="${JPATH}" fill="none" stroke="#ffd200" stroke-width="6" stroke-linecap="round" opacity=".9"/><g id="jst"></g>
   <g id="jcar"><rect x="-17" y="-10" width="34" height="18" rx="6" fill="#ffd200"/><rect x="-10" y="-17" width="20" height="10" rx="4" fill="#ffd200"/><rect x="-7" y="-15" width="14" height="6" rx="2" fill="#bfe0ff"/><circle cx="-9" cy="9" r="4.5" fill="#141414"/><circle cx="9" cy="9" r="4.5" fill="#141414"/></g></svg>`;
}
function openChapter(c) { if (!unlockedCh(c)) return upsell(`Chương ${c} (${CH[c]}) có trong gói Premium.`); practice(chList(c), 'Chương ' + c, CH[c]); }
function placeJourney() {
  const p = document.getElementById('jr'); if (!p || !p.getTotalLength) return;
  const L = p.getTotalLength();
  const done = Object.values(S.done).filter((d) => d.ok).length / TOTAL;
  $('#jdone').setAttribute('stroke-dasharray', `${L * done} ${L}`);
  let g = '';
  for (let c = 1; c <= 6; c++) {
    const pt = p.getPointAtLength((L * (c - 0.5)) / 6), st = chStars(c), m = chMastery(c), lk = !unlockedCh(c);
    g += `<g class="st" data-st="${c}" tabindex="0" role="button" aria-label="Chặng ${c}: ${esc(CH[c])}, ${st} sao${lk ? ', cần Premium' : ''}">
      <circle cx="${pt.x}" cy="${pt.y}" r="17" fill="${lk ? '#5b677a' : m >= 0.9 ? '#ffd200' : m > 0 ? '#ffffff' : '#1559b5'}" stroke="#fff" stroke-width="3"/>
      <text x="${pt.x}" y="${pt.y + 6}" text-anchor="middle" font-size="17" font-weight="800" fill="${m > 0 && !lk ? '#141414' : '#fff'}">${c}</text>
      ${STAR(pt.x - 17, pt.y + 33, st >= 1)}${STAR(pt.x, pt.y + 36, st >= 2)}${STAR(pt.x + 17, pt.y + 33, st >= 3)}</g>`;
  }
  $('#jst').innerHTML = g;
  const cp = p.getPointAtLength(Math.max(L * done, 4)), cp2 = p.getPointAtLength(Math.min(L * done + 4, L));
  $('#jcar').setAttribute('transform', `translate(${cp.x} ${cp.y - 4}) rotate(${(Math.atan2(cp2.y - cp.y, cp2.x - cp.x) * 180) / Math.PI})`);
  $$('[data-st]').forEach((e) => { const goC = () => openChapter(+e.dataset.st); e.onclick = goC; e.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); goC(); } }; });
}
function ringSVG(v, max) {
  const r = 34, C = 2 * Math.PI * r, f = Math.min(v / max, 1);
  return `<svg class="ring" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--line)" stroke-width="9"/><circle cx="42" cy="42" r="${r}" fill="none" stroke="${f >= 1 ? 'var(--ok)' : 'var(--blue)'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C * f} ${C}" transform="rotate(-90 42 42)"/><text x="42" y="40" text-anchor="middle" font-size="20" font-weight="800" fill="var(--ink)">${Math.min(v, 999)}</text><text x="42" y="57" text-anchor="middle" font-size="11" fill="var(--mut)">/ ${max} câu</text></svg>`;
}
function soundBtn(parent) {
  const tb = document.createElement('button'); tb.className = 'snd'; tb.textContent = 'Âm thanh: ' + (S.sound ? 'Bật' : 'Tắt');
  tb.onclick = () => { S.sound = !S.sound; save(); tb.textContent = 'Âm thanh: ' + (S.sound ? 'Bật' : 'Tắt'); sfx.ok(); };
  parent.appendChild(tb);
}
function premiumBanner() {
  if (ME.guest) return `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px;border-color:var(--blue)"><div style="flex:1;min-width:220px"><b>Bạn đang học thử</b><div class="muted" style="font-size:14px">Lưu tài khoản (miễn phí) để giữ tiến độ và học trên máy khác. Mở trọn bộ ${TOTAL} câu chỉ ${esc(priceShort())}.</div></div><button class="btn p" data-claim>Lưu tài khoản</button><button class="btn y" data-up>Mua trọn bộ</button></div>`;
  if (isPremium()) return '';
  return `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px;border-color:var(--yel)"><div style="flex:1;min-width:220px"><b>Bạn đang dùng gói miễn phí</b><div class="muted" style="font-size:14px">Đang mở chương 1, 2 và ${INFO.liet || 60} câu điểm liệt. Nâng cấp để ôn đủ ${TOTAL} câu, thi thử không giới hạn và có gia sư AI.</div></div><button class="btn y" data-up>Nâng cấp Premium</button></div>`;
}
function bindUp() { $$('[data-up]').forEach((b) => (b.onclick = () => upsell())); $$('[data-claim]').forEach((b) => (b.onclick = () => claimModal())); }
function home() {
  view = { type: 'home' };
  const okN = Object.values(S.done).filter((d) => d.ok).length, doneN = Object.keys(S.done).length;
  const L = Q.filter((q) => q.liet), liet = stat(L), last = S.exams[S.exams.length - 1], passN = S.exams.filter((e) => e.pass).length;
  $('#top').innerHTML = `<div class="in"><div class="toprow"><h1 style="margin:6px 0 2px">${ME.guest ? 'Chào bạn' : 'Chào ' + esc(ME.name.split(' ').slice(-1)[0])}, sẵn sàng lấy bằng hạng B?</h1><span class="sp"></span></div>
   <p>Đi qua 6 chặng, gom đủ sao ở mỗi chặng. Bấm vào trạm để ôn chặng đó.</p>
   <div class="journey">${journeySVG()}<div class="jcap"><span>Xuất phát</span><span>${Math.round((okN * 100) / TOTAL)}% câu đã trả lời đúng</span><span>Cấp bằng</span></div></div>
   <div class="stats"><div class="stat"><b>${readiness()}%</b><span>mức sẵn sàng thi</span></div>
    <div class="stat"><b>${doneN}/${TOTAL}</b><span>câu đã làm · đúng ${doneN ? Math.round((okN * 100) / doneN) : 0}%</span></div>
    <div class="stat"><b>${liet.ok}/${L.length}</b><span>câu điểm liệt đã đúng</span></div>
    <div class="stat"><b>${last ? last.score + '/30' : '–'}</b><span>${S.exams.length ? `thi thử gần nhất · đạt ${passN}/${S.exams.length}` : 'chưa thi thử'}</span></div></div></div>`;
  soundBtn($('#top .toprow'));
  const w = wrongList().length, ri = rankOf(S.xp), cur = RANKS[ri][0], nxt = RANKS[ri + 1];
  const today = S.days[String(dayNum())] || 0, sq = smartQueue(), dd = S.daily[String(dayNum())];
  $('#app').innerHTML = `${premiumBanner()}
  <div class="daily">${ringSVG(today, GOAL)}<div><div class="dt">${today >= GOAL ? 'Đã xong mục tiêu hôm nay!' : 'Mục tiêu hôm nay: ' + GOAL + ' câu'}</div>
   <div class="ds">${S.streak ? `Chuỗi học ${S.streak} ngày liên tiếp. ` : ''}${sq.due ? `${sq.due} câu đến hạn ôn lại.` : 'Chưa có câu đến hạn ôn lại.'}</div>
   <div class="nav"><button class="btn p" id="smart">Ôn thông minh (${sq.list.length || 20} câu)</button><button class="btn y" id="dly">${dd ? `Đề của ngày: ${dd.score}/10` : 'Đề của ngày · 10 câu'}</button></div></div></div>
  <div class="lvl"><div class="row"><span class="rk">${RANKS[ri][1]}</span><span class="xp">${S.xp} XP${nxt ? ` · còn ${nxt[0] - S.xp} XP lên ${nxt[1]}` : ' · cấp cao nhất'}</span>${S.streak ? `<span class="streak">${S.streak} ngày liên tiếp</span>` : ''}</div>
   <div class="bar"><i style="width:${nxt ? ((S.xp - cur) * 100) / (nxt[0] - cur) : 100}%"></i></div>
   <div class="badges">${BADGES.map(([k, name, desc]) => `<span class="bdg${S.badges[k] ? ' on' : ''}" title="${esc(desc)}">${esc(name)}</span>`).join('')}</div></div>
  <div class="grid"><button class="tile red" data-go="liet"><b>${L.length} câu điểm liệt</b><small>Sai một câu là trượt bài lý thuyết</small><div class="bar"><i style="width:${L.length ? (liet.done * 100) / L.length : 0}%"></i></div></button>
   <button class="tile" data-go="wrong"><b>Câu đã làm sai (${w})</b><small>${w ? 'Ôn lại cho tới khi đúng hết' : 'Chưa có câu sai'}</small></button></div>
  <h2>Ôn theo chương</h2>
  <div class="grid">${[1, 2, 3, 4, 5, 6].map((c) => { const lk = !unlockedCh(c), l = chList(c), s = stat(l); return `<button class="tile${lk ? ' locked' : ''}" data-ch="${c}">${lk ? '<span class="lock">Premium</span>' : ''}<b>Chương ${c}. ${esc(CH[c])}</b><small>${lk ? 'Nâng cấp để mở chương này' : `${s.done}/${s.n} câu · đúng ${s.ok} · ${chStars(c)}/3 sao`}</small><div class="bar"><i style="width:${s.n ? (s.done * 100) / s.n : 0}%"></i></div></button>`; }).join('')}</div>
  <h2>Tra cứu</h2>
  <div class="grid"><button class="tile" data-go="search"><b>Tìm câu hỏi</b><small>Theo số câu hoặc từ khóa</small></button><button class="tile" data-go="exam"><b>Thi thử 30 câu</b><small>20 phút · đạt từ 27/30</small></button></div>
  <p class="note">Bộ câu hỏi: 600 câu hỏi dùng cho sát hạch lái xe cơ giới đường bộ kèm Công văn 2262/CSGT-P5 ngày 07/5/2025, áp dụng từ 01/6/2025. Tiến độ được lưu vào tài khoản của bạn.</p>`;
  placeJourney(); bindUp();
  $('#smart').onclick = () => { const q = smartQueue(); if (q.list.length) practice(q.list, 'Ôn thông minh', 'Câu đến hạn ôn lại và câu chưa làm; trả lời đúng thì câu đó quay lại sau 1, 2, 4, 7 rồi 15 ngày'); else practice(shuffle(Q).slice(0, 20), 'Ôn ngẫu nhiên', 'Bạn đã làm hết và chưa có câu đến hạn, ôn 20 câu ngẫu nhiên'); };
  $('#dly').onclick = () => startGame('daily');
  $$('[data-ch]').forEach((b) => (b.onclick = () => openChapter(+b.dataset.ch)));
  $$('[data-go]').forEach((b) => (b.onclick = () => {
    const g = b.dataset.go;
    if (g === 'liet') practice(L, `${L.length} câu điểm liệt`, 'Trả lời sai một câu điểm liệt là trượt bài lý thuyết');
    if (g === 'wrong') { const l = wrongList(); if (l.length) practice(l, 'Câu đã làm sai', l.length + ' câu cần ôn lại'); else toast('Chưa có câu nào làm sai'); }
    if (g === 'search') search();
    if (g === 'exam') go('thi');
  }));
}

// ---------- luyện tập ----------
function practice(list, title, sub, start) {
  stopTimer(); view = { type: 'practice', list, i: start || 0, ans: {}, show: false, back: curRoute() };
  header(title, sub, true); renderPractice(); window.scrollTo(0, 0);
}
function renderPractice() {
  const v = view, q = v.list[v.i], a = v.ans[q.id];
  const optCls = (k) => { if (v.show && !a) return k === q.c ? ' ok' : ''; if (!a) return ''; if (k === q.c) return ' ok'; if (k === a) return ' no'; return ''; };
  $('#app').innerHTML = `<div class="card"><div class="meta"><span class="chip">Câu ${q.id}</span>${q.liet ? '<span class="chip l">Điểm liệt</span>' : ''}<span>Chương ${q.ch} · ${v.i + 1}/${v.list.length}</span></div>
   <p class="qt">${esc(q.q)}</p>${imgs(q)}
   ${q.a.map((t, k) => `<button class="opt${optCls(k + 1)}" data-k="${k + 1}"><span class="n">${k + 1}</span><span>${esc(t)}</span></button>`).join('')}
   ${a ? `<p class="fb ${a === q.c ? 'ok' : 'no'}">${a === q.c ? 'Chính xác.' : 'Chưa đúng. Đáp án đúng là ý ' + q.c + '.'}</p>${aiBtn(q.id)}` : ''}</div>
  <div class="nav"><button class="btn" id="pv" ${v.i ? '' : 'disabled'}>← Câu trước</button><span class="sp"></span><button class="btn p" id="nx">${v.i < v.list.length - 1 ? 'Câu sau →' : 'Hoàn thành'}</button></div>
  <label class="toggle"><input type="checkbox" id="sh" ${v.show ? 'checked' : ''}> Hiện sẵn đáp án đúng (chế độ học thuộc)</label>
  <div class="strip" id="strip">${v.list.map((x, i) => { const d = v.ans[x.id]; const c = d ? (d === x.c ? 'ok' : 'no') : ''; return `<button class="dot ${c}${i === v.i ? ' cur' : ''}" data-i="${i}" aria-label="Câu ${x.id}">${x.id}</button>`; }).join('')}</div>`;
  $$('.opt').forEach((b) => (b.onclick = () => { if (v.ans[q.id]) return; const k = +b.dataset.k; v.ans[q.id] = k; record(q.id, k === q.c); if (k === q.c) { addXP(5); sfx.ok(); } else sfx.no(); checkBadges(); renderPractice(); }));
  $('#pv').onclick = () => { v.i--; renderPractice(); window.scrollTo(0, 0); };
  $('#nx').onclick = () => { if (v.i < v.list.length - 1) { v.i++; renderPractice(); window.scrollTo(0, 0); } else route(); };
  $('#sh').onchange = (e) => { v.show = e.target.checked; renderPractice(); };
  $$('.dot').forEach((b) => (b.onclick = () => { v.i = +b.dataset.i; renderPractice(); window.scrollTo(0, 0); }));
  bindAI($('#app')); prefetch(v.list[v.i + 1]);
  const cur = $('.dot.cur'); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

// ---------- thi thử (chấm trên máy chủ) ----------
async function examHub() {
  view = { type: 'examhub' };
  header('Thi thử hạng B', '30 câu · 20 phút · đạt từ 27/30 · sai câu điểm liệt là trượt');
  const lim = INFO.settings.free_exams_per_day || '1';
  $('#app').innerHTML = `${premiumBanner()}
  <button class="hero" id="exam"><svg class="ic" viewBox="0 0 60 60" aria-hidden="true"><path d="M30 4 57 52H3z" fill="#141414"/><path d="M30 13 49 47H11z" fill="#ffd200"/><rect x="27.5" y="22" width="5" height="14" rx="2" fill="#141414"/><circle cx="30" cy="41" r="3" fill="#141414"/></svg>
   <div><b>Bắt đầu đề thi ngẫu nhiên</b><span>${isPremium() ? 'Không giới hạn số đề' : `Gói miễn phí: ${esc(lim)} đề mỗi ngày`}</span></div></button>
  <h2>Cấu trúc đề hạng B</h2>
  <div class="card"><div class="tscroll"><table class="tbl"><tr><th>Nội dung</th><th class="num">Số câu</th></tr>
   <tr><td>Quy định chung và quy tắc giao thông</td><td class="num">8</td></tr><tr><td>Câu điểm liệt</td><td class="num">1</td></tr>
   <tr><td>Văn hóa giao thông, đạo đức, PCCC, cứu hộ</td><td class="num">1</td></tr><tr><td>Kỹ thuật lái xe</td><td class="num">1</td></tr>
   <tr><td>Cấu tạo và sửa chữa</td><td class="num">1</td></tr><tr><td>Báo hiệu đường bộ</td><td class="num">9</td></tr>
   <tr><td>Sa hình và xử lý tình huống</td><td class="num">9</td></tr><tr><th>Tổng</th><th class="num">30</th></tr></table></div></div>
  <h2>Lịch sử thi thử</h2><div class="card" id="hist"><p class="muted">Đang tải…</p></div>`;
  bindUp(); $('#exam').onclick = startExam;
  try {
    const h = await api('/exam/history');
    if (view.type !== 'examhub') return;
    $('#hist').innerHTML = h.exams.length ? `<div class="tscroll"><table class="tbl"><tr><th>Thời gian</th><th class="num">Điểm</th><th>Kết quả</th></tr>${h.exams.map((e) => `<tr><td>${fmtDate(e.started_at, 1)}</td><td class="num">${e.score}/30</td><td>${e.pass ? '<span class="chip g">Đạt</span>' : `<span class="chip l">${e.liet_ok ? 'Không đạt' : 'Sai câu điểm liệt'}</span>`}</td></tr>`).join('')}</table></div>` : '<p class="muted" style="margin:0">Bạn chưa thi thử lần nào.</p>';
  } catch (e) { $('#hist').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
async function startExam() {
  const b = $('#exam'); if (b) b.disabled = true;
  let r;
  try { r = await api('/exam/start', { method: 'POST' }); }
  catch (e) { if (b) b.disabled = false; if (e.status === 402) return upsell(e.message); return toast(e.message, true); }
  view = { type: 'exam', id: r.id, list: r.questions, i: 0, ans: {}, end: Date.now() + r.minutes * 60000, submitted: false };
  header('Thi thử hạng B', '30 câu · 20 phút · đạt từ 27/30', true);
  renderExam(); window.scrollTo(0, 0);
  timerId = setInterval(() => { if (!view || view.type !== 'exam') return stopTimer(); const left = view.end - Date.now(); const t = $('#tm'); if (left <= 0) { submitExam(); return; } if (t) { t.textContent = fmt(left); t.classList.toggle('warn', left < 120000); } }, 1000);
}
function renderExam() {
  const v = view, q = v.list[v.i], a = v.ans[q.id], n = Object.keys(v.ans).length;
  $('#app').innerHTML = `<div class="nav" style="margin:0 0 12px"><span class="timer" id="tm">${fmt(v.end - Date.now())}</span><span class="muted" style="font-size:14px">Đã làm ${n}/30</span><span class="sp"></span><button class="btn r" id="sb">Nộp bài</button></div>
  <div class="card"><div class="meta"><span class="chip">Câu ${v.i + 1}/30</span></div><p class="qt">${esc(q.q)}</p>${imgs(q)}
   ${q.a.map((t, k) => `<button class="opt${a === k + 1 ? ' sel' : ''}" data-k="${k + 1}"><span class="n">${k + 1}</span><span>${esc(t)}</span></button>`).join('')}</div>
  <div class="nav"><button class="btn" id="pv" ${v.i ? '' : 'disabled'}>← Câu trước</button><span class="sp"></span><button class="btn p" id="nx" ${v.i < 29 ? '' : 'disabled'}>Câu sau →</button></div>
  <div class="strip wrapit">${v.list.map((x, i) => `<button class="dot${v.ans[x.id] ? ' ans' : ''}${i === v.i ? ' cur' : ''}" data-i="${i}">${i + 1}</button>`).join('')}</div>`;
  $$('.opt').forEach((b) => (b.onclick = () => { v.ans[q.id] = +b.dataset.k; if (v.i < v.list.length - 1) v.i++; renderExam(); }));
  $('#pv').onclick = () => { v.i--; renderExam(); };
  $('#nx').onclick = () => { v.i++; renderExam(); };
  $$('.dot').forEach((b) => (b.onclick = () => { v.i = +b.dataset.i; renderExam(); }));
  prefetch(v.list[v.i + 1]);
  $('#sb').onclick = () => { const left = v.list.length - Object.keys(v.ans).length; modal({ title: 'Nộp bài?', html: `<p>${left ? `Còn ${left} câu chưa trả lời.` : 'Bạn đã trả lời đủ 30 câu.'}</p>`, ok: 'Nộp bài', cancel: 'Làm tiếp', onOk: () => { submitExam(); } }); };
}
async function submitExam() {
  const v = view; if (!v || v.type !== 'exam' || v.submitted || v.sending) return;
  v.sending = true; stopTimer();
  $('#app').innerHTML = '<div class="boot"><div class="spin"></div><p>Đang chấm bài…</p></div>';
  let r;
  try { r = await api('/exam/submit', { method: 'POST', body: { id: v.id, answers: v.ans } }); }
  catch (e) {
    v.sending = false;
    $('#app').innerHTML = `<div class="card"><p class="qt">Chưa nộp được bài</p><p>${esc(e.message)}</p><div class="nav"><button class="btn p" id="rs">Nộp lại</button></div></div>`;
    $('#rs').onclick = submitExam; return;
  }
  v.submitted = true;
  const rv = new Map(r.review.map((x) => [x.id, x]));
  for (const q of v.list) { const x = rv.get(q.id); q.c = x.c; if (x.your) record(q.id, x.ok); }
  S.exams.push({ score: r.score, pass: r.pass, t: Date.now() }); if (S.exams.length > 200) S.exams = S.exams.slice(-200);
  save(); addXP(r.score * 3 + (r.pass ? 60 : 0)); checkBadges();
  if (r.pass) { sfx.win(); confetti(); } else sfx.no();
  const why = r.pass ? 'Bạn đã đạt bài thi thử.' : !r.lietOk ? 'Trượt vì trả lời sai câu điểm liệt.' : `Trượt vì chỉ đúng ${r.score}/30, cần từ 27 câu.`;
  header('Kết quả thi thử', why, () => go('thi'));
  $('#app').innerHTML = `<div class="card res ${r.pass ? 'pass' : 'fail'}"><div class="big">${r.score}/30</div><p class="qt" style="margin:10px 0 0">${r.pass ? 'ĐẠT' : 'KHÔNG ĐẠT'}</p><p>${esc(why)}</p>
   <div class="nav" style="justify-content:center"><button class="btn y" id="again">Thi đề khác</button><button class="btn" id="hm">Về trang thi</button></div></div>
  <h2>Xem lại bài</h2><div class="card">${v.list.map((q, i) => { const x = rv.get(q.id), ok = x.ok; return `<div class="rv"><div class="meta"><span class="chip">Câu ${i + 1} · số ${q.id}</span>${q.liet ? '<span class="chip l">Điểm liệt</span>' : ''}<span class="fb ${ok ? 'ok' : 'no'}" style="margin:0">${ok ? 'Đúng' : x.your ? 'Sai' : 'Chưa trả lời'}</span></div><p class="qt">${esc(q.q)}</p>${imgs(q)}${x.your && !ok ? `<p style="color:var(--red)">Bạn chọn: ${x.your}. ${esc(q.a[x.your - 1] || '')}</p>` : ''}<p style="color:var(--ok);font-weight:600">Đáp án: ${x.c}. ${esc(q.a[x.c - 1])}</p>${ok ? '' : aiBtn(q.id)}</div>`; }).join('')}</div>`;
  $('#again').onclick = startExam; $('#hm').onclick = () => go('thi'); bindAI($('#app')); window.scrollTo(0, 0);
}

// ---------- trò chơi ----------
const GAMES = {
  race: { title: 'Đường đua 60 giây', sub: 'Trả lời đúng để xe chạy, đúng liên tiếp có combo', goal: 25, secs: 60, pick: () => shuffle(Q) },
  surv: { title: 'Sinh tồn điểm liệt', sub: 'Toàn bộ câu điểm liệt · 3 mạng', lives: 3, pick: () => shuffle(Q.filter((q) => q.liet)) },
  sign: { title: 'Thử thách biển báo', sub: '15 câu biển báo · đúng liên tiếp để nhân điểm', goal: 15, premium: true, pick: () => shuffle(Q.filter((q) => q.ch === 5)).slice(0, 15) },
  daily: { title: 'Đề của ngày', sub: '10 câu, giống nhau cho mọi người trong hôm nay', goal: 10, pick: async () => (await api('/daily')).questions },
  tf: { title: 'Đúng hay Sai?', sub: '45 giây · ý trả lời này đúng hay sai?', goal: 25, secs: 45, pick: () => shuffle(Q) }
};
function gamesHub() {
  view = { type: 'gameshub' };
  header('Vừa học vừa chơi', 'Mỗi câu đúng trong trò chơi cũng được ghi vào tiến độ ôn tập');
  const signLk = !isPremium(), dd = S.daily[String(dayNum())];
  $('#app').innerHTML = `<div class="games">
   <button class="game g5" data-game="daily"><b>Đề của ngày</b><small>10 câu chọn sẵn cho hôm nay, giống nhau với mọi người. Ngày mai có đề mới.</small><em>${dd ? `Hôm nay: ${dd.score}/10` : 'Chưa làm hôm nay'}</em></button>
   <button class="game g1" data-game="race"><b>Đường đua 60 giây</b><small>Trả lời càng nhanh xe càng xa. Đúng liên tiếp được thưởng combo.</small><em>Kỷ lục: ${S.best.race || 0} câu</em></button>
   <button class="game g2" data-game="surv"><b>Sinh tồn điểm liệt</b><small>Toàn bộ câu điểm liệt, chỉ có 3 mạng. Sai 3 lần là hết lượt.</small><em>Kỷ lục: đúng ${S.best.surv || 0}/${Q.filter((q) => q.liet).length} câu</em></button>
   <button class="game g3" data-game="sign">${signLk ? '<span class="lock" style="background:#141414;color:#ffd200">Premium</span>' : ''}<b>Thử thách biển báo</b><small>15 câu biển báo ngẫu nhiên, nhân điểm khi đúng liên tiếp.</small><em>Kỷ lục: ${S.best.sign || 0}/15</em></button>
   <button class="game g4" data-game="tf"><b>Đúng hay Sai?</b><small>45 giây phản xạ: app đưa một ý trả lời, bạn chọn Đúng hoặc Sai thật nhanh.</small><em>Kỷ lục: ${S.best.tf || 0} câu</em></button>
  </div><p class="note">Phím tắt: số 1–4 để chọn đáp án; trong Đúng hay Sai dùng phím ← (Đúng) và → (Sai).</p>`;
  $$('[data-game]').forEach((b) => (b.onclick = () => startGame(b.dataset.game)));
}
const CAR = `<svg viewBox="0 0 64 44" aria-hidden="true"><ellipse cx="32" cy="41" rx="28" ry="3" fill="#000" opacity=".3"/><path d="M4 30c0-6 3-9 9-10l8-9c2-2 4-3 7-3h12c3 0 5 1 7 3l7 9c5 1 7 4 7 10v4H4z" fill="#ffd200"/><path d="M23 12h7v8H16zm11 0h7l7 8H34z" fill="#bfe0ff"/><rect x="4" y="27" width="56" height="3" fill="#e0b800"/><circle cx="16" cy="35" r="6" fill="#1b1b1b"/><circle cx="16" cy="35" r="2.5" fill="#bbb"/><circle cx="48" cy="35" r="6" fill="#1b1b1b"/><circle cx="48" cy="35" r="2.5" fill="#bbb"/><rect x="56" y="23" width="5" height="3" rx="1" fill="#fff"/></svg>`;
const FLAG = `<svg class="flag" viewBox="0 0 22 46" aria-hidden="true"><rect x="2" y="2" width="2" height="44" fill="#ddd"/><path d="M4 3h16v12H4z" fill="#fff"/><path d="M4 3h4v4H4zm8 0h4v4h-4zM8 7h4v4H8zm8 0h4v4h-4zM4 11h4v4H4zm8 0h4v4h-4z" fill="#141414"/></svg>`;
const HEART = (on) => `<svg viewBox="0 0 24 24"><path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" fill="${on ? '#d7261e' : 'none'}" stroke="#d7261e" stroke-width="2"/></svg>`;
async function startGame(mode) {
  const g = GAMES[mode];
  if (g.premium && !isPremium()) return upsell(`${g.title} dùng các câu biển báo của chương 5 — có trong gói Premium.`);
  let list;
  try { list = await g.pick(); } catch (e) { return toast(e.message, true); }
  if (!list.length) return toast('Chưa có câu hỏi cho trò này', true);
  stopTimer();
  const goal = g.goal || list.length;
  view = { type: 'game', mode, g, goal, list, i: 0, score: 0, points: 0, combo: 0, maxCombo: 0, lives: g.lives || 0, wrong: [], xp: 0, locked: false, over: false, end: g.secs ? Date.now() + g.secs * 1000 : 0 };
  header(g.title, g.sub, () => go('choi')); renderGame(); window.scrollTo(0, 0);
  if (g.secs) timerId = setInterval(() => { if (!view || view.type !== 'game') return stopTimer(); const left = view.end - Date.now(); const t = $('#tm'); if (t) t.textContent = fmt(left); if (left <= 0) endGame(); }, 250);
}
function hud() {
  const v = view; let h = '';
  if (v.mode === 'race' || v.mode === 'tf') h = `<span class="timer" id="tm">${fmt(v.end - Date.now())}</span><span class="pill">Đúng ${v.score}</span>`;
  if (v.mode === 'surv') h = `<span class="hearts">${[0, 1, 2].map((i) => HEART(i < v.lives)).join('')}</span><span class="pill">${v.i}/${v.list.length}</span>`;
  if (v.mode === 'sign') h = `<span class="pill">${v.points} điểm</span><span class="pill">${v.i}/15</span>`;
  if (v.mode === 'daily') h = `<span class="pill">Câu ${Math.min(v.i + 1, 10)}/10</span><span class="pill">Đúng ${v.score}</span>`;
  const mult = v.mode === 'sign' ? Math.min(1 + Math.floor(v.combo / 3), 4) : 0;
  return h + (v.combo >= 3 ? `<span class="pill combo">Combo ${v.combo}${mult > 1 ? ' · x' + mult : ''}</span>` : '');
}
const roadHtml = (p) => `<div class="road" id="road">${FLAG}<div class="car" id="car" style="left:calc(6px + ${p} * (100% - 100px))">${CAR}</div></div>`;
function renderGame() {
  const v = view, q = v.list[v.i];
  if (!q) { endGame(); return; }
  const p = Math.min((v.mode === 'race' || v.mode === 'tf' ? v.score : v.i) / v.goal, 1);
  if (v.mode === 'tf') {
    const wrong = q.a.map((_, i) => i + 1).filter((i) => i !== q.c); v.tfk = Math.random() < 0.5 || !wrong.length ? q.c : wrong[Math.floor(Math.random() * wrong.length)];
    $('#app').innerHTML = `<div class="hud" id="hud">${hud()}</div>${roadHtml(p)}<div class="card"><div class="meta"><span class="chip">Câu ${q.id}</span>${q.liet ? '<span class="chip l">Điểm liệt</span>' : ''}</div>
     <p class="qt">${esc(q.q)}</p>${imgs(q)}<div class="qa">Ý trả lời: ${esc(q.a[v.tfk - 1])}</div>
     <div class="tfb"><button class="t" data-tf="1">Đúng</button><button class="f" data-tf="0">Sai</button></div><p class="fb" id="fb"></p></div>`;
    $$('[data-tf]').forEach((b) => (b.onclick = () => answerGame(b.dataset.tf === '1')));
    return;
  }
  $('#app').innerHTML = `<div class="hud" id="hud">${hud()}</div>${roadHtml(p)}<div class="card"><div class="meta"><span class="chip">Câu ${q.id}</span>${q.liet ? '<span class="chip l">Điểm liệt</span>' : ''}</div>
   <p class="qt">${esc(q.q)}</p>${imgs(q)}${q.a.map((t, k) => `<button class="opt" data-k="${k + 1}"><span class="n">${k + 1}</span><span>${esc(t)}</span></button>`).join('')}<p class="fb" id="fb"></p></div>`;
  $$('.opt').forEach((b) => (b.onclick = () => answerGame(+b.dataset.k)));
  prefetch(v.list[v.i + 1]);
}
function answerGame(k) {
  const v = view; if (!v || v.type !== 'game' || v.locked || v.over) return; v.locked = true;
  const q = v.list[v.i], tf = v.mode === 'tf', ok = tf ? k === (v.tfk === q.c) : k === q.c;
  if (!tf) record(q.id, ok);
  ok ? sfx.ok() : sfx.no();
  if (tf) $$('[data-tf]').forEach((b) => (b.disabled = true));
  else $$('.opt').forEach((b) => { const n = +b.dataset.k; b.disabled = true; if (n === q.c) b.classList.add('ok'); else if (n === k) b.classList.add('no'); });
  const fb = $('#fb'), road = $('#road'), car = $('#car');
  if (ok) {
    v.score++; v.combo++; v.maxCombo = Math.max(v.maxCombo, v.combo);
    v.xp += 10 + (v.combo >= 3 ? 5 : 0);
    if (v.mode === 'sign') v.points += 10 * Math.min(1 + Math.floor((v.combo - 1) / 3), 4);
    fb.className = 'fb ok'; fb.textContent = v.combo >= 3 ? `Chính xác! Combo ${v.combo}` : 'Chính xác!';
    road.classList.remove('go'); void road.offsetWidth; road.classList.add('go');
  } else {
    v.combo = 0; v.wrong.push({ q, k: tf ? v.tfk : k, tf }); if (v.mode === 'surv') v.lives--;
    fb.className = 'fb no'; fb.textContent = tf ? `Chưa đúng. Đáp án đúng là: ${q.c}. ${q.a[q.c - 1]}` : `Sai rồi. Đáp án đúng là ý ${q.c}.` + (v.mode === 'surv' ? ` Còn ${v.lives} mạng.` : '');
    car.classList.add('shake');
  }
  v.i++;
  car.style.left = `calc(6px + ${Math.min((v.mode === 'race' || tf ? v.score : v.i) / v.goal, 1)} * (100% - 100px))`;
  $('#hud').innerHTML = hud();
  setTimeout(() => { if (view !== v || v.over) return; v.locked = false; if ((v.mode === 'surv' && v.lives <= 0) || v.i >= v.list.length) endGame(); else { renderGame(); window.scrollTo(0, 0); } }, ok ? 550 : tf ? 2200 : 1500);
}
function endGame() {
  const v = view; if (!v || v.type !== 'game' || v.over) return; v.over = true; stopTimer();
  const key = v.mode, old = S.best[key] || 0, isBest = v.score > old, survWin = v.mode === 'surv' && v.lives > 0 && v.i >= v.list.length;
  if (v.mode === 'daily') S.daily[String(dayNum())] = { score: v.score };
  if (isBest) S.best[key] = v.score; if (survWin) S.best.survWin = 1; S.best.combo = Math.max(S.best.combo || 0, v.maxCombo); save();
  addXP(v.xp + (survWin ? 100 : 0) + (v.mode === 'daily' ? 30 : 0)); checkBadges();
  if ((isBest && v.score > 0) || (v.mode === 'daily' && v.score === 10)) { sfx.win(); confetti(); }
  const n = v.list.length;
  const big = v.mode === 'race' || v.mode === 'tf' ? `${v.score} câu` : v.mode === 'surv' ? `${v.score}/${n}` : v.mode === 'daily' ? `${v.score}/10` : `${v.points} điểm`;
  const line = v.mode === 'race' ? `Đúng ${v.score} câu trong 60 giây.` : v.mode === 'surv' ? (survWin ? `Bạn đã vượt qua cả ${n} câu điểm liệt, đúng ${v.score} câu!` : `Hết mạng sau ${v.i} câu, đúng ${v.score} câu.`) : v.mode === 'tf' ? `Đúng ${v.score}/${v.i} lượt trong 45 giây.` : v.mode === 'daily' ? `Đề của ngày: đúng ${v.score}/10 câu. Mai có đề mới!` : `Đúng ${v.score}/15 câu biển báo.`;
  header('Kết thúc: ' + v.g.title, line, () => go('choi'));
  $('#app').innerHTML = `<div class="card res pass"><div class="big">${esc(big)}</div><p class="qt" style="margin:10px 0 0">${isBest ? 'Kỷ lục mới!' : 'Kỷ lục: ' + (S.best[key] || 0)}</p><p>+${v.xp} XP · combo dài nhất ${v.maxCombo}</p>
   <div class="nav" style="justify-content:center"><button class="btn y" id="again">Chơi lại</button><button class="btn" id="hm">Các trò chơi</button></div></div>
  ${v.wrong.length ? `<h2>Ôn lại ${v.wrong.length} câu trả lời sai</h2><div class="card">${v.wrong.map(({ q, k, tf }) => `<div class="rv"><div class="meta"><span class="chip">Câu ${q.id}</span>${q.liet ? '<span class="chip l">Điểm liệt</span>' : ''}</div><p class="qt">${esc(q.q)}</p>${imgs(q)}<p style="color:var(--red)">${tf ? 'Ý được đưa ra' : 'Bạn chọn'}: ${k}. ${esc(q.a[k - 1])}</p><p style="color:var(--ok);font-weight:600">Đáp án: ${q.c}. ${esc(q.a[q.c - 1])}</p>${aiBtn(q.id)}</div>`).join('')}</div>` : ''}`;
  $('#again').onclick = () => startGame(v.mode); $('#hm').onclick = () => go('choi'); bindAI($('#app')); window.scrollTo(0, 0);
}

// ---------- tìm kiếm ----------
function search() {
  stopTimer(); view = { type: 'search' }; header('Tìm câu hỏi', 'Gõ số câu (ví dụ 215) hoặc từ khóa', true);
  $('#app').innerHTML = `<input class="search" id="s" type="search" placeholder="Số câu hoặc từ khóa…" autocomplete="off"><div id="hits"></div>`;
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const idx = Q.map((q) => norm(q.q + ' ' + q.a.join(' ')));
  const run = () => {
    const t = $('#s').value.trim(); let res = [];
    if (/^\d+$/.test(t)) { const q = byId[+t]; if (q) res = [q]; else if (+t >= 1 && +t <= TOTAL) { $('#hits').innerHTML = `<p class="note">Câu ${+t} thuộc phần Premium. <button class="btn sm y" data-up>Nâng cấp</button></p>`; bindUp(); return; } }
    else if (t.length >= 2) { const k = norm(t); res = Q.filter((q, i) => idx[i].includes(k)).slice(0, 60); }
    $('#hits').innerHTML = res.map((q, i) => `<button class="hit" data-i="${i}"><b>Câu ${q.id}</b>${q.liet ? ' · <span style="color:var(--red);font-weight:600">điểm liệt</span>' : ''} — ${esc(q.q)}</button>`).join('') || (t ? '<p class="note">Không tìm thấy câu nào.</p>' : '');
    $$('.hit').forEach((b) => (b.onclick = () => practice(res, 'Kết quả tìm kiếm', '“' + t + '”', +b.dataset.i)));
  };
  $('#s').oninput = run; $('#s').focus();
}

// ---------- xếp hạng ----------
async function leaderboard(scope = 'all') {
  view = { type: 'lb' };
  header('Bảng xếp hạng', 'Theo tổng XP tích lũy từ ôn tập, thi thử và trò chơi');
  $('#app').innerHTML = `<div class="tabs"><button data-sc="all" class="${scope === 'all' ? 'on' : ''}">Toàn bộ học viên</button>${ME.cls ? `<button data-sc="class" class="${scope === 'class' ? 'on' : ''}">Lớp ${esc(ME.cls.name)}</button>` : ''}</div><div class="card" id="lb"><p class="muted">Đang tải…</p></div>
   ${ME.cls ? '' : '<p class="note">Vào lớp của trung tâm (trong mục Tài khoản) để xem xếp hạng trong lớp.</p>'}`;
  $$('[data-sc]').forEach((b) => (b.onclick = () => leaderboard(b.dataset.sc)));
  await pushState();
  try {
    const r = await api('/leaderboard?scope=' + scope);
    if (view.type !== 'lb') return;
    $('#lb').innerHTML = (r.top.length ? r.top.map((x) => `<div class="lb t${x.rank}${x.me ? ' me' : ''}"><span class="rk">${x.rank}</span><span><b>${esc(x.name)}</b>${x.me ? ' <span class="chip">Bạn</span>' : ''}</span><b>${x.xp} XP</b></div>`).join('') : '<p class="muted">Chưa có ai trên bảng xếp hạng. Hãy là người đầu tiên!</p>') +
      (r.me.rank && !r.top.some((x) => x.me) ? `<div class="lb me"><span class="rk">${r.me.rank}</span><span><b>Bạn</b></span><b>${r.me.xp} XP</b></div>` : '');
  } catch (e) { $('#lb').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

// ---------- tài khoản ----------
async function account() {
  view = { type: 'account' };
  if (ME.guest) {
    header('Tài khoản', 'Bạn đang học thử, chưa lưu tài khoản');
    $('#app').innerHTML = `<div class="card"><b style="font-size:18px">Lưu tài khoản miễn phí</b>
      <p style="margin:6px 0 0">Tiến độ học thử đang gắn với trình duyệt này. Lưu tài khoản bằng email và mật khẩu để không bị mất và học tiếp trên điện thoại, máy tính khác.</p>
      <div class="nav"><button class="btn p" data-claim>Lưu tài khoản</button><button class="btn y" data-up>Mua trọn bộ ${esc(priceShort())}</button></div></div>
     <h2>Cài đặt học tập</h2>
     <div class="card"><label class="toggle" style="color:var(--ink)"><input type="checkbox" id="snd" ${S.sound ? 'checked' : ''}> Âm thanh và rung khi trả lời</label></div>
     <div class="nav" style="margin-top:26px"><button class="btn ghost" id="lo">Đã có tài khoản? Đăng nhập</button></div>`;
    bindUp();
    $('#snd').onchange = (e) => { S.sound = e.target.checked; save(); };
    $('#lo').onclick = () => modal({ title: 'Thoát chế độ học thử?', html: '<p>Tiến độ học thử chưa lưu tài khoản sẽ bị mất. Nếu muốn giữ, hãy bấm Lưu tài khoản trước.</p>', ok: 'Thoát và đăng nhập', okClass: 'r', onOk: async () => { await logout(); location.hash = '#/dangnhap'; } });
    return;
  }
  header('Tài khoản', ME.email);
  const roleName = { student: 'Học viên', teacher: 'Giáo viên / Trung tâm', admin: 'Quản trị viên' }[ME.role];
  $('#app').innerHTML = `
  <div class="card"><div class="toprow"><div><b style="font-size:18px">${esc(ME.name)}</b><div class="muted" style="font-size:14px">${esc(ME.email)} · ${roleName}</div></div><span class="sp"></span><span class="chip ${ME.premium ? 'y' : ''}">${ME.premium ? 'Premium' : 'Miễn phí'}</span></div>
   <p style="margin:12px 0 0">${ME.premium ? (ME.role === 'student' ? `Premium đến hết ngày <b>${fmtDate(ME.premiumUntil)}</b>.` : 'Tài khoản giáo viên/quản trị dùng được mọi tính năng.') : 'Bạn đang dùng gói miễn phí.'}</p>
   <div class="nav"><button class="btn y" data-up>${ME.premium ? 'Gia hạn bằng mã' : 'Nâng cấp Premium'}</button>${ME.role !== 'student' ? `<button class="btn p" data-goto="giaovien">Quản lý lớp học</button>` : ''}${ME.role === 'admin' ? `<button class="btn p" data-goto="quantri">Trang quản trị</button>` : ''}</div></div>
  <h2>Lớp học</h2>
  <div class="card">${ME.cls ? `<p style="margin:0">Bạn đang học lớp <b>${esc(ME.cls.name)}</b> của ${esc(ME.cls.teacher)}. Giáo viên của lớp xem được tiến độ ôn tập và điểm thi thử của bạn.</p><div class="nav"><button class="btn" id="lv">Rời lớp</button></div>`
    : `<form id="jf" class="nav" style="margin:0"><input class="inp code" id="jc" placeholder="Mã lớp 6 ký tự" maxlength="12" style="flex:1;min-width:160px" autocapitalize="characters"><button class="btn p">Vào lớp</button></form><p class="muted" style="font-size:13px;margin:8px 0 0">Nhận mã lớp từ giáo viên hoặc trung tâm đào tạo.</p>`}</div>
  <h2>Hồ sơ</h2>
  <div class="card"><form id="pf"><label class="fld"><span>Họ và tên</span><input class="inp" name="name" value="${esc(ME.name)}" maxlength="60"></label><button class="btn p">Lưu họ tên</button></form></div>
  <h2>Đổi mật khẩu</h2>
  <div class="card"><form id="cf"><label class="fld"><span>Mật khẩu hiện tại</span><input class="inp" type="password" name="current" autocomplete="current-password"></label>
   <label class="fld"><span>Mật khẩu mới</span><input class="inp" type="password" name="next" autocomplete="new-password"><small>Ít nhất 8 ký tự, gồm cả chữ và số.</small></label><p class="err" id="ce"></p><button class="btn p">Đổi mật khẩu</button></form></div>
  <h2>Cài đặt học tập</h2>
  <div class="card"><label class="toggle" style="color:var(--ink)"><input type="checkbox" id="snd" ${S.sound ? 'checked' : ''}> Âm thanh và rung khi trả lời</label>
   <div class="nav"><button class="btn" id="rst">Xóa tiến độ ôn tập</button></div></div>
  <div class="nav" style="margin-top:26px"><button class="btn p" id="lo">Đăng xuất</button><span class="sp"></span><button class="btn ghost" id="del" style="color:var(--red)">Xóa tài khoản</button></div>`;
  bindUp();
  $$('[data-goto]').forEach((b) => (b.onclick = () => go(b.dataset.goto)));
  if ($('#lv')) $('#lv').onclick = () => modal({ title: 'Rời lớp?', html: `<p>Giáo viên sẽ không còn xem được tiến độ của bạn.</p>`, ok: 'Rời lớp', okClass: 'r', onOk: async () => { await api('/me/leave', { method: 'POST' }); await refreshMe(); toast('Đã rời lớp'); account(); } });
  if ($('#jf')) $('#jf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/me/join', { method: 'POST', body: { code: $('#jc').value.trim() } }); await refreshMe(); toast('Đã vào lớp ' + r.cls.name); account(); } catch (err) { toast(err.message, true); } };
  $('#pf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/me/profile', { method: 'POST', body: { name: e.target.name.value.trim() } }); ME.name = r.name; renderNav(); toast('Đã lưu họ tên'); } catch (err) { toast(err.message, true); } };
  $('#cf').onsubmit = async (e) => { e.preventDefault(); $('#ce').textContent = ''; try { await api('/me/password', { method: 'POST', body: { current: e.target.current.value, next: e.target.next.value } }); e.target.reset(); toast('Đã đổi mật khẩu'); } catch (err) { $('#ce').textContent = err.message; } };
  $('#snd').onchange = (e) => { S.sound = e.target.checked; save(); };
  $('#rst').onclick = () => modal({ title: 'Xóa toàn bộ tiến độ?', html: '<p>Kết quả ôn tập, XP, kỷ lục và huy hiệu sẽ mất (lịch sử thi thử trên máy chủ vẫn giữ). Không thể hoàn tác.</p>', ok: 'Xóa tiến độ', okClass: 'r', onOk: async () => { const snd = S.sound; S = blank(); S.sound = snd; save(); await pushState(); toast('Đã xóa tiến độ'); } });
  $('#lo').onclick = logout;
  $('#del').onclick = () => modal({
    title: 'Xóa vĩnh viễn tài khoản?', okClass: 'r', ok: 'Xóa tài khoản',
    html: '<p>Toàn bộ tiến độ, lịch sử thi và thời hạn Premium còn lại sẽ bị xóa, không thể khôi phục.</p><label class="fld"><span>Nhập mật khẩu để xác nhận</span><input class="inp" type="password" id="dp" autocomplete="current-password"></label>',
    onOk: async (card) => { await api('/me/delete', { method: 'POST', body: { password: $('#dp', card).value } }); try { localStorage.removeItem(LKEY()); localStorage.removeItem(QKEY); } catch {} ME = null; Q = []; S = blank(); toast('Đã xóa tài khoản'); history.replaceState(null, '', '#/'); route(); }
  });
}
async function logout() {
  await pushState();
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  try { localStorage.removeItem(LKEY()); localStorage.removeItem(QKEY); } catch {}
  ME = null; Q = []; S = blank(); view = null;
  history.replaceState(null, '', '#/'); route();
}

// ---------- phím tắt ----------
document.addEventListener('keydown', (e) => {
  if (!view || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || $('.modal')) return;
  if (view.type !== 'practice' && !(view.type === 'exam' && !view.submitted) && !(view.type === 'game' && !view.over)) return;
  if (/^[1-4]$/.test(e.key)) { const b = $(`.opt[data-k="${e.key}"]`); if (b && !b.disabled) b.click(); }
  if (view.type === 'game' && view.mode === 'tf') { const m = { ArrowLeft: '1', ArrowRight: '0' }[e.key]; if (m) { const b = $(`[data-tf="${m}"]`); if (b && !b.disabled) b.click(); return; } }
  if (e.key === 'ArrowRight') { const b = $('#nx'); if (b && !b.disabled) b.click(); }
  if (e.key === 'ArrowLeft') { const b = $('#pv'); if (b && !b.disabled) b.click(); }
});

// ---------- khởi động ----------
(async function boot() {
  try { await bootFetch(); }
  catch (e) { $('#app').innerHTML = `<div class="card" style="max-width:460px;margin:40px auto"><p class="qt">Không kết nối được máy chủ</p><p>${esc(e.message)}</p><button class="btn p" id="rt">Thử lại</button></div>`; $('#rt').onclick = () => location.reload(); return; }
  route();
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
