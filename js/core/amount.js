const GROUPED = /^\d{1,3}(?:([.,\s])\d{3})(?:\1\d{3})*$/;

/**
 * Đọc số tiền kiểu Việt Nam. Chuỗi không hiểu rõ trả về 0 (dòng sẽ bị báo lỗi),
 * không bao giờ đoán bằng cách bỏ bớt ký tự.
 */
export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  let raw = String(value ?? '').normalize('NFC').trim().toLowerCase();
  raw = raw.replace(/\s*(vnd|vnđ|đồng|đ|d)$/u, '').trim();
  if (!raw) return 0;

  // 10tr, 10,5tr, 10tr5 (10.500.000), 1tr250 (1.250.000)
  const million = raw.match(/^(\d+)(?:[.,](\d+))?\s*(?:triệu|trieu|tr|m)\s*(\d{1,3})?$/u);
  if (million) {
    const [, whole, decimal, tail] = million;
    if (decimal && tail) return 0;
    return Math.round(Number(`${whole}.${decimal || tail || 0}`) * 1_000_000);
  }

  const thousand = raw.match(/^([\d.,\s]+?)\s*(?:nghìn|nghin|ngàn|ngan|k)$/u);
  if (thousand) {
    const num = thousand[1];
    if (GROUPED.test(num)) return Number(num.replace(/\D/g, '')) * 1000;
    return /^\d+(?:[.,]\d+)?$/.test(num) ? Math.round(Number(num.replace(',', '.')) * 1000) : 0;
  }

  if (/^\d+$/.test(raw)) return Number(raw);
  if (GROUPED.test(raw)) return Number(raw.replace(/\D/g, ''));
  return 0;
}

export function formatNumber(n) {
  return Number(n || 0).toLocaleString('vi-VN');
}

export function formatVnd(n) {
  return `${formatNumber(n)}đ`;
}
