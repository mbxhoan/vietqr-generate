import { formatVnd } from '../core/amount.js';
import { toCsv } from '../core/csv.js';
import { safeText } from '../core/text.js';
import { changed, emit, patch, save, snapshot, state, UNGROUPED } from '../state.js';
import { confirmDialog, promptDialog, toast } from './dialogs.js';
import { bankText, options, PAYMENT } from './common.js';
import { $, actions, download, esc } from './dom.js';
import { createGroup } from './batch.js';

const view = { group: '', status: '', query: '' };

function filtered() {
  const query = view.query.toLowerCase().trim();
  return state.orders.filter((o) => (!view.group || o.groupName === view.group)
    && (!view.status || o.paymentStatus === view.status)
    && (!query || [o.name, o.accountNo, o.bankInput, o.addInfo, bankText(o)].some((v) => String(v || '').toLowerCase().includes(query))));
}

export function render() {
  if (view.group && !state.groups.includes(view.group)) view.group = '';
  $('#histGroup').innerHTML = options([['', 'Tất cả nhóm'], ...state.groups.map((g) => [g, `${g} (${state.orders.filter((o) => o.groupName === g).length})`])], view.group);
  const editable = view.group && view.group !== UNGROUPED;
  $('#btnRenameGroup').disabled = !editable;
  $('#btnDeleteGroup').disabled = !editable;
  $('#btnLoadGroup').disabled = !view.group;

  const list = filtered();
  const sum = (items) => items.reduce((total, o) => total + Number(o.amount || 0), 0);
  const paid = sum(list.filter((o) => o.paymentStatus === 'paid'));
  $('#histStats').innerHTML = [['Số đơn', list.length], ['Tổng tiền', formatVnd(sum(list))], ['Đã trả', formatVnd(paid)], ['Còn lại', formatVnd(sum(list) - paid)]]
    .map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`).join('');

  $('#histList').innerHTML = list.map((o) => `
    <li class="hist-item" data-id="${esc(o.id)}">
      <div class="hist-main">
        <strong>${esc(o.name)}</strong>
        <span class="muted">${esc(bankText(o))} · <span class="mono">${esc(o.accountNo)}</span></span>
        <span class="muted content">${esc(o.addInfo)} · ${new Date(o.createdAt).toLocaleDateString('vi-VN')}</span>
      </div>
      <strong class="amount">${formatVnd(o.amount)}</strong>
      <select data-act="status" aria-label="Trạng thái thanh toán" class="status-${esc(o.paymentStatus)}">${options(Object.entries(PAYMENT), o.paymentStatus)}</select>
      <select data-act="group" aria-label="Nhóm">${options(state.groups.map((g) => [g, g]), o.groupName)}</select>
      <button class="icon-btn" type="button" data-act="delete" aria-label="Xóa">✕</button>
    </li>`).join('') || `<li class="empty">${state.orders.length ? 'Không tìm thấy đơn nào.' : 'Chưa có lịch sử. Đơn được lưu khi bạn tạo QR.'}</li>`;
}

export function init() {
  $('#histGroup').addEventListener('change', (e) => { view.group = e.target.value; render(); });
  $('#histStatus').addEventListener('change', (e) => { view.status = e.target.value; render(); });
  $('#histSearch').addEventListener('input', (e) => { view.query = e.target.value; render(); });

  const idOf = (el) => el.closest('[data-id]').dataset.id;
  actions($('#histList'), {
    status: (el) => patch(idOf(el), { paymentStatus: el.value }),
    group: (el) => patch(idOf(el), { groupName: el.value }),
  }, 'change');
  actions($('#histList'), {
    delete: (el) => {
      const id = idOf(el);
      const undo = snapshot();
      state.orders = state.orders.filter((o) => o.id !== id);
      state.rows = state.rows.filter((r) => r.id !== id);
      changed();
      toast('Đã xóa đơn', { action: 'Hoàn tác', onAction: undo });
    },
  });

  $('#btnCreateGroup').addEventListener('click', async () => {
    const name = await promptDialog('Nhóm mới', '', 'Tên nhóm');
    if (createGroup(name)) { view.group = name; save(); emit(); }
  });
  $('#btnRenameGroup').addEventListener('click', async () => {
    const old = view.group;
    const name = await promptDialog('Đổi tên nhóm', old, 'Tên nhóm');
    if (!name || name === old) return;
    if (state.groups.includes(name)) return toast('Nhóm này đã có');
    state.groups = state.groups.map((g) => (g === old ? name : g));
    [...state.rows, ...state.orders].forEach((x) => { if (x.groupName === old) x.groupName = name; });
    if (state.groupName === old) state.groupName = name;
    view.group = name;
    changed();
  });
  $('#btnDeleteGroup').addEventListener('click', async () => {
    const old = view.group;
    if (!await confirmDialog('Xóa nhóm', `Xóa nhóm "${old}"? Các đơn trong nhóm được chuyển về "${UNGROUPED}", không bị xóa.`, { ok: 'Xóa nhóm', danger: true })) return;
    const undo = snapshot();
    state.groups = state.groups.filter((g) => g !== old);
    [...state.rows, ...state.orders].forEach((x) => { if (x.groupName === old) x.groupName = UNGROUPED; });
    if (state.groupName === old) state.groupName = UNGROUPED;
    view.group = '';
    changed();
    toast('Đã xóa nhóm', { action: 'Hoàn tác', onAction: undo });
  });
  $('#btnLoadGroup').addEventListener('click', () => {
    const orders = state.orders.filter((o) => o.groupName === view.group);
    if (!orders.length) return toast('Nhóm này chưa có đơn nào');
    const undo = snapshot();
    state.rows = orders.map((o) => ({ ...o }));
    state.title = view.group;
    state.groupName = view.group;
    changed();
    location.hash = '#/check';
    toast(`Đã nạp ${orders.length} đơn`, { action: 'Hoàn tác', onAction: undo });
  });
  $('#btnExportHistory').addEventListener('click', () => {
    const list = filtered();
    if (!list.length) return toast('Không có dữ liệu để xuất');
    const headers = ['Name', 'Bank BIN', 'Bank', 'Account No', 'Amount VND', 'Transfer Content', 'Payment Status', 'Group', 'Created At'];
    const data = list.map((o) => [o.name, o.bankBin, bankText(o), o.accountNo, Number(o.amount || 0), safeText(o.addInfo, 50), PAYMENT[o.paymentStatus], o.groupName, o.createdAt]);
    download(toCsv([headers, ...data]), `vietqr_history_${Date.now()}.csv`, 'text/csv;charset=utf-8');
  });
}
