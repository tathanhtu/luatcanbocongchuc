import { q, one, tx } from './db.js';
import { DEFAULT_SETTINGS } from './schema.js';
import {
  hashPassword, verifyPassword, checkPasswordStrength, createSession, destroySession,
  currentUser, requireUser, requireRole, isPremium, checkLoginRate, recordLoginFail, clearLoginFail, audit
} from './auth.js';
import { fail, str, int, EMAIL_RE, clientIp, randomCode, id as newId, vnDay, publicName, sha256 } from './util.js';
import { explainQuestion } from './ai.js';

const S = 'laixe';
const EXAM = { n: 30, minutes: 20, pass: 27, take: [[1, 8], [2, 1], [3, 1], [4, 1], [5, 9], [6, 9]] };
const FREE_CH = [1, 2];
const PUBLIC_KEYS = ['brand_name', 'price_text', 'contact_text', 'free_exams_per_day'];

// ---------- tiện ích dùng chung ----------
// Cài đặt và ngân hàng đề được giữ trong bộ nhớ của máy chủ (30–60 giây) để mỗi lượt gọi bớt truy vấn
let SCACHE = null;
async function settings() {
  if (!SCACHE || Date.now() - SCACHE.at > 30e3) {
    const rows = await q(`select k, v from ${S}.settings`);
    const o = { ...DEFAULT_SETTINGS };
    for (const r of rows) o[r.k] = r.v;
    SCACHE = { at: Date.now(), o };
  }
  return { ...SCACHE.o };
}
const invalidateS = () => { SCACHE = null; };

let QCACHE = null;
async function allQuestions() {
  if (!QCACHE || Date.now() - QCACHE.at > 60e3) {
    const rows = await q(`select id, ch, q, a, c, liet, img from ${S}.qbank order by id`);
    const free = rows.filter((x) => FREE_CH.includes(x.ch) || x.liet);
    const ver = (l) => sha256(JSON.stringify(l)).slice(0, 16);
    QCACHE = { at: Date.now(), rows, free, vfree: 'f' + ver(free), vprem: 'p' + ver(rows), liet: rows.filter((x) => x.liet).length };
  }
  return QCACHE.rows;
}
// Câu hỏi người dùng được xem, kèm mã phiên bản để trình duyệt giữ bản sao và chỉ tải lại khi đề thay đổi
async function visibleQuestions(u) {
  const rows = await allQuestions();
  const prem = isPremium(u);
  return { prem, total: rows.length, list: prem ? rows : QCACHE.free, v: prem ? QCACHE.vprem : QCACHE.vfree };
}
const invalidateQ = () => { QCACHE = null; };

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(arr, n, r) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
const vnDayStartUtc = () => new Date(Date.parse(vnDay() + 'T00:00:00Z') - 7 * 3600e3).toISOString();

function userView(u, cls) {
  return {
    id: u.id, name: u.name, email: u.guest ? '' : u.email, role: u.role, guest: !!u.guest,
    premium: isPremium(u), premiumUntil: u.premium_until, codeQuota: u.code_quota,
    cls: cls ? { id: cls.id, name: cls.name, teacher: cls.teacher } : null
  };
}

async function classOf(u) {
  if (!u.class_id) return null;
  return one(`select c.id, c.name, t.name as teacher from ${S}.classes c join ${S}.users t on t.id = c.teacher_id where c.id = $1`, [u.class_id]);
}

// Chỉ số tiến độ tính từ trạng thái học (dùng cho giáo viên và xếp hạng)
function metrics(state, lietIds, total, exams) {
  const done = (state && state.done) || {};
  const ids = Object.keys(done);
  const ok = ids.filter((k) => done[k] && done[k].ok).length;
  const lietOk = [...lietIds].filter((k) => done[k] && done[k].ok).length;
  const cover = Math.min(ids.length / total, 1);
  const acc = ids.length ? ok / ids.length : 0;
  const last = exams.slice(0, 3);
  const ex = last.length ? last.filter((e) => e.pass).length / last.length : 0;
  return {
    answered: ids.length, correct: ok, lietOk, lietTotal: lietIds.size,
    readiness: Math.round((cover * 0.3 + acc * cover * 0.3 + (lietIds.size ? lietOk / lietIds.size : 0) * 0.25 + ex * 0.15) * 100),
    xp: (state && Number.isFinite(state.xp)) ? state.xp : 0
  };
}

// ---------- công khai ----------
async function health(req) {
  const n = await one(`select count(*)::int as n from ${S}.qbank`);
  const out = { ok: true, db: true, questions: n.n, time: new Date().toISOString() };
  if (req.query.ai === '1') {
    const st = await one(`select v from ${S}.settings where k = 'ai_probe'`);
    let probe = st ? JSON.parse(st.v) : null;
    if (!probe || Date.now() - probe.at > 10 * 60e3) {
      try {
        const s = await settings();
        const qq = (await allQuestions()).find((x) => x.id === 19) || (await allQuestions())[0];
        const r = await explainQuestion(qq, { req, model: s.ai_model });
        probe = { at: Date.now(), ok: true, model: r.model, sample: r.text.slice(0, 160) };
      } catch (e) {
        probe = { at: Date.now(), ok: false, error: String(e.message || e).slice(0, 300) };
      }
      await q(`insert into ${S}.settings (k, v) values ('ai_probe', $1) on conflict (k) do update set v = excluded.v`, [JSON.stringify(probe)]);
    }
    out.ai = probe;
  }
  return out;
}

