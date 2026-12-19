import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { q, one } from './db.js';
import { fail, sha256 } from './util.js';

const S = 'laixe';
const COOKIE = 'lx_s';
const SESSION_DAYS = 30;

function scryptAsync(pw, salt) {
  return new Promise((res, rej) => scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
}

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt);
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw, stored) {
  const [v, s, h] = String(stored).split('$');
  if (v !== 's1' || !s || !h) return false;
  const key = await scryptAsync(pw, Buffer.from(s, 'base64'));
  const exp = Buffer.from(h, 'base64');
  return exp.length === key.length && timingSafeEqual(exp, key);
}

export function checkPasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 8) fail(400, 'Mật khẩu phải có ít nhất 8 ký tự');
  if (pw.length > 128) fail(400, 'Mật khẩu tối đa 128 ký tự');
  if (!/[A-Za-zÀ-ỹ]/.test(pw) || !/\d/.test(pw)) fail(400, 'Mật khẩu cần có cả chữ và số');
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const secure = () => process.env.NODE_ENV !== 'development';

export async function createSession(res, userId) {
  const token = randomBytes(32).toString('base64url');
  await q(`insert into ${S}.sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), userId]);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure() ? '; Secure' : ''}`);
}

export async function destroySession(req, res) {
  const t = parseCookies(req)[COOKIE];
  if (t) await q(`delete from ${S}.sessions where token_hash = $1`, [sha256(t)]);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure() ? '; Secure' : ''}`);
}

export async function currentUser(req) {
  if (req._user !== undefined) return req._user;
  const t = parseCookies(req)[COOKIE];
  let u = null;
  if (t && t.length >= 20 && t.length <= 100) {
    u = await one(`select u.id, u.email, u.name, u.role, u.premium_until, u.class_id, u.code_quota, u.locked, u.guest, u.last_seen
      from ${S}.sessions s join ${S}.users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`, [sha256(t)]);
    if (u && u.locked) u = null;
    if (u && (!u.last_seen || Date.now() - new Date(u.last_seen).getTime() > 10 * 60e3)) {
      await q(`update ${S}.users set last_seen = now() where id = $1`, [u.id]);
    }
  }
  req._user = u;
  return u;
}

export function isPremium(u) {
  return !!u && (u.role === 'admin' || u.role === 'teacher' || (u.premium_until && new Date(u.premium_until) > new Date()));
}

export async function requireUser(req) {
  const u = await currentUser(req);
  if (!u) fail(401, 'Bạn cần đăng nhập');
  return u;
}

export async function requireRole(req, ...roles) {
  const u = await requireUser(req);
  if (!roles.includes(u.role)) fail(403, 'Bạn không có quyền thực hiện thao tác này');
  return u;
}

// Chặn đăng nhập dò mật khẩu: tối đa 8 lần sai/15 phút theo email, 40 lần theo IP
export async function checkLoginRate(email, ip) {
  const r = await one(`select
      count(*) filter (where k = $1)::int as e,
      count(*) filter (where k = $2)::int as i
    from ${S}.login_fail where at > now() - interval '15 minutes' and k in ($1, $2)`, ['e:' + email, 'ip:' + ip]);
  if (r.e >= 8 || r.i >= 40) fail(429, 'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.');
}

export async function recordLoginFail(email, ip) {
  await q(`insert into ${S}.login_fail (k) values ($1), ($2)`, ['e:' + email, 'ip:' + ip]);
  await q(`delete from ${S}.login_fail where at < now() - interval '1 day'`);
}

export async function clearLoginFail(email) {
  await q(`delete from ${S}.login_fail where k = $1`, ['e:' + email]);
}

export async function audit(userId, action, detail = null) {
  await q(`insert into ${S}.audit (user_id, action, detail) values ($1, $2, $3)`, [userId, action, detail ? JSON.stringify(detail) : null]);
}
