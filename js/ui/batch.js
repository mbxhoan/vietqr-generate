import { formatVnd } from '../core/amount.js';
import { getBankByBin, bankName } from '../core/banks.js';
import { parseCsv, toCsv } from '../core/csv.js';
import { parseTextToRows, rowFromObject } from '../core/parser.js';
import { accountKey, nameAcceptKey, issueQr } from '../core/validate.js';
import { cleanAccount, safeText } from '../core/text.js';
import { changed, createRow, patch, snapshot, state, stateOf } from '../state.js';
import { forgetCheck, getAccessCode, getCheck, setAccessCode, verifyRows } from '../verify.js';
import { confirmDialog, promptDialog, toast } from './dialogs.js';
import { badge, bankText, options, PAYMENT } from './common.js';
import { $, actions, download, esc } from './dom.js';
import { editRow } from './editor.js';

let filter = 'all';
let busy = false;

const SAMPLE = `Nguyen Van Mau
STK: 0000000001
Ngân hàng: Vietcombank
5368k

Nội dung: Luong thang mau Nguyen Van Mau

----
Tran Thi Vi Du
MB Bank
0000000002
10tr5`;

export function createGroup(name) {
  if (!name) return false;
  if (state.groups.includes(name)) {
    toast('Nhóm này đã có');
    return false;
  }
  state.groups.push(name);
  return true;
}

function replaceRows(rows, message) {
  const undo = snapshot();
  const had = state.rows.length;
  state.rows = rows;
  filter = 'all';
  changed();
  const bad = rows.filter((r) => stateOf(r).status === 'invalid').length;
  toast(`${message}${bad ? `, ${bad} dòng cần sửa` : ''}`, had ? { action: 'Hoàn tác', onAction: undo } : {});
  location.hash = '#/check';
}

function parse() {
  const rows = parseTextToRows($('#rawText').value, { banks: state.banks, title: state.title || 'Lương', createRow });
  if (rows.length) replaceRows(rows, `Đã đọc ${rows.length} người nhận`);
  else toast('Không đọc được thông tin chuyển khoản nào từ nội dung đã dán');
}

let xlsxLoading;
function loadXlsx() {
  xlsxLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './vendor/xlsx.full.min.js';
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => { xlsxLoading = null; script.remove(); reject(new Error('xlsx')); };
    document.head.append(script);
  });
  return xlsxLoading;
}

export async function importFile(file) {
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('size');
    let raw;
    let formatted;
    if (/\.csv$/i.test(file.name)) {
      raw = formatted = parseCsv(await file.text());
    } else {
      const XLSX = await loadXlsx();
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = book.Sheets[book.SheetNames[0]];
      raw = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
      formatted = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
    }
    const rows = raw
      .map((obj, i) => rowFromObject(obj, { banks: state.banks, createRow, formatted: formatted[i] }))
      .filter((r) => r.name || r.accountNo || r.bankInput || r.amount || r.addInfo);
    if (rows.length) replaceRows(rows, `Đã nhập ${rows.length} dòng từ file`);
    else toast('File không có dòng nào đọc được. Hãy kiểm tra tên cột.');
  } catch (error) {
    toast(error.message === 'size' ? 'File lớn hơn 5 MB' : 'Không đọc được file này');
  }
}

/** Các dòng còn cần tra cứu (mỗi tài khoản tính một lượt). */
const pending = () => state.rows.filter((r) => ['unchecked', 'unavailable'].includes(stateOf(r).status));

export async function askAccessCode(message = 'Mã truy cập (APP_ACCESS_CODE đã đặt trên máy chủ)') {
  const code = await promptDialog('Mã truy cập', getAccessCode(), message);
  if (code !== null) setAccessCode(code);
  return code;
}

async function verify(rows) {
  if (busy || !rows.length) return;
  busy = true;
  try {
    if (!getAccessCode() && !(await askAccessCode())) return;
    const stopped = await verifyRows(rows, changed);
    if (stopped?.reason === 'access_code') {
      setAccessCode('');
      toast('Sai mã truy cập, bấm Xác minh để nhập lại');
    } else if (stopped) toast(stopped.message);
    else {
      const missing = rows.filter((r) => stateOf(r).status === 'not_found').length;
      toast(missing ? `${missing} số tài khoản không tồn tại` : 'Đã tra cứu xong');
    }
  } finally {
    busy = false;
    render();
  }
}

