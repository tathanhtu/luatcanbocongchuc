// Gia sư AI qua Vercel AI Gateway (API tương thích OpenAI).
// Xác thực: AI_GATEWAY_API_KEY nếu có, nếu không dùng OIDC token Vercel cấp cho function.
const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';

const SYSTEM = `Bạn là giáo viên dạy lý thuyết lái xe ô tô hạng B ở Việt Nam, giảng giải dễ hiểu cho người mới học.
Nhiệm vụ: giải thích vì sao đáp án đúng (theo bộ 600 câu hỏi sát hạch chính thức) là đúng.
Quy tắc bắt buộc:
- Đáp án đúng đã được cho sẵn. Tuyệt đối không cho rằng phương án khác là đúng, không tranh luận với đáp án.
- Không bịa số hiệu điều, khoản, mức phạt. Nếu không chắc thì nói theo nguyên tắc chung.
- Nếu có hình (biển báo, sa hình), mô tả ngắn những gì trong hình liên quan đến đáp án.
- Viết tiếng Việt, 3–6 câu, không dùng markdown, không dùng tiêu đề.
- Kết thúc bằng một dòng bắt đầu bằng "Mẹo nhớ:" thật ngắn gọn.`;

export async function explainQuestion(question, { req, model }) {
  if (process.env.AI_MOCK === '1') {
    // Chỉ dùng trong môi trường kiểm thử cục bộ
    return { text: `Đáp án đúng là ý ${question.c}: ${question.a[question.c - 1]}.\nMẹo nhớ: (giải thích thử nghiệm)`, model: 'mock' };
  }
  const token = process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
  if (!token) throw new Error('AI chưa được cấu hình (thiếu AI_GATEWAY_API_KEY hoặc OIDC)');

  const lines = [
    `Câu ${question.id}: ${question.q}`,
    ...question.a.map((t, i) => `${i + 1}. ${t}`),
    `Đáp án đúng theo bộ đề: ${question.c}. ${question.a[question.c - 1]}`
  ];
  const content = [{ type: 'text', text: lines.join('\n') }];
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (host && question.img && question.img.length) {
    for (const f of question.img) content.push({ type: 'image_url', image_url: { url: `https://${host}/img/${encodeURIComponent(f)}` } });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const r = await fetch(GATEWAY, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content }],
        max_tokens: 900,
        temperature: 0.3
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`AI Gateway ${r.status}: ${(j.error && (j.error.message || j.error)) || 'lỗi không rõ'}`);
    const text = String(j.choices?.[0]?.message?.content || '').trim();
    if (!text) throw new Error('AI không trả về nội dung');
    return { text: text.slice(0, 4000), model };
  } finally {
    clearTimeout(timer);
  }
}
