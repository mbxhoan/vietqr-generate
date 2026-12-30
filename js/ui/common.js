import { bankName, getBankByBin } from '../core/banks.js';
import { state } from '../state.js';
import { esc } from './dom.js';

export const PAYMENT = { new: 'Mới', unpaid: 'Chưa trả', paid: 'Đã trả' };

export const STATUS = {
  invalid: ['bad', 'Cần sửa'],
  unchecked: ['idle', 'Chưa xác minh'],
  checking: ['idle', 'Đang tra…'],
  not_found: ['bad', 'TK không tồn tại'],
  name_mismatch: ['warn', 'Lệch tên'],
  name_accepted: ['ok', 'Đã xác minh TK'],
  verified: ['ok', 'Đã xác minh'],
  unavailable: ['warn', 'Không tra được'],
  manual: ['warn', 'Tự đối chiếu'],
};

export const badge = (status) => `<span class="badge ${STATUS[status][0]}">${STATUS[status][1]}</span>`;

export const bankText = (row) => bankName(getBankByBin(state.banks, row.bankBin)) || row.bankInput || 'Chưa chọn ngân hàng';

export const options = (entries, selected) => entries
  .map(([value, label]) => `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`)
  .join('');