async function publicInfo() {
  const [s, rows] = await Promise.all([settings(), allQuestions()]);
  const o = {};
  for (const k of PUBLIC_KEYS) o[k] = s[k];
  return { settings: o, questions: rows.length, liet: QCACHE.liet, exam: EXAM, freeChapters: FREE_CH };
}

// ---------- tài khoản ----------
async function register(req, _p, res) {
  const b = req.body || {};
  const name = str(b.name, { min: 2, max: 60, name: 'Họ tên' });
  const email = str(b.email, { min: 5, max: 190, name: 'Email' }).toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, 'Email không hợp lệ');
  checkPasswordStrength(b.password);
  const exists = await one(`select id from ${S}.users where email = $1`, [email]);
  if (exists) fail(409, 'Email này đã được đăng ký');
  const admin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  let role = 'student';
  if (admin && email === admin) {
    // Chỉ cấp quyền quản trị cho email chủ app khi hệ thống chưa có quản trị viên nào
    const has = await one(`select 1 from ${S}.users where role = 'admin' limit 1`);
    if (!has) role = 'admin';
  }
  const u = await one(`insert into ${S}.users (email, name, pass_hash, role) values ($1, $2, $3, $4)
    returning id, email, name, role, premium_until, class_id, code_quota`, [email, name, await hashPassword(b.password), role]);
  await createSession(res, u.id);
  await audit(u.id, 'register', { role });
  return { user: userView(u, null) };
}

async function login(req, _p, res) {
  const b = req.body || {};
  const email = str(b.email, { min: 3, max: 190, name: 'Email' }).toLowerCase();
  if (typeof b.password !== 'string' || !b.password) fail(400, 'Vui lòng nhập mật khẩu');
  const ip = clientIp(req);
  await checkLoginRate(email, ip);
  const u = await one(`select * from ${S}.users where email = $1`, [email]);
  const ok = u && await verifyPassword(b.password, u.pass_hash);
  if (!ok) { await recordLoginFail(email, ip); fail(401, 'Email hoặc mật khẩu không đúng'); }
  if (u.locked) fail(403, 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.');
  await clearLoginFail(email);
  await createSession(res, u.id);
  return { user: userView(u, await classOf(u)) };
}

// Học thử một chạm: tạo tài khoản khách, không cần email/mật khẩu
async function guest(req, _p, res) {
  const ip = clientIp(req);
  const n = await one(`select count(*)::int as n from ${S}.login_fail where k = $1 and at > now() - interval '1 hour'`, ['guest:' + ip]);
  if (n.n >= 20) fail(429, 'Bạn đã tạo quá nhiều lượt học thử. Vui lòng đăng ký tài khoản hoặc thử lại sau.');
  await q(`insert into ${S}.login_fail (k) values ($1)`, ['guest:' + ip]);
  // Dọn tài khoản khách bỏ không quá 30 ngày
  await q(`delete from ${S}.users where guest and coalesce(last_seen, created_at) < now() - interval '30 days'`);
  const email = 'khach-' + randomCode(12).toLowerCase() + '@khach.local';
  const u = await one(`insert into ${S}.users (email, name, pass_hash, role, guest) values ($1, 'Bạn học thử', $2, 'student', true)
    returning id, email, name, role, premium_until, class_id, code_quota, guest`, [email, await hashPassword(randomCode(24))]);
  await createSession(res, u.id);
  return { user: userView(u, null) };
}

// Khách lưu tài khoản: gắn email, mật khẩu, giữ nguyên tiến độ
async function claim(req) {
  const u = await requireUser(req);
  if (!u.guest) fail(400, 'Tài khoản này đã được đăng ký');
  const b = req.body || {};
  const name = str(b.name, { min: 2, max: 60, name: 'Họ tên' });
  const email = str(b.email, { min: 5, max: 190, name: 'Email' }).toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, 'Email không hợp lệ');
  checkPasswordStrength(b.password);
  if (await one(`select id from ${S}.users where email = $1`, [email])) fail(409, 'Email này đã được đăng ký. Hãy đăng nhập bằng email đó.');
  await q(`update ${S}.users set email = $1, name = $2, pass_hash = $3, guest = false where id = $4`, [email, name, await hashPassword(b.password), u.id]);
  await audit(u.id, 'claim', {});
  const nu = await one(`select * from ${S}.users where id = $1`, [u.id]);
  return { user: userView(nu, await classOf(nu)) };
}

async function logout(req, _p, res) { await destroySession(req, res); return { ok: true }; }

async function me(req) {
  const u = await currentUser(req);
  const info = await publicInfo();
  return { user: u ? userView(u, await classOf(u)) : null, ...info };
}

async function changePassword(req) {
  const u = await requireUser(req);
  const b = req.body || {};
  const row = await one(`select pass_hash from ${S}.users where id = $1`, [u.id]);
  if (!(await verifyPassword(String(b.current || ''), row.pass_hash))) fail(400, 'Mật khẩu hiện tại không đúng');
  checkPasswordStrength(b.next);
  await q(`update ${S}.users set pass_hash = $1 where id = $2`, [await hashPassword(b.next), u.id]);
  return { ok: true };
}

