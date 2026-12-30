import { bankName, getBankByBin } from './banks.js';
import { buildPayload } from './vietqr.js';
import { cleanAccount, normalizeName, safeText } from './text.js';

export const TTL = { found: 30 * 864e5, not_found: 864e5 };
export const FAST_TRANSFER_LIMIT = 500_000_000;

export function accountKey(row) {
  return `${row.bankBin || ''}|${cleanAccount(row.accountNo)}`;
}

export function nameAcceptKey(row) {
  return `${accountKey(row)}|${normalizeName(row.name)}`;
}

export function rowIssues(row, banks) {
  const errors = {};
  const warnings = [];
  const account = cleanAccount(row.accountNo);
  const bank = getBankByBin(banks, row.bankBin);
  const info = safeText(row.addInfo, 50);

  if (String(row.name || '').trim().length < 2) errors.name = 'Thiếu tên người nhận';
  if (!account) errors.accountNo = 'Thiếu số tài khoản';
  else if (!/^[0-9A-Za-z]{6,19}$/.test(account)) errors.accountNo = 'Số tài khoản phải dài 6–19 ký tự, chỉ gồm chữ và số';
  if (!bank) errors.bankBin = row.bankInput ? `Không nhận ra ngân hàng "${row.bankInput}", hãy chọn lại` : 'Chưa chọn ngân hàng';
  const amount = Number(row.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || String(amount).length > 13) errors.amount = 'Số tiền không hợp lệ';
  if (!info) errors.addInfo = 'Thiếu nội dung chuyển khoản';
  if (row.parseIssue) errors.parseIssue = row.parseIssue;

  if (safeText(row.addInfo, 999).length > 50) warnings.push('Nội dung dài hơn 50 ký tự, sẽ bị cắt');
  if (amount >= FAST_TRANSFER_LIMIT) warnings.push('Từ 500 triệu trở lên không chuyển nhanh 247 được');
  if (row.accountNumeric) warnings.push('Excel lưu STK dạng số, có thể mất số 0 ở đầu');

  return { errors, warnings, bank };
}

/**
 * Nguồn duy nhất quyết định một dòng có được tạo QR hay không.
 * `check` là kết quả tra cứu của đúng cặp ngân hàng + số tài khoản này.
 */
export function getRowState(row, banks, check, now = Date.now()) {
  const { errors, warnings, bank } = rowIssues(row, banks);
  const base = { errors, warnings, bank, canIssue: false, unverified: false, accountName: '', check: null };
  const messages = Object.values(errors);
  if (messages.length) return { ...base, status: 'invalid', message: messages.join('. ') };

  const fresh = check && check.key === accountKey(row)
    && (check.status === 'checking' || check.status === 'unavailable' || now - check.at < (TTL[check.status] || 0));
  const result = fresh ? check : null;
  base.check = result;

  if (result?.status === 'not_found') {
    return { ...base, status: 'not_found', message: `${bankName(bank)} báo số tài khoản ${cleanAccount(row.accountNo)} không tồn tại` };
  }
  if (result?.status === 'found') {
    const accountName = result.accountName;
    if (normalizeName(accountName) === normalizeName(row.name)) {
      return { ...base, accountName, status: 'verified', canIssue: true, message: `Chủ tài khoản: ${accountName}` };
    }
    if (row.nameAccepted === nameAcceptKey(row)) {
      return { ...base, accountName, status: 'name_accepted', canIssue: true, message: `Bạn đã chấp nhận chủ TK: ${accountName}` };
    }
    return { ...base, accountName, status: 'name_mismatch', message: `Tên chủ TK là "${accountName}", khác tên bạn nhập` };
  }
  // Chưa tra được (chưa tra, đang tra, API lỗi): không chặn chuyển tiền, chỉ gắn nhãn chưa xác minh.
  const open = { ...base, canIssue: true, unverified: true };
  if (result?.status === 'checking') return { ...open, status: 'checking', message: 'Đang tra cứu…' };
  if (result?.status === 'unavailable') {
    return { ...open, status: 'unavailable', message: result.message || 'Không tra cứu được' };
  }
  return { ...open, status: 'unchecked', message: 'Chưa xác minh tài khoản' };
}

/** Trả về payload VietQR, hoặc null nếu dòng chưa được phép tạo QR. */
export function issueQr(row, banks, check) {
  const state = getRowState(row, banks, check);
  if (!state.canIssue) return null;
  return buildPayload({
    bin: state.bank.bin,
    accountNo: cleanAccount(row.accountNo),
    amount: Number(row.amount),
    addInfo: safeText(row.addInfo, 50),
  });
}