function exportCsv() {
  if (!state.rows.length) return toast('Danh sách đang trống');
  const data = state.rows.map((r) => {
    const s = stateOf(r);
    return [r.name, r.bankBin, bankName(getBankByBin(state.banks, r.bankBin)) || r.bankInput, cleanAccount(r.accountNo), Number(r.amount || 0),
      safeText(r.addInfo, 50), PAYMENT[r.paymentStatus], r.groupName, s.message, issueQr(r, state.banks, getCheck(r)) || ''];
  });
  const headers = ['Name', 'Bank BIN', 'Bank', 'Account No', 'Amount VND', 'Transfer Content', 'Payment Status', 'Group', 'Verification', 'VietQR Payload'];
  download(toCsv([headers, ...data]), `vietqr_batch_${Date.now()}.csv`, 'text/csv;charset=utf-8');
}

function rowItem(row, index, s, duplicates) {
  const button = (act, label, cls = '') => `<button class="btn small ${cls}" type="button" data-act="${act}">${label}</button>`;
  const fix = {
    invalid: button('edit', 'Sửa ngay', 'primary'),
    not_found: button('edit', 'Sửa số TK', 'primary') + button('recheck', 'Tra lại'),
    name_mismatch: button('use-name', 'Dùng tên ngân hàng') + button('accept-name', 'Giữ tên đã nhập'),
    unavailable: button('recheck', 'Tra lại') + button('manual', 'Tôi đã đối chiếu'),
    manual: button('recheck', 'Tra cứu'),
    unchecked: button('recheck', 'Xác minh'),
  }[s.status] || '';
  const notes = [...s.warnings, ...(duplicates ? ['Trùng tài khoản và số tiền với dòng khác'] : [])];
  return `
    <li class="row-item ${s.status}" data-id="${esc(row.id)}">
      <span class="index">${index + 1}</span>
      <button class="row-main" type="button" data-act="edit" aria-label="Sửa ${esc(row.name || `dòng ${index + 1}`)}">
        <strong>${esc(row.name || '(chưa có tên)')}</strong>
        <span class="muted">${esc(bankText(row))} · <span class="mono">${esc(row.accountNo || '—')}</span></span>
        <span class="muted content">${esc(safeText(row.addInfo, 50))}</span>
      </button>
      <strong class="amount">${formatVnd(row.amount)}</strong>
      <div class="row-meta">${badge(s.status)}${row.paymentStatus === 'paid' ? '<span class="badge paid">Đã trả</span>' : ''}</div>
      <button class="icon-btn" type="button" data-act="delete" aria-label="Xóa">✕</button>
      ${s.status === 'verified' && !notes.length ? '' : `<div class="row-note">
        <p>${esc([s.message, ...notes].join(' · '))}</p>
        <div class="buttons">${fix}</div>
      </div>`}
    </li>`;
}

export function render() {
  const states = state.rows.map((row) => stateOf(row));
  const ready = states.filter((s) => s.canIssue).length;
  const attention = states.length - ready;
  const total = state.rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);

  if (document.activeElement !== $('#batchTitle')) $('#batchTitle').value = state.title;
  $('#defaultGroup').innerHTML = options(state.groups.map((g) => [g, g]), state.groupName);

  $('#summary').innerHTML = state.rows.length
    ? `<strong>${formatVnd(total)}</strong><span class="muted">${state.rows.length} người · ${ready} sẵn sàng${attention ? ` · ${attention} cần xử lý` : ''}</span>`
    : '';
  $('#filters').hidden = !state.rows.length;
  $('#filters').innerHTML = [['all', `Tất cả ${states.length}`], ['attention', `Cần xử lý ${attention}`], ['ready', `Sẵn sàng ${ready}`]]
    .map(([key, label]) => `<button type="button" class="chip" data-act="filter" data-value="${key}" aria-pressed="${filter === key}">${label}</button>`)
    .join('');

  const counts = new Map();
  const dupKey = (r) => `${accountKey(r)}|${r.amount}`;
  state.rows.forEach((r) => r.accountNo && counts.set(dupKey(r), (counts.get(dupKey(r)) || 0) + 1));
  const visible = state.rows
    .map((row, i) => ({ row, i, s: states[i] }))
    .filter(({ s }) => filter === 'all' || (filter === 'ready') === s.canIssue);
  $('#rowList').innerHTML = visible.map(({ row, i, s }) => rowItem(row, i, s, counts.get(dupKey(row)) > 1)).join('')
    || `<li class="empty">${state.rows.length ? 'Không có dòng nào trong mục này.' : 'Chưa có người nhận. Dán nội dung, nhập file hoặc thêm từng dòng.'}</li>`;

  const lookups = new Set(pending().map(accountKey)).size;
  const verifyBtn = $('#btnVerify');
  verifyBtn.hidden = !lookups;
  verifyBtn.disabled = busy;
  verifyBtn.textContent = busy ? 'Đang tra…' : `Xác minh ${lookups} tài khoản`;
  const payBtn = $('#btnPay');
  payBtn.disabled = !ready;
  payBtn.textContent = ready ? `Tạo QR (${ready})` : 'Tạo QR';
  payBtn.classList.toggle('primary', !lookups);
  $('#checkBadge').textContent = attention || '';
}