async function updateProfile(req) {
  const u = await requireUser(req);
  const name = str((req.body || {}).name, { min: 2, max: 60, name: 'Họ tên' });
  await q(`update ${S}.users set name = $1 where id = $2`, [name, u.id]);
  return { ok: true, name };
}

async function deleteAccount(req, _p, res) {
  const u = await requireUser(req);
  const row = await one(`select pass_hash from ${S}.users where id = $1`, [u.id]);
  if (!(await verifyPassword(String((req.body || {}).password || ''), row.pass_hash))) fail(400, 'Mật khẩu không đúng');
  if (u.role === 'admin') {
    const n = await one(`select count(*)::int as n from ${S}.users where role = 'admin' and not locked`);
    if (n.n <= 1) fail(400, 'Không thể xóa quản trị viên duy nhất');
  }
  await tx([
    [`update ${S}.users set class_id = null where class_id in (select id from ${S}.classes where teacher_id = $1)`, [u.id]],
    [`delete from ${S}.users where id = $1`, [u.id]]
  ]);
  await audit(null, 'delete_account', { email: u.email });
  await destroySession(req, res);
  return { ok: true };
}

async function redeem(req) {
  const u = await requireUser(req);
  if (u.guest) fail(400, 'Hãy lưu tài khoản (email, mật khẩu) trước khi kích hoạt để không mất gói Premium');
  const code = str((req.body || {}).code, { min: 6, max: 40, name: 'Mã kích hoạt' }).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pretty = code.match(/.{1,4}/g).join('-');
  const c = await one(`update ${S}.codes set used_by = $1, used_at = now() where code = $2 and used_by is null returning days`, [u.id, pretty]);
  if (!c) {
    const used = await one(`select used_by from ${S}.codes where code = $1`, [pretty]);
    fail(400, used ? 'Mã này đã được sử dụng' : 'Mã kích hoạt không đúng');
  }
  const r = await one(`update ${S}.users set premium_until = greatest(coalesce(premium_until, now()), now()) + ($1 || ' days')::interval
    where id = $2 returning premium_until`, [String(c.days), u.id]);
  await audit(u.id, 'redeem', { code: pretty, days: c.days });
  return { ok: true, days: c.days, premiumUntil: r.premium_until };
}

async function joinClass(req) {
  const u = await requireUser(req);
  if (u.guest) fail(400, 'Hãy lưu tài khoản (email, mật khẩu) trước khi vào lớp');
  const code = str((req.body || {}).code, { min: 4, max: 12, name: 'Mã lớp' }).toUpperCase();
  const c = await one(`select c.id, c.name, t.name as teacher from ${S}.classes c join ${S}.users t on t.id = c.teacher_id where c.join_code = $1`, [code]);
  if (!c) fail(404, 'Không tìm thấy lớp với mã này');
  await q(`update ${S}.users set class_id = $1 where id = $2`, [c.id, u.id]);
  return { ok: true, cls: c };
}

async function leaveClass(req) {
  const u = await requireUser(req);
  await q(`update ${S}.users set class_id = null where id = $1`, [u.id]);
  return { ok: true };
}

// ---------- học tập ----------
async function getState(req) {
  const u = await requireUser(req);
  const r = await one(`select state, updated_at from ${S}.user_state where user_id = $1`, [u.id]);
  return { state: r ? r.state : null, updatedAt: r ? r.updated_at : null };
}

async function putState(req) {
  const u = await requireUser(req);
  const st = (req.body || {}).state;
  if (!st || typeof st !== 'object' || Array.isArray(st)) fail(400, 'Dữ liệu tiến độ không hợp lệ');
  const json = JSON.stringify(st);
  if (json.length > 400000) fail(413, 'Dữ liệu tiến độ quá lớn');
  const xp = Math.max(0, Math.min(10_000_000, Number.isFinite(st.xp) ? Math.floor(st.xp) : 0));
  const r = await one(`insert into ${S}.user_state (user_id, state, xp, updated_at) values ($1, $2, $3, now())
    on conflict (user_id) do update set state = excluded.state, xp = excluded.xp, updated_at = now() returning updated_at`, [u.id, json, xp]);
  return { ok: true, updatedAt: r.updated_at };
}

async function questions(req) {
  const u = await requireUser(req);
  const vq = await visibleQuestions(u);
  return { premium: vq.prem, total: vq.total, qv: vq.v, questions: vq.list };
}

// Một lượt gọi duy nhất khi mở app: tài khoản, cài đặt, tiến độ và (nếu cần) bộ đề
async function boot(req) {
  const u = await currentUser(req);
  const info = await publicInfo();
  if (!u) return { user: null, ...info };
  const [cls, vq, st] = await Promise.all([classOf(u), visibleQuestions(u), one(`select state from ${S}.user_state where user_id = $1`, [u.id])]);
  const out = { user: userView(u, cls), ...info, state: st ? st.state : null, qv: vq.v, total: vq.total };
  if (req.query.qv !== vq.v) out.qlist = vq.list;
  return out;
}

async function daily(req) {
  await requireUser(req);
  const all = await allQuestions();
  const day = vnDay();
  const r = rng(Number(day.replace(/-/g, '')) * 7919 + 17);
  const L = all.filter((x) => x.liet), N = (c) => all.filter((x) => x.ch === c && !x.liet);
  const set = [].concat(pick(L, 2, r), pick(N(1), 3, r), pick(N(5), 2, r), pick(N(6), 2, r), pick(N(2).concat(N(3), N(4)), 1, r));
  return { day, questions: set };
}

