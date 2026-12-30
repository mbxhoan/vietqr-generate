// Giữ nguyên khóa và cấu trúc dữ liệu của phiên bản cũ để không mất lịch sử.
export const KEYS = {
  workspace: 'vietqr_active_workspace',
  orders: 'vietqr_history_orders',
  groups: 'vietqr_groups',
  checks: 'vietqr_verify_cache',
  banks: 'vietqr_banks',
  draft: 'vietqr_form_draft',
  accessCode: 'vietqr_access_code',
};

let onError = () => {};
export function onStoreError(fn) { onError = fn; }

export function read(key, fallback, isValid = () => true) {
  let raw = null;
  try {
    raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    if (isValid(value)) return value;
    throw new Error('shape');
  } catch {
    // Dữ liệu hỏng: giữ lại một bản sao trước khi bị ghi đè.
    try {
      if (raw !== null) localStorage.setItem(`${key}__corrupt`, raw);
    } catch { /* bộ nhớ đầy */ }
    onError('Một phần dữ liệu đã lưu bị hỏng nên không đọc được. Bản gốc được giữ lại trong trình duyệt.');
    return fallback;
  }
}

export function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    onError('Không lưu được dữ liệu (bộ nhớ trình duyệt đầy hoặc bị chặn). Hãy xuất CSV để giữ lại.');
    return false;
  }
}
