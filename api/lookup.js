// Vercel serverless function: xác minh số tài khoản qua Casso Open Platform.
// Biến môi trường: CASSO_APP_ID, CASSO_APP_SECRET, APP_ACCESS_CODE.
import { createHash, timingSafeEqual } from 'node:crypto';

const BASE = 'https://openapi.casso.vn';
let cachedToken = null;

const digest = (s) => createHash('sha256').update(String(s)).digest();
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const unavailable = (reason, message) => ({ status: 'unavailable', reason, message });

async function getToken(env, fetchImpl) {
  if (cachedToken && cachedToken.expires > Date.now()) return cachedToken.value;
  const res = await fetchImpl(`${BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: env.CASSO_APP_ID, app_secret: env.CASSO_APP_SECRET }),
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error('token');
  const ttl = Math.max(60, Number(json.expires_in) || 600);
  cachedToken = { value: json.access_token, expires: Date.now() + (ttl - 30) * 1000 };
  return cachedToken.value;
}

export async function lookup({ bin, accountNumber }, env, fetchImpl = fetch) {
  if (!env.CASSO_APP_ID || !env.CASSO_APP_SECRET) return unavailable('not_configured', 'Máy chủ chưa cấu hình key Casso');
  try {
    const call = async () => fetchImpl(`${BASE}/paykit/v1/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken(env, fetchImpl)}` },
      body: JSON.stringify({ bin: Number(bin), accountNumber }),
      signal: AbortSignal.timeout(12000),
    });
    let res = await call();
    // 403 cũng thử lại với token mới: token cũ không mang quyền vừa được cấp.
    if (res.status === 401 || res.status === 403) {
      cachedToken = null;
      res = await call();
    }
    if (res.status === 429) return unavailable('quota', 'Đã hết lượt tra cứu Casso');
    const json = await res.json().catch(() => ({}));
    if (res.status === 403) {
      const why = JSON.stringify(json).includes('plan_required')
        ? 'tài khoản Casso chưa có gói tra cứu'
        : 'app Casso chưa có quyền paykit:lookup:read hoặc chưa có gói tra cứu';
      return unavailable('forbidden', `Casso từ chối (403): ${why}`);
    }
    // Key dùng thử của Casso trả dữ liệu mẫu (kể cả tên chủ TK bịa): không được coi là xác minh.
    if (json.isSample) return unavailable('sample', 'Máy chủ đang dùng key Casso thử nghiệm (dữ liệu giả), không xác minh được');
    // Chỉ mã 42 mới là "không tồn tại"; mọi lỗi khác là chưa xác minh được.
    if (String(json.code) === '42') return { status: 'not_found' };
    const accountName = String(json.data?.accountName || '').trim();
    if (res.ok && json.code === '00' && accountName) return { status: 'found', accountName };
    return unavailable('upstream', json.desc || `Casso trả lỗi ${res.status}`);
  } catch (error) {
    return error.message === 'token'
      ? unavailable('auth', 'Key Casso không đúng hoặc Casso từ chối đăng nhập')
      : unavailable('network', 'Không kết nối được Casso');
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const env = process.env;
  if (!env.APP_ACCESS_CODE) return res.status(200).json(unavailable('not_configured', 'Máy chủ chưa đặt APP_ACCESS_CODE'));
  if (!timingSafeEqual(digest(decode(req.headers['x-access-code'] || '')), digest(env.APP_ACCESS_CODE))) {
    return res.status(401).json(unavailable('access_code', 'Sai mã truy cập'));
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const bin = String(body?.bin || '');
  const accountNumber = String(body?.accountNumber || '');
  if (!/^\d{6}$/.test(bin) || !/^[0-9A-Za-z]{6,19}$/.test(accountNumber)) {
    return res.status(400).json(unavailable('bad_request', 'BIN hoặc số tài khoản sai định dạng'));
  }
  return res.status(200).json(await lookup({ bin, accountNumber }, env));
}