async function examStart(req) {
  const u = await requireUser(req);
  if (!isPremium(u)) {
    const s = await settings();
    const lim = Math.max(0, parseInt(s.free_exams_per_day, 10) || 0);
    const n = await one(`select count(*)::int as n from ${S}.exams where user_id = $1 and started_at >= $2`, [u.id, vnDayStartUtc()]);
    if (n.n >= lim) fail(402, `Gói miễn phí được thi thử ${lim} đề mỗi ngày. Nâng cấp Premium để thi không giới hạn.`);
  }
  const all = await allQuestions();
  const r = Math.random;
  let set = [];
  for (const [c, k] of EXAM.take) set = set.concat(pick(all.filter((x) => x.ch === c && !x.liet), k, r));
  set.splice(8, 0, pick(all.filter((x) => x.liet), 1, r)[0]);
  const examId = newId();
  const deadline = new Date(Date.now() + EXAM.minutes * 60e3);
  await q(`insert into ${S}.exams (id, user_id, qids, deadline) values ($1, $2, $3, $4)`, [examId, u.id, JSON.stringify(set.map((x) => x.id)), deadline.toISOString()]);
  return {
    id: examId, deadline, minutes: EXAM.minutes, pass: EXAM.pass,
    questions: set.map(({ id, ch, q: text, a, img, liet }) => ({ id, ch, q: text, a, img, liet }))
  };
}

async function examSubmit(req) {
  const u = await requireUser(req);
  const b = req.body || {};
  const ex = await one(`select * from ${S}.exams where id = $1 and user_id = $2`, [String(b.id || ''), u.id]);
  if (!ex) fail(404, 'Không tìm thấy bài thi');
  if (ex.submitted_at) fail(409, 'Bài thi này đã được nộp');
  if (Date.now() > new Date(ex.deadline).getTime() + 120e3) fail(410, 'Bài thi đã quá giờ nộp');
  const ans = (b.answers && typeof b.answers === 'object') ? b.answers : {};
  const all = await allQuestions();
  const byId = new Map(all.map((x) => [x.id, x]));
  const qids = ex.qids;
  let score = 0, lietOk = true;
  const review = qids.map((qid) => {
    const qq = byId.get(qid);
    const your = Number.isInteger(ans[qid]) ? ans[qid] : (Number.isInteger(Number(ans[qid])) ? Number(ans[qid]) : null);
    const ok = your === qq.c;
    if (ok) score++;
    if (qq.liet && !ok) lietOk = false;
    return { id: qid, c: qq.c, your, ok };
  });
  const pass = score >= EXAM.pass && lietOk;
  await q(`update ${S}.exams set submitted_at = now(), answers = $1, score = $2, pass = $3, liet_ok = $4 where id = $5`,
    [JSON.stringify(ans), score, pass, lietOk, ex.id]);
  return { score, pass, lietOk, total: qids.length, review };
}

async function examHistory(req) {
  const u = await requireUser(req);
  const rows = await q(`select id, started_at, submitted_at, score, pass, liet_ok from ${S}.exams
    where user_id = $1 and submitted_at is not null order by started_at desc limit 20`, [u.id]);
  return { exams: rows };
}

async function leaderboard(req) {
  const u = await requireUser(req);
  const scope = req.query.scope === 'class' && u.class_id ? 'class' : 'all';
  const where = scope === 'class' ? `and u.class_id = ${Number(u.class_id)}` : '';
  const rows = await q(`select u.id, u.name, s.xp from ${S}.user_state s join ${S}.users u on u.id = s.user_id
    where not u.locked and not u.guest and s.xp > 0 ${where} order by s.xp desc, s.updated_at asc limit 20`);
  const mine = await one(`select xp from ${S}.user_state where user_id = $1`, [u.id]);
  let rank = null;
  if (mine && mine.xp > 0) {
    const r = await one(`select count(*)::int + 1 as r from ${S}.user_state s join ${S}.users u on u.id = s.user_id
      where not u.locked and not u.guest and s.xp > $1 ${where}`, [mine.xp]);
    rank = r.r;
  }
  return { scope, top: rows.map((r, i) => ({ rank: i + 1, name: publicName(r.name), xp: r.xp, me: r.id === u.id })), me: { xp: mine ? mine.xp : 0, rank } };
}

