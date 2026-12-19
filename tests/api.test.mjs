// Kiểm thử API đầu-cuối trên máy chủ cục bộ: node tests/api.test.mjs http://localhost:3100
const BASE = process.argv[2] || 'http://localhost:3100';
let pass = 0, failN = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { failN++; console.log('FAIL:', msg); } };

function client() {
  let cookie = '';
  return async (method, path, body, extra = {}) => {
    const r = await fetch(BASE + '/api' + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), Origin: BASE, ...extra },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let j = null; try { j = await r.json(); } catch {}
    return { s: r.status, j };
  };
}

const rnd = Math.random().toString(36).slice(2, 8);
const admin = client(), stu = client(), tea = client(), anon = client();

// Đăng ký và kiểm tra dữ liệu đầu vào
let r = await stu('POST', '/auth/register', { name: 'Nguyễn Văn An', email: `an${rnd}@test.vn`, password: 'abc' });
ok(r.s === 400, 'weak password rejected');
r = await stu('POST', '/auth/register', { name: 'Nguyễn Văn An', email: `bad-email`, password: 'matkhau123' });
ok(r.s === 400, 'bad email rejected');
r = await stu('POST', '/auth/register', { name: 'Nguyễn Văn An', email: `an${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 200 && r.j.user.role === 'student' && !r.j.user.premium, 'student register ' + JSON.stringify(r.j));
r = await anon('POST', '/auth/register', { name: 'X Y', email: `an${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 409, 'duplicate email');
r = await admin('POST', '/auth/register', { name: 'Quản Trị', email: 'admin@test.vn', password: 'quantri123' });
if (r.s === 409) r = await admin('POST', '/auth/login', { email: 'admin@test.vn', password: 'quantri123' });
ok(r.s === 200 && r.j.user.role === 'admin', 'admin bootstrap ' + JSON.stringify(r.j));

// Phiên đăng nhập
r = await stu('GET', '/me');
ok(r.j.user && r.j.user.email === `an${rnd}@test.vn`, 'me works');
r = await anon('GET', '/questions');
ok(r.s === 401, 'questions require login');

// Gói miễn phí: chỉ chương 1-2 và câu điểm liệt
r = await stu('GET', '/questions');
ok(r.s === 200 && !r.j.premium && r.j.questions.every((x) => x.ch <= 2 || x.liet) && r.j.questions.length < 600, 'free subset ' + r.j.questions.length);

// Thi thử: chấm trên máy chủ, giới hạn 1 đề/ngày cho gói miễn phí
r = await stu('POST', '/exam/start', {});
ok(r.s === 200 && r.j.questions.length === 30 && r.j.questions.every((x) => x.c === undefined), 'exam start hides answers');
const ex = r.j;
ok(ex.questions.filter((x) => x.liet).length >= 1, 'exam has a liet question');
r = await stu('POST', '/exam/start', {});
ok(r.s === 200, 'second free exam allowed (2/day)');
r = await stu('POST', '/exam/start', {});
ok(r.s === 402, 'free exam limit enforced (2/day)');
const qs = (await admin('GET', '/questions')).j.questions;
const byId = new Map(qs.map((x) => [x.id, x]));
const answers = {};
ex.questions.forEach((x, i) => { answers[x.id] = i < 28 ? byId.get(x.id).c : (byId.get(x.id).c % byId.get(x.id).a.length) + 1; });
r = await stu('POST', '/exam/submit', { id: ex.id, answers });
ok(r.s === 200 && r.j.score >= 27 && r.j.review.length === 30, 'exam graded ' + JSON.stringify(r.j && r.j.score));
r = await stu('POST', '/exam/submit', { id: ex.id, answers });
ok(r.s === 409, 'cannot resubmit');
r = await anon('POST', '/exam/submit', { id: ex.id, answers });
ok(r.s === 401, 'anon cannot submit');

// Phân quyền
r = await stu('GET', '/admin/stats');
ok(r.s === 403, 'student blocked from admin');
r = await stu('POST', '/teacher/classes', { name: 'Lớp A' });
ok(r.s === 403, 'student blocked from teacher');
r = await stu('POST', '/ai/explain', { qid: 19 });
ok(r.s === 402, 'AI requires premium');

// CSRF: chặn yêu cầu từ trang khác và yêu cầu không phải JSON
r = await stu('POST', '/me/profile', { name: 'Hacker' }, { Origin: 'https://evil.example' });
ok(r.s === 403, 'cross-origin blocked');
r = await fetch(BASE + '/api/me/profile', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'name=x' });
ok(r.status === 415, 'non-JSON blocked');

// Quản trị tạo mã, học viên kích hoạt
r = await admin('POST', '/admin/codes', { count: 3, days: 90, note: 'test' });
ok(r.s === 200 && r.j.codes.length === 3 && /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r.j.codes[0]), 'admin creates codes');
const codes = r.j.codes;
r = await stu('POST', '/me/redeem', { code: 'ZZZZ-ZZZZ-ZZZZ' });
ok(r.s === 400, 'wrong code rejected');
r = await stu('POST', '/me/redeem', { code: codes[0].toLowerCase().replace(/-/g, ' ') });
ok(r.s === 200 && r.j.days === 90, 'redeem with loose formatting');
r = await anon('POST', '/auth/register', { name: 'Trần Thị Bình', email: `binh${rnd}@test.vn`, password: 'matkhau123' });
r = await anon('POST', '/me/redeem', { code: codes[0] });
ok(r.s === 400 && /đã được sử dụng/.test(r.j.error), 'code single-use');
r = await stu('GET', '/me');
ok(r.j.user.premium, 'student now premium');
r = await stu('GET', '/questions');
ok(r.j.questions.length === 600, 'premium gets all 600');
r = await stu('POST', '/exam/start', {});
ok(r.s === 200, 'premium unlimited exams');

