import { randomBytes, createHash } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// Mã dễ đọc, bỏ ký tự dễ nhầm (0/O, 1/I/L)
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(len) {
  const b = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[b[i] % ALPHA.length];
  return s;
}

export const id = () => randomBytes(12).toString('base64url');

// Ngày theo giờ Việt Nam (UTC+7) dạng YYYY-MM-DD
export function vnDay(d = new Date()) {
  return new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
}

export function str(v, { min = 0, max = 200, name = 'Giá trị' } = {}) {
  if (typeof v !== 'string') fail(400, `${name} không hợp lệ`);
  const s = v.trim();
  if (s.length < min) fail(400, `${name} phải có ít nhất ${min} ký tự`);
  if (s.length > max) fail(400, `${name} tối đa ${max} ký tự`);
  return s;
}

export function int(v, { min = -Infinity, max = Infinity, name = 'Số' } = {}) {
  const n = typeof v === 'string' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${name} phải là số nguyên từ ${min} đến ${max}`);
  return n;
}

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export function clientIp(req) {
  const f = req.headers['x-forwarded-for'];
  return (typeof f === 'string' && f.split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
}

// Rút gọn tên khi hiển thị công khai (bảng xếp hạng): "Nguyễn Văn An" -> "An N."
export function publicName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Học viên';
  if (parts.length === 1) return parts[0];
  return `${parts[parts.length - 1]} ${parts[0][0]}.`;
}