async function aiExplain(req) {
  const u = await requireUser(req);
  if (!isPremium(u)) fail(402, 'Gia sư AI là tính năng của gói Premium');
  const qid = int((req.body || {}).qid, { min: 1, max: 100000, name: 'Mã câu hỏi' });
  const cached = await one(`select text, status from ${S}.ai_explain where qid = $1`, [qid]);
  if (cached) return { qid, text: cached.text, status: cached.status, cached: true };
  const qq = (await allQuestions()).find((x) => x.id === qid);
  if (!qq) fail(404, 'Không tìm thấy câu hỏi');
  const s = await settings();
  const lim = Math.max(1, parseInt(s.ai_daily_limit, 10) || 30);
  const used = await one(`insert into ${S}.ai_usage (user_id, day, n) values ($1, $2, 1)
    on conflict (user_id, day) do update set n = ${S}.ai_usage.n + 1 returning n`, [u.id, vnDay()]);
  if (used.n > lim && u.role !== 'admin') fail(429, `Bạn đã dùng hết ${lim} lượt hỏi gia sư AI hôm nay`);
  let r;
  try {
    r = await explainQuestion(qq, { req, model: s.ai_model });
  } catch (e) {
    await q(`update ${S}.ai_usage set n = greatest(n - 1, 0) where user_id = $1 and day = $2`, [u.id, vnDay()]);
    console.error('ai_explain', e);
    fail(503, 'Gia sư AI đang bận, vui lòng thử lại sau ít phút');
  }
  await q(`insert into ${S}.ai_explain (qid, text, status, model) values ($1, $2, 'ai', $3) on conflict (qid) do nothing`, [qid, r.text, r.model]);
  const saved = await one(`select text, status from ${S}.ai_explain where qid = $1`, [qid]);
  return { qid, text: saved.text, status: saved.status, cached: false };
}

// ---------- giáo viên / trung tâm ----------
async function teacherClasses(req) {
  const u = await requireRole(req, 'teacher', 'admin');
  const rows = await q(`select c.id, c.name, c.join_code, c.created_at, t.name as teacher,
      (select count(*)::int from ${S}.users s where s.class_id = c.id) as students
    from ${S}.classes c join ${S}.users t on t.id = c.teacher_id
    where c.teacher_id = $1 or $2 order by c.created_at desc`, [u.id, u.role === 'admin']);
  return { classes: rows, codeQuota: u.code_quota };
}

async function createClass(req) {
  const u = await requireRole(req, 'teacher', 'admin');
  const name = str((req.body || {}).name, { min: 2, max: 80, name: 'Tên lớp' });
  for (let i = 0; i < 5; i++) {
    const code = randomCode(6);
    const r = await q(`insert into ${S}.classes (name, teacher_id, join_code) values ($1, $2, $3) on conflict (join_code) do nothing returning id, name, join_code`, [name, u.id, code]);
    if (r.length) { await audit(u.id, 'class_create', { id: r[0].id, name }); return { cls: r[0] }; }
  }
  fail(500, 'Không tạo được mã lớp, vui lòng thử lại');
}

async function ownClass(u, id) {
  const c = await one(`select * from ${S}.classes where id = $1`, [id]);
  if (!c) fail(404, 'Không tìm thấy lớp');
  if (u.role !== 'admin' && c.teacher_id !== u.id) fail(403, 'Đây không phải lớp của bạn');
  return c;
}

async function deleteClass(req, p) {
  const u = await requireRole(req, 'teacher', 'admin');
  const c = await ownClass(u, int(p.id, { min: 1, name: 'Mã lớp' }));
  await tx([
    [`update ${S}.users set class_id = null where class_id = $1`, [c.id]],
    [`delete from ${S}.classes where id = $1`, [c.id]]
  ]);
  await audit(u.id, 'class_delete', { id: c.id, name: c.name });
  return { ok: true };
}

async function classStudents(req, p) {
  const u = await requireRole(req, 'teacher', 'admin');
  const c = await ownClass(u, int(p.id, { min: 1, name: 'Mã lớp' }));
  const all = await allQuestions();
  const lietIds = new Set(all.filter((x) => x.liet).map((x) => String(x.id)));
  const studs = await q(`select u.id, u.name, u.email, u.premium_until, u.role, u.last_seen, s.state
    from ${S}.users u left join ${S}.user_state s on s.user_id = u.id where u.class_id = $1 order by u.name`, [c.id]);
  const exams = studs.length ? await q(`select user_id, score, pass, started_at from ${S}.exams
    where submitted_at is not null and user_id = any($1::int[]) order by started_at desc`, [studs.map((s) => s.id)]) : [];
  return {
    cls: { id: c.id, name: c.name, join_code: c.join_code },
    students: studs.map((s) => {
      const ex = exams.filter((e) => e.user_id === s.id);
      return {
        id: s.id, name: s.name, email: s.email, lastSeen: s.last_seen,
        premium: isPremium(s), ...metrics(s.state, lietIds, all.length, ex),
        exams: ex.length, lastExams: ex.slice(0, 5).map((e) => ({ score: e.score, pass: e.pass, at: e.started_at }))
      };
    })
  };
}

async function removeStudent(req, p) {
  const u = await requireRole(req, 'teacher', 'admin');
  const sid = int(p.id, { min: 1, name: 'Mã học viên' });
  const s = await one(`select class_id from ${S}.users where id = $1`, [sid]);
  if (!s || !s.class_id) fail(404, 'Học viên không thuộc lớp nào');
  await ownClass(u, s.class_id);
  await q(`update ${S}.users set class_id = null where id = $1`, [sid]);
  return { ok: true };
}

async function makeCodes(u, count, days, note) {
  const codes = [];
  while (codes.length < count) {
    const c = randomCode(12).match(/.{4}/g).join('-');
    const r = await q(`insert into ${S}.codes (code, days, note, created_by) values ($1, $2, $3, $4) on conflict (code) do nothing returning code`, [c, days, note || null, u.id]);
    if (r.length) codes.push(c);
  }
  await audit(u.id, 'codes_create', { count, days, note });
  return codes;
}

