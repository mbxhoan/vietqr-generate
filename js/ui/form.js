import { formatNumber, formatVnd, parseAmount } from '../core/amount.js';
import { rowIssues } from '../core/validate.js';
import { cleanAccount } from '../core/text.js';
import { changed, commitToHistory, createRow, snapshot, state, stateOf } from '../state.js';
import { KEYS, read, write } from '../store.js';
import { forgetCheck } from '../verify.js';
import { isVerifying, runVerify } from './batch.js';
import { toast } from './dialogs.js';
import { badge, options } from './common.js';
import { $, actions, esc } from './dom.js';
import { focusRow } from './qr.js';

let lines = [];
let groupName = '';

const blank = () => ({ key: Math.random().toString(36).slice(2), bankBin: '', accountNo: '', name: '', amount: '', addInfo: '' });
const isEmpty = (l) => !(l.accountNo || l.name || l.amount || l.addInfo);
const FIELDS = Object.keys(blank());
const isDraft = (v) => Boolean(v) && Array.isArray(v.lines) && v.lines.every((l) => l && FIELDS.every((k) => typeof l[k] === 'string'));

const saveDraft = () => write(KEYS.draft, { groupName, lines });

/** Dòng trong form đổi sang cấu trúc dòng thanh toán. */
function toRow(line) {
  const name = line.name.trim();
  return {
    name,
    accountNo: cleanAccount(line.accountNo),
    bankBin: line.bankBin,
    bankInput: state.banks.find((b) => b.bin === line.bankBin)?.shortName || '',
    amount: parseAmount(line.amount),
    addInfo: line.addInfo.trim() || (name ? `${state.title || 'Lương'} ${name}` : ''),
  };
}

const canCheck = (row) => {
  const { errors } = rowIssues(row, state.banks);
  return !errors.accountNo && !errors.bankBin;
};

const field = (name, label, value, extra = '') => `
  <label class="field"><span>${label}</span><input name="${name}" value="${esc(value)}" autocomplete="off" ${extra}></label>`;

function lineHtml(line) {
  const banks = [['', 'Chọn ngân hàng…'], ...state.banks.map((b) => [b.bin, b.shortName])];
  return `
    <li class="form-line" data-key="${line.key}">
      <div class="line-head"><div><span class="line-title">Người <b></b></span><span data-badge></span></div>
        <button class="icon-btn" type="button" data-act="remove" aria-label="Xóa dòng">✕</button></div>
      <label class="field"><span>Ngân hàng</span><select name="bankBin">${options(banks, line.bankBin)}</select></label>
      ${field('accountNo', 'Số tài khoản', line.accountNo, 'inputmode="numeric"')}
      ${field('name', 'Người nhận', line.name, 'autocapitalize="words"')}
      ${field('amount', 'Số tiền', line.amount, 'placeholder="5368k, 10tr5"')}
      <div class="line-content">${field('addInfo', 'Nội dung CK', line.addInfo, 'placeholder="Để trống: kỳ + tên"')}</div>
      <p class="line-note" data-note hidden></p>
    </li>`;
}

/** Kết quả tra cứu chỉ phụ thuộc ngân hàng + STK: điền tạm các ô khác để hỏi trạng thái. */
const lookupState = (row) => stateOf({ ...row, name: row.name || '??', amount: row.amount || 1, addInfo: row.addInfo || 'x' });

/** Trạng thái một dòng; `strict` thì báo cả những ô chưa nhập. */
function review(line, strict) {
  const row = toRow(line);
  const s = stateOf(row);
  const { errors } = rowIssues(row, state.banks);
  const entered = { name: line.name, accountNo: line.accountNo, bankBin: line.bankBin, amount: line.amount, addInfo: line.addInfo };
  const shown = Object.entries(errors).filter(([key]) => strict || line.submitted || entered[key]).map(([, message]) => message);
  return { row, s, errors, shown };
}

function paint(line) {
  const li = $(`[data-key="${line.key}"]`, $('#formLines'));
  if (!li) return;
  const { row, s, shown } = review(line);
  let tone = '';
  let badgeHtml = '';
  let note = '';
  if (!isEmpty(line)) {
    // Đủ để tra cứu thì hiện kết quả tra cứu dù các ô khác chưa xong.
    const lookup = canCheck(row) ? lookupState(row) : null;
    if (lookup && lookup.status !== 'unchecked') {
      badgeHtml = badge(lookup.status);
      tone = lookup.status === 'not_found' ? 'bad' : ['verified', 'name_accepted'].includes(lookup.status) ? 'ok' : 'warn';
      if (lookup.status === 'name_mismatch' && row.name) {
        note = `Tên chủ TK: ${esc(lookup.accountName)} <button class="btn small" type="button" data-act="use-name">Dùng tên ngân hàng</button>`;
      } else if (['not_found', 'unavailable'].includes(lookup.status)) note = esc(lookup.message);
    }
    if (shown.length) {
      tone = 'bad';
      note = [esc(shown.join('. ')), note].filter(Boolean).join(' · ');
    }
    if (!tone && s.canIssue) tone = 'ok';
  }
  li.className = `form-line ${tone}`;
  $('[data-badge]', li).innerHTML = badgeHtml;
  const noteEl = $('[data-note]', li);
  noteEl.innerHTML = note;
  noteEl.hidden = !note;
}

function summary() {
  const filled = lines.filter((l) => !isEmpty(l));
  const total = filled.reduce((sum, l) => sum + parseAmount(l.amount), 0);
  $('#formSummary').innerHTML = filled.length ? `<strong>${formatVnd(total)}</strong><span class="muted">${filled.length} người</span>` : '';
  $('#btnFormVerify').disabled = isVerifying() || !filled.some((l) => canCheck(toRow(l)));
  $('#btnFormAppend').disabled = !filled.length;
  $('#btnFormPay').disabled = !filled.length;
  $('#btnFormPay').textContent = filled.length ? `Tạo QR (${filled.length})` : 'Tạo QR';
}