export function init() {
  $('#batchTitle').addEventListener('input', (e) => { state.title = e.target.value; changed(); });
  $('#defaultGroup').addEventListener('change', async (e) => {
    state.groupName = e.target.value;
    changed();
    if (state.rows.length && await confirmDialog('Đổi nhóm', `Chuyển cả ${state.rows.length} dòng hiện tại sang nhóm "${state.groupName}"?`)) {
      state.rows.forEach((r) => { r.groupName = state.groupName; });
      changed();
    }
  });
  $('#btnParse').addEventListener('click', parse);
  $('#btnAddRow').addEventListener('click', () => editRow());
  $('#btnSample').addEventListener('click', () => {
    $('#rawText').value = SAMPLE;
    toast('Đã điền mẫu với số tài khoản giả, bấm "Đọc nội dung" để thử');
  });
  $('#btnNewGroup').addEventListener('click', async () => {
    const name = await promptDialog('Nhóm mới', '', 'Tên nhóm');
    if (createGroup(name)) { state.groupName = name; changed(); }
  });
  $('#fileInput').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('#drop');
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.remove('over'); });
  drop.addEventListener('drop', (e) => importFile(e.dataTransfer.files[0]));

  $('#btnVerify').addEventListener('click', () => verify(pending()));
  $('#btnPay').addEventListener('click', () => { location.hash = '#/pay'; });
  $('#btnExport').addEventListener('click', exportCsv);
  $('#btnClear').addEventListener('click', () => {
    if (!state.rows.length) return;
    const undo = snapshot();
    state.rows = [];
    changed();
    toast('Đã xóa danh sách (lịch sử vẫn giữ)', { action: 'Hoàn tác', onAction: undo });
  });

  const rowOf = (el) => state.rows.find((r) => r.id === el.closest('[data-id]').dataset.id);
  actions($('#filters'), { filter: (el) => { filter = el.dataset.value; render(); } });
  actions($('#rowList'), {
    edit: (el) => editRow(rowOf(el).id),
    delete: (el) => {
      const row = rowOf(el);
      const undo = snapshot();
      state.rows = state.rows.filter((r) => r !== row);
      changed();
      toast(`Đã xóa ${row.name || 'dòng'}`, { action: 'Hoàn tác', onAction: undo });
    },
    recheck: (el) => {
      const row = rowOf(el);
      forgetCheck(row);
      verify([row]);
    },
    'use-name': (el) => {
      const row = rowOf(el);
      const undo = snapshot();
      patch(row.id, { name: stateOf(row).accountName });
      toast('Đã đổi sang tên của ngân hàng', { action: 'Hoàn tác', onAction: undo });
    },
    'accept-name': async (el) => {
      const row = rowOf(el);
      const { accountName } = stateOf(row);
      const ok = await confirmDialog('Tên không khớp',
        `Tài khoản ${row.accountNo} thuộc về "${accountName}", còn bạn nhập "${row.name}". Chỉ tiếp tục nếu chắc chắn đây đúng là người nhận.`,
        { ok: 'Vẫn tạo QR', danger: true });
      if (ok) patch(row.id, { nameAccepted: nameAcceptKey(row) });
    },
    manual: async (el) => {
      const row = rowOf(el);
      const ok = await confirmDialog('Tạo QR chưa xác minh',
        `Chưa kiểm tra được ${bankText(row)} · ${row.accountNo} có tồn tại hay không. Chỉ tiếp tục nếu bạn đã tự đối chiếu số tài khoản và tên "${row.name}".`,
        { ok: 'Tôi đã đối chiếu', danger: true });
      if (ok) patch(row.id, { manualAccepted: accountKey(row) });
    },
  });
}