async function teacherCreateCodes(req) {
  const u = await requireRole(req, 'teacher', 'admin');
  const b = req.body || {};
  const count = int(b.count, { min: 1, max: 200, name: 'Số lượng mã' });
  const days = int(b.days, { min: 1, max: 3650, name: 'Số ngày' });
  const note = b.note ? str(b.note, { max: 100, name: 'Ghi chú' }) : '';
  if (u.role !== 'admin') {
    const r = await one(`update ${S}.users set code_quota = code_quota - $1 where id = $2 and code_quota >= $1 returning code_quota`, [count, u.id]);
    if (!r) fail(403, `Hạn mức mã còn ${u.code_quota}. Liên hệ quản trị viên để được cấp thêm.`);
  }
  return { codes: await makeCodes(u, count, days, note) };
}

async function listCodes(req) {
  const u = await requireRole(req, 'teacher', 'admin');
  const mineOnly = u.role !== 'admin' || req.query.mine === '1';
  const status = req.query.status;
  const cond = [mineOnly ? `c.created_by = ${Number(u.id)}` : 'true'];
  if (status === 'unused') cond.push('c.used_by is null');
  if (status === 'used') cond.push('c.used_by is not null');
  const rows = await q(`select c.code, c.days, c.note, c.created_at, c.used_at, cu.name as created_by_name, uu.name as used_by_name, uu.email as used_by_email
    from ${S}.codes c left join ${S}.users cu on cu.id = c.created_by left join ${S}.users uu on uu.id = c.used_by
    where ${cond.join(' and ')} order by c.created_at desc limit 500`);
  return { codes: rows };
}

async function revokeCode(req, p) {
  const u = await requireRole(req, 'teacher', 'admin');
  const code = str(p.code, { min: 6, max: 20, name: 'Mã' }).toUpperCase();
  const r = await one(`delete from ${S}.codes where code = $1 and used_by is null and (created_by = $2 or $3) returning code`, [code, u.id, u.role === 'admin']);
  if (!r) fail(400, 'Không thu hồi được (mã không tồn tại, đã dùng hoặc không phải của bạn)');
  await audit(u.id, 'code_revoke', { code });
  return { ok: true };
}

// ---------- quản trị ----------
async function adminStats(req) {
  await requireRole(req, 'admin');
  const since = vnDayStartUtc();
  const u = await one(`select count(*)::int as total,
      count(*) filter (where role = 'student' and not guest)::int as students,
      count(*) filter (where guest)::int as guests,
      count(*) filter (where role = 'teacher')::int as teachers,
      count(*) filter (where premium_until > now())::int as premium,
      count(*) filter (where created_at > now() - interval '7 days')::int as new7,
      count(*) filter (where last_seen > now() - interval '1 day')::int as active1
    from ${S}.users`);
  const e = await one(`select count(*) filter (where started_at >= $1)::int as today,
      count(*) filter (where started_at > now() - interval '7 days')::int as week,
      count(*) filter (where started_at > now() - interval '7 days' and pass)::int as pass7,
      count(*) filter (where started_at > now() - interval '7 days' and submitted_at is not null)::int as done7
    from ${S}.exams`, [since]);
  const c = await one(`select count(*)::int as total, count(*) filter (where used_by is not null)::int as used,
      count(*) filter (where used_at > now() - interval '30 days')::int as used30 from ${S}.codes`);
  const a = await one(`select count(*)::int as total, count(*) filter (where status = 'approved')::int as approved from ${S}.ai_explain`);
  const days = await q(`select to_char((created_at + interval '7 hours')::date, 'YYYY-MM-DD') as d, count(*)::int as n
    from ${S}.users where created_at > now() - interval '14 days' group by 1 order by 1`);
  return { users: u, exams: e, codes: c, ai: a, signups: days };
}

async function adminUsers(req) {
  await requireRole(req, 'admin');
  const term = String(req.query.q || '').trim().slice(0, 100);
  const page = Math.max(0, parseInt(req.query.page, 10) || 0);
  const rows = await q(`select u.id, u.email, u.name, u.role, u.premium_until, u.code_quota, u.locked, u.created_at, u.last_seen, u.guest, c.name as class_name
    from ${S}.users u left join ${S}.classes c on c.id = u.class_id
    where ($1 = '' or u.email ilike '%' || $1 || '%' or u.name ilike '%' || $1 || '%')
    order by u.created_at desc limit 50 offset $2`, [term, page * 50]);
  return { users: rows, page };
}

