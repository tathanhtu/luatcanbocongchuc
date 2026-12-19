// Trang giáo viên / trung tâm và trang quản trị. Chỉ tải khi người dùng có quyền.
import { api, $, $$, esc, fmtDate, toast, modal, setErr, header, ME, CH } from './app.js';

const ROLE = { student: 'Học viên', teacher: 'Giáo viên', admin: 'Quản trị' };
function csv(name, rows) {
  const body = rows.map((r) => r.map((v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
async function copy(text, label) {
  try { await navigator.clipboard.writeText(text); toast('Đã sao chép ' + (label || '')); }
  catch { modal({ title: 'Sao chép thủ công', html: `<textarea class="inp" readonly>${esc(text)}</textarea>`, cancel: '', ok: 'Xong' }); }
}
const ago = (d) => { if (!d) return 'chưa'; const m = (Date.now() - new Date(d)) / 60000; if (m < 60) return 'vừa xong'; if (m < 1440) return Math.floor(m / 60) + ' giờ trước'; return Math.floor(m / 1440) + ' ngày trước'; };
function tabs(list, cur, onPick) {
  return `<div class="tabs">${list.map(([k, t]) => `<button data-tab="${k}" class="${k === cur ? 'on' : ''}">${t}</button>`).join('')}</div>`;
}
function bindTabs(onPick) { $$('[data-tab]').forEach((b) => (b.onclick = () => onPick(b.dataset.tab))); }

function showCodes(codes, days) {
  modal({
    title: `Đã tạo ${codes.length} mã Premium ${days} ngày`, wide: true, cancel: 'Đóng', ok: 'Tải danh sách (CSV)',
    html: `<p class="muted" style="font-size:14px">Mỗi mã dùng được một lần. Học viên vào Tài khoản → Nâng cấp Premium để nhập mã.</p>
      <div class="qa code" style="max-height:260px;overflow:auto">${codes.map(esc).join('<br>')}</div>
      <button class="btn sm" id="cpa">Sao chép tất cả</button>`,
    onOk: () => { csv(`ma-premium-${days}-ngay.csv`, [['Mã kích hoạt', 'Số ngày'], ...codes.map((c) => [c, days])]); return false; }
  });
  $('#cpa').onclick = () => copy(codes.join('\n'), codes.length + ' mã');
}
async function codesPanel(el, isAdmin) {
  let status = '';
  const quota = isAdmin ? null : (await api('/teacher/classes')).codeQuota;
  el.innerHTML = `<div class="card"><b>Tạo mã kích hoạt Premium</b>${isAdmin ? '' : `<p class="muted" style="font-size:14px;margin:4px 0 0">Hạn mức còn lại: <b id="qt">${quota}</b> mã. Quản trị viên cấp thêm hạn mức khi trung tâm mua gói.</p>`}
   <form id="cg" class="grid3" style="margin-top:12px;align-items:end"><label class="fld"><span>Số lượng mã</span><input class="inp" name="count" type="number" min="1" max="${isAdmin ? 500 : 200}" value="10"></label>
    <label class="fld"><span>Số ngày Premium</span><input class="inp" name="days" type="number" min="1" max="3650" value="365"></label>
    <label class="fld"><span>Ghi chú (lô, lớp…)</span><input class="inp" name="note" maxlength="100"></label>
    <button class="btn p" style="margin-bottom:12px">Tạo mã</button></form></div>
   <h2>Danh sách mã</h2>
   <div class="nav" style="margin:0 0 10px">${tabs([['', 'Tất cả'], ['unused', 'Chưa dùng'], ['used', 'Đã dùng']], status)}<span class="sp"></span><button class="btn sm" id="ex">Xuất CSV</button></div>
   <div class="card" id="cl"><p class="muted">Đang tải…</p></div>`;
  let rows = [];
  const load = async () => {
    const r = await api('/codes?status=' + status + (isAdmin ? '' : '&mine=1'));
    rows = r.codes;
    $('#cl').innerHTML = rows.length ? `<div class="tscroll"><table class="tbl"><tr><th>Mã</th><th class="num">Ngày</th><th>Ghi chú</th>${isAdmin ? '<th>Người tạo</th>' : ''}<th>Tạo lúc</th><th>Trạng thái</th><th></th></tr>
      ${rows.map((c) => `<tr><td class="code">${esc(c.code)}</td><td class="num">${c.days}</td><td>${esc(c.note || '')}</td>${isAdmin ? `<td>${esc(c.created_by_name || '')}</td>` : ''}<td>${fmtDate(c.created_at)}</td>
       <td>${c.used_at ? `Đã dùng bởi ${esc(c.used_by_name || '')}<br><small class="muted">${esc(c.used_by_email || '')} · ${fmtDate(c.used_at)}</small>` : '<span class="chip">Chưa dùng</span>'}</td>
       <td>${c.used_at ? '' : `<button class="btn sm" data-cp="${esc(c.code)}">Chép</button> <button class="btn sm ghost" data-rv="${esc(c.code)}">Thu hồi</button>`}</td></tr>`).join('')}</table></div>` : '<p class="muted" style="margin:0">Chưa có mã nào.</p>';
    $$('[data-cp]').forEach((b) => (b.onclick = () => copy(b.dataset.cp, 'mã')));
    $$('[data-rv]').forEach((b) => (b.onclick = () => modal({ title: 'Thu hồi mã ' + b.dataset.rv + '?', html: '<p>Mã sẽ bị xóa và không dùng được nữa.</p>', ok: 'Thu hồi', okClass: 'r', onOk: async () => { await api('/codes/' + encodeURIComponent(b.dataset.rv) + '/revoke', { method: 'POST' }); toast('Đã thu hồi mã'); load(); } })));
  };
  $$('[data-tab]', el).forEach((b) => (b.onclick = () => { status = b.dataset.tab; $$('[data-tab]', el).forEach((x) => x.classList.toggle('on', x === b)); load(); }));
  $('#ex').onclick = () => csv('danh-sach-ma.csv', [['Mã', 'Số ngày', 'Ghi chú', 'Tạo lúc', 'Người dùng', 'Email', 'Dùng lúc'], ...rows.map((c) => [c.code, c.days, c.note, fmtDate(c.created_at), c.used_by_name, c.used_by_email, c.used_at ? fmtDate(c.used_at, 1) : ''])]);
  $('#cg').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, btn = $('button', f); btn.disabled = true;
    try {
      const body = { count: +f.count.value, days: +f.days.value, note: f.note.value.trim() };
      const r = await api(isAdmin ? '/admin/codes' : '/teacher/codes', { method: 'POST', body });
      showCodes(r.codes, body.days);
      if (!isAdmin) $('#qt').textContent = +$('#qt').textContent - r.codes.length;
      load();
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };
  load();
}

// =============== GIÁO VIÊN / TRUNG TÂM ===============
export async function teacher(tab = 'classes') {
  header('Lớp học & mã kích hoạt', 'Theo dõi học viên của trung tâm và phát mã Premium');
  $('#app').innerHTML = tabs([['classes', 'Lớp học'], ['codes', 'Mã kích hoạt']], tab) + '<div id="tp"></div>';
  bindTabs((t) => teacher(t));
  const el = $('#tp');
  if (tab === 'codes') return codesPanel(el, ME.role === 'admin');
  el.innerHTML = `<div class="card"><form id="nc" class="nav" style="margin:0"><input class="inp" name="name" placeholder="Tên lớp mới, ví dụ: B tháng 01/2027" maxlength="80" style="flex:1;min-width:200px"><button class="btn p">Tạo lớp</button></form></div><div id="cls" style="margin-top:12px"><p class="muted">Đang tải…</p></div>`;
  const load = async () => {
    const r = await api('/teacher/classes');
    $('#cls').innerHTML = r.classes.length ? `<div class="grid">${r.classes.map((c) => `<div class="card" style="margin:0"><b style="font-size:17px">${esc(c.name)}</b>
       <div class="muted" style="font-size:13px">${ME.role === 'admin' ? 'GV: ' + esc(c.teacher) + ' · ' : ''}${c.students} học viên · tạo ${fmtDate(c.created_at)}</div>
       <div class="qa" style="display:flex;align-items:center;gap:8px;margin:10px 0"><span>Mã lớp:</span><span class="code" style="font-size:20px">${esc(c.join_code)}</span><span class="sp"></span><button class="btn sm" data-cj="${esc(c.join_code)}">Chép</button></div>
       <div class="nav" style="margin:0"><button class="btn p sm" data-view="${c.id}">Xem học viên</button><span class="sp"></span><button class="btn sm ghost" data-delc="${c.id}" data-n="${esc(c.name)}">Xóa lớp</button></div></div>`).join('')}</div>`
      : '<div class="card"><p class="muted" style="margin:0">Chưa có lớp nào. Tạo lớp rồi gửi mã lớp cho học viên: học viên vào Tài khoản → Lớp học → nhập mã.</p></div>';
    $$('[data-cj]').forEach((b) => (b.onclick = () => copy(b.dataset.cj, 'mã lớp')));
    $$('[data-view]').forEach((b) => (b.onclick = () => classView(+b.dataset.view)));
    $$('[data-delc]').forEach((b) => (b.onclick = () => modal({ title: 'Xóa lớp ' + b.dataset.n + '?', html: '<p>Học viên sẽ rời lớp nhưng tài khoản và tiến độ của họ vẫn giữ nguyên.</p>', ok: 'Xóa lớp', okClass: 'r', onOk: async () => { await api(`/teacher/classes/${b.dataset.delc}/delete`, { method: 'POST' }); toast('Đã xóa lớp'); load(); } })));
  };
  $('#nc').onsubmit = async (e) => { e.preventDefault(); try { await api('/teacher/classes', { method: 'POST', body: { name: e.target.name.value.trim() } }); e.target.reset(); toast('Đã tạo lớp'); load(); } catch (err) { toast(err.message, true); } };
  load();
}
async function classView(id, sort = 'readiness') {
  header('Đang tải lớp…', '', () => teacher());
  $('#app').innerHTML = '<div class="boot"><div class="spin"></div></div>';
  let r;
  try { r = await api(`/teacher/classes/${id}/students`); } catch (e) { $('#app').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const st = r.students.slice().sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'vi') : (b[sort] ?? 0) - (a[sort] ?? 0));
  const ready = st.filter((s) => s.readiness >= 80).length;
  header('Lớp ' + r.cls.name, `${st.length} học viên · mã lớp ${r.cls.join_code}`, () => teacher());
  $('#app').innerHTML = `<div class="kpi"><div class="card"><b>${st.length}</b><span>học viên</span></div><div class="card"><b>${ready}</b><span>sẵn sàng thi (≥ 80%)</span></div>
    <div class="card"><b>${st.length ? Math.round(st.reduce((a, s) => a + s.readiness, 0) / st.length) : 0}%</b><span>mức sẵn sàng trung bình</span></div><div class="card"><b>${st.filter((s) => s.premium).length}</b><span>đã có Premium</span></div></div>
   <div class="nav"><span class="muted" style="font-size:14px">Sắp xếp:</span>${[['readiness', 'Sẵn sàng'], ['answered', 'Số câu đã làm'], ['xp', 'XP'], ['name', 'Tên']].map(([k, t]) => `<button class="btn sm ${k === sort ? 'p' : ''}" data-sort="${k}">${t}</button>`).join('')}<span class="sp"></span><button class="btn sm" id="exs">Xuất CSV</button></div>
   <div class="card" style="margin-top:12px">${st.length ? `<div class="tscroll"><table class="tbl"><tr><th>Học viên</th><th class="num">Sẵn sàng</th><th class="num">Đã làm</th><th class="num">Đúng</th><th class="num">Điểm liệt</th><th>Thi thử gần đây</th><th>Hoạt động</th><th></th></tr>
    ${st.map((s) => `<tr><td><b>${esc(s.name)}</b>${s.premium ? ' <span class="chip y">P</span>' : ''}<br><small class="muted">${esc(s.email)}</small></td><td class="num"><b style="color:${s.readiness >= 80 ? 'var(--ok)' : s.readiness >= 50 ? 'inherit' : 'var(--red)'}">${s.readiness}%</b></td>
     <td class="num">${s.answered}/600</td><td class="num">${s.correct}</td><td class="num">${s.lietOk}/${s.lietTotal}</td>
     <td>${s.lastExams.length ? s.lastExams.map((e) => `<span class="chip ${e.pass ? 'g' : 'l'}">${e.score}</span>`).join(' ') : '<span class="muted">chưa thi</span>'}</td><td>${ago(s.lastSeen)}</td>
     <td><button class="btn sm ghost" data-rm="${s.id}" data-n="${esc(s.name)}">Cho rời lớp</button></td></tr>`).join('')}</table></div>`
    : `<p class="muted" style="margin:0">Lớp chưa có học viên. Gửi mã lớp <b class="code">${esc(r.cls.join_code)}</b> cho học viên để họ tham gia.</p>`}</div>
   <p class="note">Mức sẵn sàng tính từ độ phủ câu đã làm, tỉ lệ đúng, câu điểm liệt và 3 lần thi thử gần nhất. Tiến độ cập nhật khi học viên học trên ứng dụng.</p>`;
  $$('[data-sort]').forEach((b) => (b.onclick = () => classView(id, b.dataset.sort)));
  $('#exs').onclick = () => csv(`lop-${r.cls.join_code}.csv`, [['Họ tên', 'Email', 'Sẵn sàng (%)', 'Đã làm', 'Đúng', 'Điểm liệt đúng', 'Số lần thi thử', 'Điểm gần đây', 'Premium', 'Hoạt động gần nhất'], ...st.map((s) => [s.name, s.email, s.readiness, s.answered, s.correct, `${s.lietOk}/${s.lietTotal}`, s.exams, s.lastExams.map((e) => e.score).join(' '), s.premium ? 'Có' : 'Không', fmtDate(s.lastSeen, 1)])]);
  $$('[data-rm]').forEach((b) => (b.onclick = () => modal({ title: `Cho ${b.dataset.n} rời lớp?`, html: '<p>Tài khoản và tiến độ của học viên vẫn giữ nguyên.</p>', ok: 'Cho rời lớp', okClass: 'r', onOk: async () => { await api(`/teacher/students/${b.dataset.rm}/remove`, { method: 'POST' }); toast('Đã cho rời lớp'); classView(id, sort); } })));
}

// =============== QUẢN TRỊ ===============
const ATABS = [['stats', 'Tổng quan'], ['users', 'Người dùng'], ['codes', 'Mã kích hoạt'], ['questions', 'Câu hỏi'], ['ai', 'Lời giải AI'], ['settings', 'Cài đặt'], ['audit', 'Nhật ký'], ['system', 'Hệ thống']];
export async function admin(tab = 'stats') {
  header('Quản trị', 'Người dùng, doanh thu mã kích hoạt, nội dung và cấu hình');
  $('#app').innerHTML = tabs(ATABS, tab) + '<div id="ap"><div class="boot"><div class="spin"></div></div></div>';
  bindTabs((t) => admin(t));
  const el = $('#ap');
  try {
    if (tab === 'stats') await aStats(el);
    if (tab === 'users') await aUsers(el);
    if (tab === 'codes') await codesPanel(el, true);
    if (tab === 'questions') await aQuestions(el);
    if (tab === 'ai') await aAI(el);
    if (tab === 'settings') await aSettings(el);
    if (tab === 'audit') await aAudit(el);
    if (tab === 'system') await aSystem(el);
  } catch (e) { el.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
}
async function aStats(el) {
  const r = await api('/admin/stats');
  const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() + 7 * 3600e3 - i * 86400e3); days.push(d.toISOString().slice(0, 10)); }
  const m = new Map(r.signups.map((x) => [x.d, x.n])), mx = Math.max(1, ...days.map((d) => m.get(d) || 0));
  const k = (v, t) => `<div class="card"><b>${v}</b><span>${t}</span></div>`;
  el.innerHTML = `<div class="kpi">${k(r.users.total, 'tài khoản')}${k(r.users.premium, 'đang Premium')}${k(r.users.active1, 'hoạt động 24 giờ qua')}${k(r.users.new7, 'đăng ký mới 7 ngày')}</div>
   <div class="kpi" style="margin-top:10px">${k(r.exams.today, 'đề thi thử hôm nay')}${k(r.exams.week, 'đề thi thử 7 ngày')}${k(r.exams.done7 ? Math.round((r.exams.pass7 * 100) / r.exams.done7) + '%' : '–', 'tỉ lệ đạt 7 ngày')}${k(r.codes.used30, 'mã kích hoạt dùng 30 ngày')}</div>
   <h2>Đăng ký mới 14 ngày</h2><div class="card"><div class="bars">${days.map((d) => `<div style="height:${((m.get(d) || 0) * 100) / mx}%"><span>${m.get(d) || ''}</span></div>`).join('')}</div><div class="blabels">${days.map((d) => `<span>${d.slice(8)}</span>`).join('')}</div></div>
   <h2>Tóm tắt</h2><div class="card"><div class="tscroll"><table class="tbl">
    <tr><td>Học viên đã đăng ký / Đang học thử / Giáo viên</td><td class="num">${r.users.students} / ${r.users.guests} / ${r.users.teachers}</td></tr>
    <tr><td>Mã kích hoạt đã tạo / đã dùng</td><td class="num">${r.codes.total} / ${r.codes.used}</td></tr>
    <tr><td>Lời giải AI đã lưu / đã duyệt</td><td class="num">${r.ai.total} / ${r.ai.approved}</td></tr></table></div></div>`;
}
async function aUsers(el, q = '', page = 0) {
  el.innerHTML = `<form id="us" class="nav" style="margin:0 0 12px"><input class="inp" name="q" value="${esc(q)}" placeholder="Tìm theo tên hoặc email" style="flex:1;min-width:200px"><button class="btn p">Tìm</button></form><div class="card" id="ul"><p class="muted">Đang tải…</p></div>`;
  $('#us').onsubmit = (e) => { e.preventDefault(); aUsers(el, e.target.q.value.trim(), 0); };
  const r = await api(`/admin/users?q=${encodeURIComponent(q)}&page=${page}`);
  $('#ul').innerHTML = (r.users.length ? `<div class="tscroll"><table class="tbl"><tr><th>Người dùng</th><th>Vai trò</th><th>Premium đến</th><th>Lớp</th><th>Đăng ký</th><th>Hoạt động</th><th></th></tr>
    ${r.users.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.locked ? ' <span class="chip l">Đã khóa</span>' : ''}${u.guest ? ' <span class="chip">Học thử</span>' : ''}<br><small class="muted">${u.guest ? 'chưa lưu tài khoản' : esc(u.email)}</small></td><td>${ROLE[u.role]}${u.role === 'teacher' ? `<br><small class="muted">hạn mức ${u.code_quota} mã</small>` : ''}</td>
      <td>${u.premium_until && new Date(u.premium_until) > new Date() ? fmtDate(u.premium_until) : '<span class="muted">–</span>'}</td><td>${esc(u.class_name || '')}</td><td>${fmtDate(u.created_at)}</td><td>${ago(u.last_seen)}</td>
      <td><button class="btn sm" data-u='${esc(JSON.stringify(u))}'>Quản lý</button></td></tr>`).join('')}</table></div>` : '<p class="muted" style="margin:0">Không có người dùng phù hợp.</p>') +
    `<div class="nav">${page ? '<button class="btn sm" id="pp">← Trang trước</button>' : ''}<span class="sp"></span>${r.users.length === 50 ? '<button class="btn sm" id="np">Trang sau →</button>' : ''}</div>`;
  if ($('#pp')) $('#pp').onclick = () => aUsers(el, q, page - 1);
  if ($('#np')) $('#np').onclick = () => aUsers(el, q, page + 1);
  $$('[data-u]').forEach((b) => (b.onclick = () => manageUser(JSON.parse(b.dataset.u), () => aUsers(el, q, page))));
}
function manageUser(u, reload) {
  const self = u.id === ME.id;
  const m = modal({
    title: u.name, wide: true, cancel: 'Đóng', noOk: true,
    html: `<p class="muted" style="margin-top:-6px">${esc(u.email)} · đăng ký ${fmtDate(u.created_at)}</p>
     <div class="grid"><label class="fld"><span>Vai trò</span><select class="inp" id="mr" ${self ? 'disabled' : ''}>${Object.entries(ROLE).map(([k, t]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="fld"><span>Hạn mức tạo mã (giáo viên)</span><input class="inp" id="mq" type="number" min="0" value="${u.code_quota}"></label></div>
     <button class="btn sm p" id="ms">Lưu vai trò và hạn mức</button>
     <h2 style="font-size:16px">Premium</h2><p style="margin:0 0 8px">${u.premium_until && new Date(u.premium_until) > new Date() ? 'Đang có Premium đến ' + fmtDate(u.premium_until) : 'Chưa có Premium'}</p>
     <div class="nav" style="margin:0"><input class="inp" id="md" type="number" min="1" max="3650" value="90" style="width:110px"><button class="btn sm g" id="ma">Cộng thêm ngày</button><button class="btn sm ghost" id="mx">Thu hồi Premium</button></div>
     <h2 style="font-size:16px">Bảo mật</h2>
     <div class="nav" style="margin:0"><button class="btn sm" id="mp">Cấp mật khẩu tạm</button>${self ? '' : `<button class="btn sm ${u.locked ? 'g' : 'r'}" id="ml">${u.locked ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}</button>`}</div>
     <div id="mt"></div>`
  });
  const c = m.card, upd = async (body, msg) => { try { const r = await api('/admin/users/' + u.id, { method: 'POST', body }); toast(msg); return r; } catch (e) { setErr(c, e.message); throw e; } };
  $('#ms', c).onclick = async () => { const body = { codeQuota: +$('#mq', c).value }; if (!self) body.role = $('#mr', c).value; await upd(body, 'Đã lưu'); m.close(); reload(); };
  $('#ma', c).onclick = async () => { await upd({ addDays: +$('#md', c).value }, 'Đã cộng ngày Premium'); m.close(); reload(); };
  $('#mx', c).onclick = async () => { await upd({ revokePremium: true }, 'Đã thu hồi Premium'); m.close(); reload(); };
  $('#mp', c).onclick = async () => {
    const r = await upd({ resetPassword: true }, 'Đã cấp mật khẩu tạm');
    $('#mt', c).innerHTML = `<div class="qa" style="margin-top:12px">Mật khẩu tạm (chỉ hiện một lần): <span class="code" style="font-size:18px">${esc(r.tempPassword)}</span><br><small class="muted">Gửi cho người dùng; họ nên đổi mật khẩu sau khi đăng nhập. Mọi phiên đăng nhập cũ đã bị đăng xuất.</small></div>`;
  };
  if ($('#ml', c)) $('#ml', c).onclick = async () => { await upd({ locked: !u.locked }, u.locked ? 'Đã mở khóa' : 'Đã khóa tài khoản'); m.close(); reload(); };
}
async function aQuestions(el, q = '', ch = 0) {
  el.innerHTML = `<form id="qs" class="nav" style="margin:0 0 12px"><input class="inp" name="q" value="${esc(q)}" placeholder="Số câu hoặc từ khóa" style="flex:1;min-width:180px">
    <select class="inp" name="ch" style="width:auto"><option value="0">Mọi chương</option>${[1, 2, 3, 4, 5, 6].map((c) => `<option value="${c}" ${c === ch ? 'selected' : ''}>Chương ${c}</option>`).join('')}</select><button class="btn p">Lọc</button></form><div id="ql"><p class="muted">Đang tải…</p></div>`;
  $('#qs').onsubmit = (e) => { e.preventDefault(); aQuestions(el, e.target.q.value.trim(), +e.target.ch.value); };
  const r = await api(`/admin/questions?q=${encodeURIComponent(q)}&ch=${ch}`);
  $('#ql').innerHTML = `<p class="muted" style="font-size:14px">${r.total} câu${r.total > 100 ? ' (hiện 100 câu đầu)' : ''}</p>` + r.questions.map((x) => `<div class="card"><div class="meta"><span class="chip">Câu ${x.id}</span><span>Chương ${x.ch}</span>${x.liet ? '<span class="chip l">Điểm liệt</span>' : ''}${x.ai ? `<span class="chip ${x.ai === 'approved' ? 'g' : ''}">Lời giải: ${x.ai === 'approved' ? 'đã duyệt' : 'AI'}</span>` : ''}<span class="sp"></span><button class="btn sm" data-eq="${x.id}">Sửa</button></div>
     <p class="qt" style="font-size:15px">${esc(x.q)}</p>${(x.img || []).map((f) => `<img class="qimg" style="max-height:160px" loading="lazy" src="img/${encodeURIComponent(f)}" alt="">`).join('')}
     ${x.a.map((t, i) => `<div style="font-size:14px;${i + 1 === x.c ? 'color:var(--ok);font-weight:700' : ''}">${i + 1}. ${esc(t)}</div>`).join('')}</div>`).join('');
  const map = new Map(r.questions.map((x) => [x.id, x]));
  $$('[data-eq]').forEach((b) => (b.onclick = () => editQuestion(map.get(+b.dataset.eq), () => aQuestions(el, q, ch))));
}
function editQuestion(x, reload) {
  modal({
    title: 'Sửa câu ' + x.id, wide: true, ok: 'Lưu thay đổi',
    html: `<p class="muted" style="font-size:13px">Chỉ sửa khi bộ đề chính thức thay đổi. Mọi thay đổi được ghi vào nhật ký.</p>
     <label class="fld"><span>Câu hỏi</span><textarea class="inp" id="eq">${esc(x.q)}</textarea></label>
     ${x.a.map((t, i) => `<label class="fld"><span>Phương án ${i + 1}</span><textarea class="inp" style="min-height:60px" data-opt>${esc(t)}</textarea></label>`).join('')}
     <div class="grid3"><label class="fld"><span>Đáp án đúng</span><select class="inp" id="ec">${x.a.map((_, i) => `<option ${i + 1 === x.c ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      <label class="fld"><span>Chương</span><select class="inp" id="ech">${[1, 2, 3, 4, 5, 6].map((c) => `<option value="${c}" ${c === x.ch ? 'selected' : ''}>${c}. ${esc(CH[c]).slice(0, 28)}…</option>`).join('')}</select></label>
      <label class="toggle" style="color:var(--ink);margin-top:20px"><input type="checkbox" id="el" ${x.liet ? 'checked' : ''}> Câu điểm liệt</label></div>`,
    onOk: async (c) => {
      await api('/admin/questions/' + x.id, { method: 'POST', body: { q: $('#eq', c).value.trim(), a: $$('[data-opt]', c).map((t) => t.value.trim()), c: +$('#ec', c).value, ch: +$('#ech', c).value, liet: $('#el', c).checked } });
      toast('Đã lưu câu ' + x.id); reload();
    }
  });
}
async function aAI(el, status = '') {
  el.innerHTML = `<div class="card"><b>Soạn lời giải cho một câu</b><p class="muted" style="font-size:14px;margin:4px 0 10px">Lời giải được lưu lại và dùng chung cho mọi học viên, nên chỉ tốn chi phí AI một lần mỗi câu. Duyệt hoặc sửa để bảo đảm chất lượng.</p>
    <form id="gen" class="nav" style="margin:0"><input class="inp" name="qid" type="number" min="1" max="600" placeholder="Số câu" style="width:130px"><button class="btn aibtn">Soạn bằng AI</button></form></div>
   <div class="nav">${tabs([['', 'Tất cả'], ['ai', 'Chờ duyệt'], ['approved', 'Đã duyệt']], status)}</div><div id="al"><p class="muted">Đang tải…</p></div>`;
  $$('[data-tab]', el).forEach((b) => (b.onclick = () => aAI(el, b.dataset.tab)));
  $('#gen').onsubmit = async (e) => { e.preventDefault(); const b = $('button', e.target); b.disabled = true; b.textContent = 'Đang soạn…'; try { await api(`/admin/explanations/${+e.target.qid.value}/generate`, { method: 'POST' }); toast('Đã soạn lời giải'); aAI(el, status); } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = 'Soạn bằng AI'; } };
  const r = await api('/admin/explanations?status=' + status);
  $('#al').innerHTML = r.items.length ? r.items.map((x) => `<div class="card"><div class="meta"><span class="chip">Câu ${x.qid}</span><span class="chip ${x.status === 'approved' ? 'g' : 'y'}">${x.status === 'approved' ? 'Đã duyệt' : 'Chờ duyệt'}</span><span>${esc(x.model || '')} · ${fmtDate(x.updated_at, 1)}</span></div>
     <p style="font-weight:600;margin:0 0 4px">${esc(x.q)}</p><p style="color:var(--ok);font-size:14px;margin:0 0 8px">Đáp án: ${x.c}. ${esc(x.a[x.c - 1])}</p>
     <div class="ai"><p class="pre" style="margin:0">${esc(x.text)}</p></div>
     <div class="nav">${x.status !== 'approved' ? `<button class="btn sm g" data-ap="${x.qid}">Duyệt</button>` : ''}<button class="btn sm" data-ed="${x.qid}">Sửa</button><button class="btn sm" data-rg="${x.qid}">Soạn lại</button><span class="sp"></span><button class="btn sm ghost" data-dl="${x.qid}">Xóa</button></div></div>`).join('')
    : '<div class="card"><p class="muted" style="margin:0">Chưa có lời giải nào. Lời giải được tạo khi học viên Premium hỏi gia sư AI, hoặc khi bạn soạn ở trên.</p></div>';
  const map = new Map(r.items.map((x) => [x.qid, x]));
  $$('[data-ap]').forEach((b) => (b.onclick = async () => { const x = map.get(+b.dataset.ap); try { await api('/admin/explanations/' + x.qid, { method: 'POST', body: { text: x.text, status: 'approved' } }); toast('Đã duyệt'); aAI(el, status); } catch (e) { toast(e.message, true); } }));
  $$('[data-ed]').forEach((b) => (b.onclick = () => { const x = map.get(+b.dataset.ed); modal({ title: 'Sửa lời giải câu ' + x.qid, wide: true, ok: 'Lưu và duyệt', html: `<p style="font-weight:600">${esc(x.q)}</p><textarea class="inp" id="et" style="min-height:220px">${esc(x.text)}</textarea>`, onOk: async (c) => { await api('/admin/explanations/' + x.qid, { method: 'POST', body: { text: $('#et', c).value.trim(), status: 'approved' } }); toast('Đã lưu lời giải'); aAI(el, status); } }); }));
  $$('[data-rg]').forEach((b) => (b.onclick = async () => { b.disabled = true; b.textContent = 'Đang soạn…'; try { await api(`/admin/explanations/${b.dataset.rg}/generate`, { method: 'POST' }); toast('Đã soạn lại'); aAI(el, status); } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Soạn lại'; } }));
  $$('[data-dl]').forEach((b) => (b.onclick = () => modal({ title: 'Xóa lời giải câu ' + b.dataset.dl + '?', html: '<p>Lần sau học viên hỏi, AI sẽ soạn lời giải mới.</p>', ok: 'Xóa', okClass: 'r', onOk: async () => { await api(`/admin/explanations/${b.dataset.dl}/delete`, { method: 'POST' }); toast('Đã xóa'); aAI(el, status); } })));
}
async function aSettings(el) {
  const s = (await api('/admin/settings')).settings;
  el.innerHTML = `<form class="card" id="sf">
   <label class="fld"><span>Tên thương hiệu</span><input class="inp" name="brand_name" value="${esc(s.brand_name)}" maxlength="40"></label>
   <label class="fld"><span>Bảng giá Premium (hiện trên trang giới thiệu và cửa sổ nâng cấp)</span><textarea class="inp" name="price_text" maxlength="1000" placeholder="Ví dụ: 90 ngày: 99.000đ · 180 ngày: 149.000đ">${esc(s.price_text)}</textarea></label>
   <label class="fld"><span>Cách mua mã / liên hệ</span><textarea class="inp" name="contact_text" maxlength="1000" placeholder="Ví dụ: Zalo 09xx xxx xxx (Thầy Tài) · chuyển khoản ghi email đăng ký">${esc(s.contact_text)}</textarea></label>
   <div class="grid3"><label class="fld"><span>Đề thi thử miễn phí mỗi ngày</span><input class="inp" name="free_exams_per_day" type="number" min="0" max="20" value="${esc(s.free_exams_per_day)}"></label>
    <label class="fld"><span>Lượt hỏi AI mỗi ngày / học viên</span><input class="inp" name="ai_daily_limit" type="number" min="1" max="1000" value="${esc(s.ai_daily_limit)}"></label>
    <label class="fld"><span>Mô hình AI</span><input class="inp" name="ai_model" value="${esc(s.ai_model)}"><small>Dạng hãng/mô-hình qua Vercel AI Gateway</small></label></div>
   <p class="err" id="se"></p><button class="btn p">Lưu cài đặt</button></form>`;
  $('#sf').onsubmit = async (e) => {
    e.preventDefault(); $('#se').textContent = '';
    const f = e.target, body = {}; for (const k of ['brand_name', 'price_text', 'contact_text', 'ai_model']) body[k] = f[k].value.trim();
    for (const k of ['free_exams_per_day', 'ai_daily_limit']) body[k] = +f[k].value;
    try { await api('/admin/settings', { method: 'POST', body }); toast('Đã lưu cài đặt'); } catch (err) { $('#se').textContent = err.message; }
  };
}
const ACT = { register: 'Đăng ký', redeem: 'Kích hoạt mã', codes_create: 'Tạo mã', code_revoke: 'Thu hồi mã', class_create: 'Tạo lớp', class_delete: 'Xóa lớp', user_update: 'Sửa người dùng', question_update: 'Sửa câu hỏi', explain_save: 'Lưu lời giải', explain_generate: 'Soạn lời giải AI', explain_delete: 'Xóa lời giải', settings_update: 'Sửa cài đặt', delete_account: 'Xóa tài khoản' };
async function aAudit(el) {
  const r = await api('/admin/audit');
  el.innerHTML = `<div class="card"><div class="tscroll"><table class="tbl"><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Chi tiết</th></tr>
   ${r.items.map((x) => `<tr><td style="white-space:nowrap">${fmtDate(x.at, 1)}</td><td>${esc(x.email || '–')}</td><td>${esc(ACT[x.action] || x.action)}</td><td><small class="muted">${esc(JSON.stringify(x.detail || {})).slice(0, 160)}</small></td></tr>`).join('')}</table></div></div>`;
}
async function aSystem(el) {
  const h = await api('/health');
  el.innerHTML = `<div class="card"><b>Máy chủ và cơ sở dữ liệu</b><p style="margin:6px 0 0">Hoạt động bình thường · ${h.questions} câu hỏi trong ngân hàng đề · ${fmtDate(h.time, 1)}</p></div>
   <div class="card"><b>Gia sư AI</b><p class="muted" style="font-size:14px;margin:4px 0 10px">Gửi một câu hỏi mẫu tới mô hình AI để kiểm tra kết nối (kết quả lưu 10 phút).</p><button class="btn aibtn" id="ck">Kiểm tra AI</button><div id="ckr"></div></div>`;
  $('#ck').onclick = async () => {
    const b = $('#ck'); b.disabled = true; b.textContent = 'Đang kiểm tra…';
    try { const r = await api('/health?ai=1'); const a = r.ai; $('#ckr').innerHTML = a.ok ? `<p style="color:var(--ok);font-weight:600">AI hoạt động (${esc(a.model)})</p><div class="ai"><p class="pre" style="margin:0">${esc(a.sample)}…</p></div>` : `<p class="err">AI chưa hoạt động: ${esc(a.error)}</p>`; }
    catch (e) { $('#ckr').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    b.disabled = false; b.textContent = 'Kiểm tra AI';
  };
}