/** Cập nhật trạng thái mà không vẽ lại ô nhập (giữ con trỏ). */
export function render() {
  lines.forEach(paint);
  summary();
}

function build() {
  $('#formLines').innerHTML = lines.map(lineHtml).join('');
  $('#formLines').querySelectorAll('.line-title b').forEach((el, i) => { el.textContent = i + 1; });
  render();
}

export function enter() {
  if (!state.groups.includes(groupName)) groupName = state.groupName;
  $('#formGroup').innerHTML = options(state.groups.map((g) => [g, g]), groupName);
  if (!lines.length) lines = [blank()];
  build();
}

function addLine() {
  // Thường nhiều người cùng ngân hàng: giữ ngân hàng của dòng trước.
  lines.push({ ...blank(), bankBin: lines.at(-1)?.bankBin || '' });
  saveDraft();
  build();
  $('#formLines').lastElementChild.querySelector('[name=accountNo]').focus();
}

/** Tra cứu rồi điền tên chủ tài khoản vào các dòng chưa có tên. */
async function verify() {
  const targets = lines.filter((l) => !isEmpty(l) && canCheck(toRow(l)));
  const rows = targets.map(toRow);
  rows.filter((r) => ['unavailable', 'not_found'].includes(lookupState(r).status)).forEach(forgetCheck);
  await runVerify(rows, () => {
    for (const line of targets) {
      if (line.name.trim()) continue;
      const found = lookupState({ ...toRow(line), name: '' }).accountName;
      if (!found) continue;
      line.name = found;
      const input = $(`[data-key="${line.key}"] [name=name]`, $('#formLines'));
      if (input) input.value = found;
    }
    saveDraft();
    render();
  });
}

function submit(toPay) {
  const filled = lines.filter((l) => !isEmpty(l));
  if (!filled.length) return;
  filled.forEach((l) => { l.submitted = true; });
  const reviews = filled.map((l) => review(l, true));
  const bad = reviews.findIndex(({ errors, s }) => Object.keys(errors).length || s.status === 'not_found');
  if (bad >= 0) {
    render();
    const li = $(`[data-key="${filled[bad].key}"]`, $('#formLines'));
    li.scrollIntoView({ block: 'center' });
    const name = Object.keys(reviews[bad].errors)[0] || 'accountNo';
    (li.querySelector(`[name="${name}"]`) || li.querySelector('[name=accountNo]')).focus({ preventScroll: true });
    toast(`Dòng ${lines.indexOf(filled[bad]) + 1} cần sửa trước`);
    return;
  }
  const rows = reviews.map(({ row }) => createRow({ ...row, groupName }));
  const undo = snapshot();
  const draft = structuredClone({ groupName, lines });
  state.rows.push(...rows);
  lines = [];
  write(KEYS.draft, { groupName, lines });
  changed();
  if (toPay) {
    commitToHistory();
    focusRow(rows.find((r) => stateOf(r).canIssue)?.id);
    location.hash = '#/pay';
    return;
  }
  location.hash = '#/check';
  toast(`Đã thêm ${rows.length} người`, {
    action: 'Hoàn tác',
    onAction: () => {
      ({ groupName, lines } = draft);
      saveDraft();
      undo();
    },
  });
}

export function init() {
  const draft = read(KEYS.draft, null, (v) => v === null || isDraft(v));
  if (draft) ({ groupName, lines } = draft);

  const root = $('#formLines');
  const lineOf = (el) => lines.find((l) => l.key === el.closest('[data-key]').dataset.key);
  const onEdit = (e) => {
    const line = lineOf(e.target);
    line[e.target.name] = e.target.value;
    saveDraft();
    paint(line);
    summary();
  };
  root.addEventListener('input', onEdit);
  root.addEventListener('change', onEdit);
  root.addEventListener('focusout', (e) => {
    if (e.target.name !== 'amount') return;
    const amount = parseAmount(e.target.value);
    if (!amount) return;
    lineOf(e.target).amount = e.target.value = formatNumber(amount);
    saveDraft();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.target.name === 'addInfo' && e.target.closest('li') === root.lastElementChild) {
      e.preventDefault();
      addLine();
    }
  });
  actions(root, {
    remove: (el) => {
      const before = structuredClone(lines);
      const line = lineOf(el);
      lines = lines.filter((l) => l !== line);
      if (!lines.length) lines = [blank()];
      saveDraft();
      build();
      if (!isEmpty(line)) toast('Đã xóa dòng', { action: 'Hoàn tác', onAction: () => { lines = before; saveDraft(); build(); } });
    },
    'use-name': (el) => {
      const line = lineOf(el);
      line.name = lookupState(toRow(line)).accountName;
      el.closest('li').querySelector('[name=name]').value = line.name;
      saveDraft();
      paint(line);
    },
  });
  $('#formGroup').addEventListener('change', (e) => { groupName = e.target.value; saveDraft(); });
  $('#btnFormAdd').addEventListener('click', addLine);
  $('#btnFormReset').addEventListener('click', () => {
    const before = structuredClone(lines);
    lines = [blank()];
    saveDraft();
    build();
    if (before.some((l) => !isEmpty(l))) toast('Đã xóa form', { action: 'Hoàn tác', onAction: () => { lines = before; saveDraft(); build(); } });
  });
  $('#btnFormVerify').addEventListener('click', verify);
  $('#btnFormAppend').addEventListener('click', () => submit(false));
  $('#btnFormPay').addEventListener('click', () => submit(true));
}