async function adminUpdateUser(req, p) {
  const me = await requireRole(req, 'admin');
  const uid = int(p.id, { min: 1, name: 'Mã người dùng' });
  const b = req.body || {};
  const u = await one(`select * from ${S}.users where id = $1`, [uid]);
  if (!u) fail(404, 'Không tìm thấy người dùng');
  const out = { ok: true };
  if (b.role !== undefined) {
    if (!['student', 'teacher', 'admin'].includes(b.role)) fail(400, 'Vai trò không hợp lệ');
    if (uid === me.id && b.role !== 'admin') fail(400, 'Không thể tự bỏ quyền quản trị của chính mình');
    await q(`update ${S}.users set role = $1 where id = $2`, [b.role, uid]);
  }
  if (b.locked !== undefined) {
    if (uid === me.id) fail(400, 'Không thể tự khóa tài khoản của mình');
    await q(`update ${S}.users set locked = $1 where id = $2`, [!!b.locked, uid]);
    if (b.locked) await q(`delete from ${S}.sessions where user_id = $1`, [uid]);
  }
  if (b.addDays !== undefined) {
    const d = int(b.addDays, { min: 1, max: 3650, name: 'Số ngày' });
    await q(`update ${S}.users set premium_until = greatest(coalesce(premium_until, now()), now()) + ($1 || ' days')::interval where id = $2`, [String(d), uid]);
  }
  if (b.revokePremium) await q(`update ${S}.users set premium_until = null where id = $1`, [uid]);
  if (b.codeQuota !== undefined) {
    await q(`update ${S}.users set code_quota = $1 where id = $2`, [int(b.codeQuota, { min: 0, max: 100000, name: 'Hạn mức mã' }), uid]);
  }
  if (b.resetPassword) {
    const temp = randomCode(4) + '-' + randomCode(4).toLowerCase() + Math.floor(Math.random() * 90 + 10);
    await q(`update ${S}.users set pass_hash = $1 where id = $2`, [await hashPassword(temp), uid]);
    await q(`delete from ${S}.sessions where user_id = $1`, [uid]);
    out.tempPassword = temp;
  }
  const { resetPassword, ...logged } = b;
  await audit(me.id, 'user_update', { user: u.email, ...logged, resetPassword: !!resetPassword });
  return out;
}

async function adminCreateCodes(req) {
  const u = await requireRole(req, 'admin');
  const b = req.body || {};
  const count = int(b.count, { min: 1, max: 500, name: 'Số lượng mã' });
  const days = int(b.days, { min: 1, max: 3650, name: 'Số ngày' });
  const note = b.note ? str(b.note, { max: 100, name: 'Ghi chú' }) : '';
  return { codes: await makeCodes(u, count, days, note) };
}

async function adminQuestions(req) {
  await requireRole(req, 'admin');
  const term = String(req.query.q || '').trim().slice(0, 100);
  const ch = parseInt(req.query.ch, 10) || 0;
  const all = await allQuestions();
  let list = all;
  if (ch) list = list.filter((x) => x.ch === ch);
  if (term) {
    const n = Number(term);
    list = Number.isInteger(n) && n > 0 ? list.filter((x) => x.id === n) : list.filter((x) => (x.q + ' ' + x.a.join(' ')).toLowerCase().includes(term.toLowerCase()));
  }
  const ex = await q(`select qid, status from ${S}.ai_explain`);
  const em = new Map(ex.map((e) => [e.qid, e.status]));
  return { total: list.length, questions: list.slice(0, 100).map((x) => ({ ...x, ai: em.get(x.id) || null })) };
}

async function adminUpdateQuestion(req, p) {
  const u = await requireRole(req, 'admin');
  const qid = int(p.id, { min: 1, name: 'Mã câu hỏi' });
  const b = req.body || {};
  const text = str(b.q, { min: 5, max: 1500, name: 'Câu hỏi' });
  if (!Array.isArray(b.a) || b.a.length < 2 || b.a.length > 4) fail(400, 'Câu hỏi cần từ 2 đến 4 phương án');
  const a = b.a.map((t, i) => str(t, { min: 1, max: 800, name: `Phương án ${i + 1}` }));
  const c = int(b.c, { min: 1, max: a.length, name: 'Đáp án đúng' });
  const ch = int(b.ch, { min: 1, max: 6, name: 'Chương' });
  const r = await one(`update ${S}.qbank set q = $1, a = $2, c = $3, liet = $4, ch = $5 where id = $6 returning id`, [text, JSON.stringify(a), c, !!b.liet, ch, qid]);
  if (!r) fail(404, 'Không tìm thấy câu hỏi');
  invalidateQ();
  await audit(u.id, 'question_update', { id: qid, c, liet: !!b.liet, ch });
  return { ok: true };
}

async function adminExplanations(req) {
  await requireRole(req, 'admin');
  const st = req.query.status;
  const rows = await q(`select e.qid, e.text, e.status, e.model, e.updated_at, b.q, b.a, b.c, b.img
    from ${S}.ai_explain e join ${S}.qbank b on b.id = e.qid
    where ($1 = '' or e.status = $1) order by e.status asc, e.updated_at desc limit 200`, [st === 'ai' || st === 'approved' ? st : '']);
  return { items: rows };
}

async function adminSaveExplanation(req, p) {
  const u = await requireRole(req, 'admin');
  const qid = int(p.qid, { min: 1, name: 'Mã câu hỏi' });
  const b = req.body || {};
  const text = str(b.text, { min: 10, max: 4000, name: 'Lời giải thích' });
  const status = b.status === 'approved' ? 'approved' : 'ai';
  const exists = await one(`select id from ${S}.qbank where id = $1`, [qid]);
  if (!exists) fail(404, 'Không tìm thấy câu hỏi');
  await q(`insert into ${S}.ai_explain (qid, text, status, model, updated_by, updated_at) values ($1, $2, $3, 'admin', $4, now())
    on conflict (qid) do update set text = excluded.text, status = excluded.status, updated_by = excluded.updated_by, updated_at = now()`, [qid, text, status, u.id]);
  await audit(u.id, 'explain_save', { qid, status });
  return { ok: true };
}