// Gia sư AI (giả lập), có lưu đệm
r = await stu('POST', '/ai/explain', { qid: 19 });
ok(r.s === 200 && r.j.text.includes('Đáp án đúng') && r.j.cached === false, 'AI explain ' + JSON.stringify(r.j));
r = await stu('POST', '/ai/explain', { qid: 19 });
ok(r.s === 200 && r.j.cached === true, 'AI explain cached');

// Đồng bộ tiến độ và xếp hạng
r = await stu('PUT', '/state', { state: { done: { 19: { ok: true, w: 0, n: 1 }, 20: { ok: true, w: 0, n: 1 } }, xp: 120 } });
ok(r.s === 200, 'state saved');
r = await stu('GET', '/state');
ok(r.j.state && r.j.state.xp === 120, 'state loaded');
r = await stu('PUT', '/state', { state: [] });
ok(r.s === 400, 'invalid state rejected');
r = await stu('GET', '/leaderboard');
ok(r.s === 200 && r.j.top.some((x) => x.me && x.name === 'An N.'), 'leaderboard ' + JSON.stringify(r.j.top.slice(0, 3)));

// Giáo viên: được cấp quyền, tạo lớp, phát mã theo hạn mức, xem học viên
r = await tea('POST', '/auth/register', { name: 'Thầy Tài', email: `tai${rnd}@test.vn`, password: 'giaovien123' });
const teacherId = r.j.user.id;
r = await admin('POST', `/admin/users/${teacherId}`, { role: 'teacher', codeQuota: 2 });
ok(r.s === 200, 'admin promotes teacher');
r = await tea('POST', '/teacher/classes', { name: 'Lớp B2 tháng 12' });
ok(r.s === 200 && /^[A-Z0-9]{6}$/.test(r.j.cls.join_code), 'teacher creates class');
const cls = r.j.cls;
r = await tea('POST', '/teacher/codes', { count: 3, days: 30 });
ok(r.s === 403, 'teacher quota enforced');
r = await tea('POST', '/teacher/codes', { count: 2, days: 30, note: 'Lớp tháng 12' });
ok(r.s === 200 && r.j.codes.length === 2, 'teacher codes within quota');
r = await stu('POST', '/me/join', { code: cls.join_code.toLowerCase() });
ok(r.s === 200 && r.j.cls.name === 'Lớp B2 tháng 12', 'student joins class');
r = await tea('GET', `/teacher/classes/${cls.id}/students`);
ok(r.s === 200 && r.j.students.length === 1 && r.j.students[0].correct === 2 && r.j.students[0].exams >= 1, 'teacher sees progress ' + JSON.stringify(r.j.students && r.j.students[0]));
r = await stu('GET', `/teacher/classes/${cls.id}/students`);
ok(r.s === 403, 'student cannot view class');
r = await tea('GET', '/codes');
ok(r.s === 200 && r.j.codes.length === 2, 'teacher sees only own codes');
r = await tea('POST', `/codes/${codes[1]}/revoke`, {});
ok(r.s === 400, 'teacher cannot revoke admin code');
r = await admin('POST', `/codes/${codes[1]}/revoke`, {});
ok(r.s === 200, 'admin revokes unused code');

// Quản trị: thống kê, người dùng, câu hỏi, giải thích, cài đặt, nhật ký
r = await admin('GET', '/admin/stats');
ok(r.s === 200 && r.j.users.total >= 3 && r.j.codes.used >= 1, 'stats');
r = await admin('GET', '/admin/users?q=' + rnd);
ok(r.s === 200 && r.j.users.length >= 3, 'user search');
const stuId = (await stu('GET', '/me')).j.user.id;
r = await admin('POST', `/admin/users/${stuId}`, { resetPassword: true });
ok(r.s === 200 && r.j.tempPassword, 'reset password');
r = await stu('GET', '/me');
ok(r.j.user === null, 'sessions revoked after reset');
r = await stu('POST', '/auth/login', { email: `an${rnd}@test.vn`, password: r.j && 'wrong' });
ok(r.s === 401, 'old login fails');
const temp = (await admin('POST', `/admin/users/${stuId}`, { resetPassword: true })).j.tempPassword;
r = await stu('POST', '/auth/login', { email: `an${rnd}@test.vn`, password: temp });
ok(r.s === 200, 'login with temp password');
r = await admin('POST', `/admin/users/${stuId}`, { locked: true });
r = await stu('GET', '/me');
ok(r.j.user === null, 'locked user logged out');
r = await stu('POST', '/auth/login', { email: `an${rnd}@test.vn`, password: temp });
ok(r.s === 403, 'locked user cannot login');
await admin('POST', `/admin/users/${stuId}`, { locked: false });
r = await stu('POST', '/auth/login', { email: `an${rnd}@test.vn`, password: temp });
ok(r.s === 200, 'unlocked user can login again');
const adminId = (await admin('GET', '/me')).j.user.id;
r = await admin('POST', `/admin/users/${adminId}`, { role: 'student' });
ok(r.s === 400, 'admin cannot demote self');

