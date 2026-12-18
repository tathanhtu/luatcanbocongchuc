// Lớp truy cập cơ sở dữ liệu. Production dùng Neon (HTTP, không giữ kết nối),
// môi trường phát triển/kiểm thử có thể gắn driver khác qua useDriver().
import { neon } from '@neondatabase/serverless';

let driver = null;

export function useDriver(d) { driver = d; }

function get() {
  if (!driver) {
    if (!process.env.DATABASE_URL) throw new Error('Thiếu biến môi trường DATABASE_URL');
    const sql = neon(process.env.DATABASE_URL);
    driver = {
      query: (text, params) => sql.query(text, params),
      // Chạy nhiều câu lệnh trong một giao dịch (all-or-nothing)
      tx: (list) => sql.transaction(list.map(([t, p]) => sql.query(t, p || [])))
    };
  }
  return driver;
}

export const q = (text, params = []) => get().query(text, params);
export const one = async (text, params = []) => (await q(text, params))[0] || null;
export const tx = (list) => get().tx(list);
