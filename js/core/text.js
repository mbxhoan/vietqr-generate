export function stripDiacritics(s = '') {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

export function normalizeKey(s = '') {
  return stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Nội dung chuyển khoản an toàn cho VietQR: không dấu, chỉ chữ, số, khoảng trắng. */
export function safeText(s = '', max = 50) {
  return stripDiacritics(String(s || '')).replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

export function normalizeName(s = '') {
  return stripDiacritics(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

export function cleanAccount(s) {
  return String(s ?? '').replace(/[\s.\-]+/g, '');
}