r = await admin('GET', '/admin/questions?q=19');
ok(r.s === 200 && r.j.questions[0].id === 19 && r.j.questions[0].ai === 'ai', 'question search');
const q19 = r.j.questions[0];
r = await admin('POST', '/admin/questions/19', { ...q19, q: q19.q + ' ' });
ok(r.s === 200, 'question update');
r = await admin('POST', '/admin/questions/19', { ...q19, c: 9 });
ok(r.s === 400, 'question invalid answer rejected');
r = await admin('POST', '/admin/explanations/19', { text: 'Lời giải đã duyệt: rải vật sắc nhọn gây nguy hiểm.', status: 'approved' });
ok(r.s === 200, 'approve explanation');
r = await stu('POST', '/ai/explain', { qid: 19 });
ok(r.j.status === 'approved', 'student sees approved explanation');
r = await admin('POST', '/admin/settings', { brand_name: 'HọcLái600', price_text: 'Premium 90 ngày', contact_text: 'Zalo 09xx', free_exams_per_day: 2, ai_daily_limit: 20, ai_model: 'google/gemini-3-flash' });
ok(r.s === 200, 'settings saved');
r = await anon('GET', '/me');
ok(r.j.settings.price_text === 'Premium 90 ngày' && r.j.settings.free_exams_per_day === '2', 'public settings');
r = await admin('POST', '/admin/settings', { ai_model: 'bad model!' });
ok(r.s === 400, 'bad model rejected');
r = await admin('GET', '/admin/audit');
ok(r.s === 200 && r.j.items.some((x) => x.action === 'redeem'), 'audit log');

// Chống dò mật khẩu
const bad = client();
let last;
for (let i = 0; i < 9; i++) last = await bad('POST', '/auth/login', { email: `tai${rnd}@test.vn`, password: 'sai' + i });
ok(last.s === 429, 'login rate limited ' + last.s);

// Xóa tài khoản
const del = client();
await del('POST', '/auth/register', { name: 'Xóa Thử', email: `xoa${rnd}@test.vn`, password: 'matkhau123' });
r = await del('POST', '/me/delete', { password: 'sai' });
ok(r.s === 400, 'delete needs password');
r = await del('POST', '/me/delete', { password: 'matkhau123' });
ok(r.s === 200, 'account deleted');
r = await del('POST', '/auth/login', { email: `xoa${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 401, 'deleted account cannot login');

// Học thử một chạm (khách) rồi lưu tài khoản
const g = client();
r = await g('POST', '/auth/guest', {});
ok(r.s === 200 && r.j.user.guest && r.j.user.email === '', 'guest created');
r = await g('GET', '/questions');
ok(r.s === 200 && !r.j.premium && r.j.questions.length < 600, 'guest gets free subset');
r = await g('POST', '/exam/start', {});
ok(r.s === 200, 'guest can take exam');
r = await g('POST', '/me/redeem', { code: codes[2] });
ok(r.s === 400 && /lưu tài khoản/.test(r.j.error), 'guest must claim before redeem');
await g('PUT', '/state', { state: { done: { 1: { ok: true, w: 0, n: 1 } }, xp: 999999 } });
r = await stu('GET', '/leaderboard');
ok(!r.j.top.some((x) => x.xp === 999999), 'guests hidden from leaderboard');
r = await g('POST', '/me/claim', { name: 'Lê Văn Khách', email: `an${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 409, 'claim with taken email rejected');
r = await g('POST', '/me/claim', { name: 'Lê Văn Khách', email: `khach${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 200 && !r.j.user.guest && r.j.user.email === `khach${rnd}@test.vn`, 'guest claimed account');
r = await g('GET', '/state');
ok(r.j.state && r.j.state.done && r.j.state.done[1], 'progress kept after claim');
r = await g('POST', '/me/claim', { name: 'X Y', email: `k2${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 400, 'cannot claim twice');
r = await client()('POST', '/auth/login', { email: `khach${rnd}@test.vn`, password: 'matkhau123' });
ok(r.s === 200, 'claimed account can log in');

// Đăng xuất
r = await tea('POST', '/auth/logout', {});
r = await tea('GET', '/me');
ok(r.j.user === null, 'logout');

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
