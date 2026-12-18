# HọcLái600 — Ôn thi lý thuyết lái xe ô tô hạng B

Ứng dụng web học và thi thử bộ 600 câu hỏi sát hạch (Công văn 2262/CSGT-P5, áp dụng từ 01/6/2025), có tài khoản, gói Premium bằng mã kích hoạt, lớp học cho trung tâm, gia sư AI và trang quản trị.

## Kiến trúc

| Phần | Công nghệ |
|---|---|
| Giao diện | HTML/CSS/JS thuần (ES module), không cần bước build — `public/` |
| API | Một Vercel Function Node.js — `api/index.js` → `lib/routes.js` |
| Cơ sở dữ liệu | Neon Postgres, schema `laixe` (tự tạo bảng và nạp 600 câu lần chạy đầu) |
| AI | Vercel AI Gateway (mặc định `google/gemini-3-flash`, đổi được trong Quản trị → Cài đặt) |
| Bảo mật | Mật khẩu băm scrypt, cookie phiên HttpOnly/Secure, chống CSRF (kiểm Origin + bắt buộc JSON), giới hạn đăng nhập sai, CSP và các header bảo mật |

Đáp án và chấm thi nằm trên máy chủ: đề thi gửi xuống không kèm đáp án; câu hỏi chương 3–6 chỉ trả về cho tài khoản Premium.

## Vai trò

- **Học viên**: miễn phí được chương 1–2, đủ 60 câu điểm liệt, số đề thi thử/ngày theo cài đặt. Premium: đủ 600 câu, thi không giới hạn, gia sư AI.
- **Giáo viên / trung tâm**: tạo lớp (mã lớp 6 ký tự), xem mức sẵn sàng từng học viên, xuất CSV, tạo mã Premium trong hạn mức được cấp.
- **Quản trị**: thống kê, quản lý người dùng (vai trò, cộng/thu hồi Premium, khóa, cấp mật khẩu tạm, hạn mức mã), tạo/thu hồi mã, sửa câu hỏi, duyệt lời giải AI, cài đặt giá/liên hệ, nhật ký thao tác, kiểm tra AI.

## Biến môi trường (Vercel)

| Biến | Ý nghĩa |
|---|---|
| `DATABASE_URL` | Chuỗi kết nối Neon (đã có) |
| `ADMIN_EMAIL` | Email chủ app. Người đăng ký đầu tiên bằng email này thành quản trị viên, **chỉ khi hệ thống chưa có quản trị viên nào** |
| `AI_GATEWAY_API_KEY` | Không bắt buộc trên Vercel (dùng OIDC tự động); cần khi chạy nơi khác |

## Kinh doanh

1. Quản trị → Cài đặt: nhập bảng giá và cách liên hệ (hiện trên trang giới thiệu và cửa sổ nâng cấp).
2. Khách chuyển khoản → Quản trị → Mã kích hoạt → tạo mã → gửi khách. Khách vào Tài khoản → nhập mã.
3. Bán cho trung tâm: nâng tài khoản trung tâm lên Giáo viên, đặt hạn mức mã; trung tâm tự phát mã cho học viên của mình.

Chi phí AI: lời giải mỗi câu được lưu và dùng chung, nên mỗi câu chỉ gọi AI một lần; có giới hạn lượt hỏi/ngày/học viên.

## Chạy và kiểm thử trên máy

```bash
npm install @electric-sql/pglite   # Postgres chạy trong tiến trình, chỉ để thử
PORT=3100 ADMIN_EMAIL=admin@test.vn AI_MOCK=1 node dev/server.js
node tests/api.test.mjs http://localhost:3100      # 66 kiểm tra API
python3 tests/e2e.py http://localhost:3100 /tmp/shots   # kịch bản trình duyệt (Playwright)
```

## Triển khai

Đẩy nhánh `app-on-thi-lai-xe` lên GitHub rồi tạo deployment production trên Vercel từ nhánh đó. Kiểm tra: `GET /api/health` (cơ sở dữ liệu) và Quản trị → Hệ thống → Kiểm tra AI.

## Việc nên làm tiếp

- Cổng thanh toán tự động (VNPay/MoMo/PayOS) thay cho mã kích hoạt thủ công — cần tài khoản doanh nghiệp.
- Gửi email đặt lại mật khẩu (hiện quản trị viên cấp mật khẩu tạm).
- Cập nhật cấu trúc đề theo Thông tư 108/2026/TT-BCA khi áp dụng (từ 01/3/2027).
