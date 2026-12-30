import { formatNumber, parseAmount } from '../core/amount.js';
import { rowIssues, accountKey } from '../core/validate.js';
import { cleanAccount, safeText } from '../core/text.js';
import { changed, createRow, snapshot, state } from '../state.js';
import { getAccessCode, getCheck, verifyRows } from '../verify.js';
import { openDialog, toast } from './dialogs.js';
import { options, PAYMENT } from './common.js';
import { $, esc } from './dom.js';

const input = (name, label, value, extra = '') => `
  <label class="field"><span>${label}</span>
    <input name="${name}" value="${esc(value)}" autocomplete="off" ${extra}>
    <small class="err" data-err="${name}"></small></label>`;

const formData = (form) => Object.fromEntries(new FormData(form));

function readForm(data, original) {
  const bank = state.banks.find((b) => b.bin === data.bankBin);
  return {
    ...original,
    name: data.name.trim(),
    accountNo: cleanAccount(data.accountNo),
    bankBin: data.bankBin,
    bankInput: data.bankBin === original.bankBin ? original.bankInput : bank?.shortName || '',
    amount: parseAmount(data.amount),
    addInfo: data.addInfo.trim(),
    groupName: data.groupName,
    paymentStatus: data.paymentStatus,
    // Người dùng đã xem lại dòng này.
    parseIssue: '',
    accountNumeric: cleanAccount(data.accountNo) === original.accountNo && original.accountNumeric,
  };
}

export async function editRow(id) {
  const existing = state.rows.find((r) => r.id === id);
  const original = existing || createRow();
  const banks = state.banks.map((b) => [b.bin, `${b.shortName} (${b.bin})`]);

  const result = await openDialog({
    title: existing ? 'Sửa người nhận' : 'Thêm người nhận',
    ok: 'Lưu',
    body: `
      ${original.parseIssue ? `<p class="note warn">${esc(original.parseIssue)}</p>` : ''}
      ${input('name', 'Người nhận', original.name, 'autocapitalize="words"')}
      <label class="field"><span>Ngân hàng${original.bankInput ? ` <em>(đọc được: ${esc(original.bankInput)})</em>` : ''}</span>
        <select name="bankBin">${options([['', 'Chọn ngân hàng…'], ...banks], original.bankBin)}</select>
        <small class="err" data-err="bankBin"></small></label>
      ${input('accountNo', 'Số tài khoản', original.accountNo, 'inputmode="numeric"')}
      ${input('amount', 'Số tiền (VD: 5368k, 10tr5)', original.amount ? formatNumber(original.amount) : '', 'inputmode="text"')}
      ${input('addInfo', 'Nội dung chuyển khoản', original.addInfo)}
      <small class="hint" data-preview></small>
      <div class="two">
        <label class="field"><span>Nhóm</span><select name="groupName">${options(state.groups.map((g) => [g, g]), original.groupName)}</select></label>
        <label class="field"><span>Thanh toán</span><select name="paymentStatus">${options(Object.entries(PAYMENT), original.paymentStatus)}</select></label>
      </div>`,
    setup(form) {
      const touched = new Set();
      const update = () => {
        const draft = readForm(formData(form), original);
        const { errors } = rowIssues(draft, state.banks);
        for (const el of form.querySelectorAll('[data-err]')) {
          const name = el.dataset.err;
          const show = existing || touched.has(name);
          el.textContent = show ? errors[name] || '' : '';
          el.closest('.field').classList.toggle('invalid', Boolean(show && errors[name]));
        }
        $('[data-preview]', form).textContent = `${draft.amount ? `${formatNumber(draft.amount)}đ · ` : ''}QR ghi: ${safeText(draft.addInfo, 50) || '(trống)'}`;
      };
      form.addEventListener('input', (e) => { touched.add(e.target.name); update(); });
      update();
    },
  });
  if (!result) return;

  const next = readForm(result, original);
  // So sánh trước khi ghi đè: `original` chính là dòng đang sửa.
  const isNewAccount = !existing || accountKey(next) !== accountKey(original);
  const undo = snapshot();
  if (existing) Object.assign(existing, next);
  else state.rows.push(next);
  changed();
  if (existing) toast('Đã lưu', { action: 'Hoàn tác', onAction: undo });

  // Tài khoản mới đổi: tra ngay nếu đã nhập mã truy cập.
  const { errors } = rowIssues(next, state.banks);
  if (isNewAccount && getAccessCode() && !errors.accountNo && !errors.bankBin && !getCheck(next)) {
    await verifyRows([next], changed);
  }
}