async function adminGenerateExplanation(req, p) {
  const u = await requireRole(req, 'admin');
  const qid = int(p.qid, { min: 1, name: 'Mã câu hỏi' });
  const qq = (await allQuestions()).find((x) => x.id === qid);
  if (!qq) fail(404, 'Không tìm thấy câu hỏi');
  const s = await settings();
  let r;
  try { r = await explainQuestion(qq, { req, model: s.ai_model }); } catch (e) { fail(503, 'AI lỗi: ' + String(e.message || e).slice(0, 200)); }
  await q(`insert into ${S}.ai_explain (qid, text, status, model, updated_by, updated_at) values ($1, $2, 'ai', $3, $4, now())
    on conflict (qid) do update set text = excluded.text, status = 'ai', model = excluded.model, updated_by = excluded.updated_by, updated_at = now()`, [qid, r.text, r.model, u.id]);
  await audit(u.id, 'explain_generate', { qid });
  return { ok: true, text: r.text };
}

async function adminDeleteExplanation(req, p) {
  const u = await requireRole(req, 'admin');
  const qid = int(p.qid, { min: 1, name: 'Mã câu hỏi' });
  await q(`delete from ${S}.ai_explain where qid = $1`, [qid]);
  await audit(u.id, 'explain_delete', { qid });
  return { ok: true };
}

async function adminGetSettings(req) {
  await requireRole(req, 'admin');
  const s = await settings();
  delete s.ai_probe;
  return { settings: s };
}

async function adminSaveSettings(req) {
  const u = await requireRole(req, 'admin');
  const b = req.body || {};
  const vals = {
    brand_name: str(b.brand_name ?? DEFAULT_SETTINGS.brand_name, { min: 2, max: 40, name: 'Tên thương hiệu' }),
    price_text: str(b.price_text ?? '', { max: 1000, name: 'Bảng giá' }),
    contact_text: str(b.contact_text ?? '', { max: 1000, name: 'Thông tin liên hệ' }),
    free_exams_per_day: String(int(b.free_exams_per_day ?? 1, { min: 0, max: 20, name: 'Số đề miễn phí/ngày' })),
    ai_daily_limit: String(int(b.ai_daily_limit ?? 30, { min: 1, max: 1000, name: 'Lượt AI/ngày' })),
    ai_model: str(b.ai_model ?? DEFAULT_SETTINGS.ai_model, { min: 3, max: 80, name: 'Mô hình AI' })
  };
  if (!/^[a-z0-9-]+\/[A-Za-z0-9._:-]+$/.test(vals.ai_model)) fail(400, 'Tên mô hình AI không hợp lệ (dạng hang/mo-hinh)');
  for (const [k, v] of Object.entries(vals)) {
    await q(`insert into ${S}.settings (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v`, [k, v]);
  }
  invalidateS();
  await audit(u.id, 'settings_update', vals);
  return { ok: true };
}

async function adminAudit(req) {
  await requireRole(req, 'admin');
  const rows = await q(`select a.id, a.action, a.detail, a.at, u.email from ${S}.audit a left join ${S}.users u on u.id = a.user_id order by a.id desc limit 150`);
  return { items: rows };
}

// ---------- bảng định tuyến ----------
export const ROUTES = [
  ['GET', '/health', health],
  ['GET', '/me', me],
  ['GET', '/boot', boot],
  ['POST', '/auth/register', register],
  ['POST', '/auth/login', login],
  ['POST', '/auth/logout', logout],
  ['POST', '/auth/guest', guest],
  ['POST', '/me/claim', claim],
  ['POST', '/me/password', changePassword],
  ['POST', '/me/profile', updateProfile],
  ['POST', '/me/delete', deleteAccount],
  ['POST', '/me/redeem', redeem],
  ['POST', '/me/join', joinClass],
  ['POST', '/me/leave', leaveClass],
  ['GET', '/state', getState],
  ['PUT', '/state', putState],
  ['GET', '/questions', questions],
  ['GET', '/daily', daily],
  ['POST', '/exam/start', examStart],
  ['POST', '/exam/submit', examSubmit],
  ['GET', '/exam/history', examHistory],
  ['GET', '/leaderboard', leaderboard],
  ['POST', '/ai/explain', aiExplain],
  ['GET', '/teacher/classes', teacherClasses],
  ['POST', '/teacher/classes', createClass],
  ['POST', '/teacher/classes/:id/delete', deleteClass],
  ['GET', '/teacher/classes/:id/students', classStudents],
  ['POST', '/teacher/students/:id/remove', removeStudent],
  ['GET', '/codes', listCodes],
  ['POST', '/teacher/codes', teacherCreateCodes],
  ['POST', '/codes/:code/revoke', revokeCode],
  ['GET', '/admin/stats', adminStats],
  ['GET', '/admin/users', adminUsers],
  ['POST', '/admin/users/:id', adminUpdateUser],
  ['POST', '/admin/codes', adminCreateCodes],
  ['GET', '/admin/questions', adminQuestions],
  ['POST', '/admin/questions/:id', adminUpdateQuestion],
  ['GET', '/admin/explanations', adminExplanations],
  ['POST', '/admin/explanations/:qid', adminSaveExplanation],
  ['POST', '/admin/explanations/:qid/generate', adminGenerateExplanation],
  ['POST', '/admin/explanations/:qid/delete', adminDeleteExplanation],
  ['GET', '/admin/settings', adminGetSettings],
  ['POST', '/admin/settings', adminSaveSettings],
  ['GET', '/admin/audit', adminAudit]
];
