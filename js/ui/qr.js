import { qrcode } from '../../vendor/qrcode-generator.mjs';
import { formatVnd } from '../core/amount.js';
import { issueQr } from '../core/validate.js';
import { cleanAccount, safeText } from '../core/text.js';
import { commitToHistory, patch, state, stateOf } from '../state.js';
import { getCheck } from '../verify.js';
import { copyText, toast } from './dialogs.js';
import { badge, bankText } from './common.js';
import { $, actions, download, esc } from './dom.js';

let currentId = null;

const issued = () => state.rows
  .map((row, i) => ({ row, i, s: stateOf(row), payload: issueQr(row, state.banks, getCheck(row)) }))
  .filter((x) => x.payload);

function matrix(payload) {
  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  return qr;
}

const svg = (payload, label) => matrix(payload).createSvgTag({ cellSize: 4, margin: 16, scalable: true })
  .replace('<svg ', `<svg role="img" aria-label="${esc(label)}" `);

function details({ row, s }, copyable) {
  const line = (label, value, copy) => `
    <dt>${label}</dt><dd><span>${esc(value)}</span>${copyable && copy !== undefined
    ? `<button class="btn small" type="button" data-act="copy" data-value="${esc(copy)}" aria-label="Sao chép ${label}">Chép</button>` : ''}</dd>`;
  return `<dl>
    ${line('Người nhận', row.name)}
    ${s.accountName ? line('Tên tại ngân hàng', s.accountName) : ''}
    ${line('Ngân hàng', bankText(row))}
    ${line('Số TK', cleanAccount(row.accountNo), cleanAccount(row.accountNo))}
    ${line('Số tiền', formatVnd(row.amount), row.amount)}
    ${line('Nội dung', safeText(row.addInfo, 50), safeText(row.addInfo, 50))}
  </dl>`;
}

export function render() {
  const list = issued();
  const blocked = state.rows.length - list.length;
  $('#payBlocked').hidden = !blocked;
  $('#payBlocked').innerHTML = `${blocked} dòng chưa được tạo QR. <a href="#/check">Xem và xử lý</a>`;

  if (!list.length) {
    currentId = null;
    $('#payBody').innerHTML = '<p class="empty">Chưa có dòng nào đủ điều kiện tạo QR. <a href="#/check">Kiểm tra danh sách</a></p>';
    return;
  }
  if (!list.some((x) => x.row.id === currentId)) currentId = (list.find((x) => x.row.paymentStatus !== 'paid') || list[0]).row.id;
  const at = list.findIndex((x) => x.row.id === currentId);
  const item = list[at];
  const paid = item.row.paymentStatus === 'paid';
  const paidCount = list.filter((x) => x.row.paymentStatus === 'paid').length;

  $('#payBody').innerHTML = `
    <aside class="card queue">
      <p class="muted">Đã trả ${paidCount}/${list.length}</p>
      <progress max="${list.length}" value="${paidCount}">${paidCount}/${list.length}</progress>
      <ul>${list.map((x) => `<li><button type="button" data-act="pick" data-id="${esc(x.row.id)}" aria-current="${x.row.id === currentId}">
        <span>${x.row.paymentStatus === 'paid' ? '✓ ' : ''}${esc(x.row.name)}</span><span>${formatVnd(x.row.amount)}</span></button></li>`).join('')}</ul>
    </aside>
    <article class="card qr-card" data-id="${esc(item.row.id)}">
      <header><strong>${at + 1}/${list.length} · ${esc(item.row.name)}</strong>${badge(item.s.status)}</header>
      ${item.s.unverified ? '<p class="note warn">Tài khoản này CHƯA được xác minh. Kiểm tra kỹ tên người nhận trên app ngân hàng.</p>' : ''}
      <div class="qr ${paid ? 'is-paid' : ''}">${svg(item.payload, `Mã VietQR cho ${item.row.name}`)}${paid ? '<span class="stamp">ĐÃ TRẢ</span>' : ''}</div>
      <p class="big-amount">${formatVnd(item.row.amount)}</p>
      ${details(item, true)}
      <div class="buttons"><button class="btn" type="button" data-act="png">Tải ảnh</button><button class="btn" type="button" data-act="print">In tất cả</button></div>
      <div class="actionbar">
        <button class="btn" type="button" data-act="step" data-step="-1" ${list.length < 2 ? 'disabled' : ''} aria-label="Người trước">‹</button>
        <button class="btn grow ${paid ? '' : 'primary'}" type="button" data-act="paid">${paid ? 'Đánh dấu chưa trả' : '✓ Đã trả, tiếp theo'}</button>
        <button class="btn" type="button" data-act="step" data-step="1" ${list.length < 2 ? 'disabled' : ''} aria-label="Người sau">›</button>
      </div>
    </article>`;
}

function downloadPng(item) {
  const qr = matrix(item.payload);
  const count = qr.getModuleCount();
  const cell = Math.floor(720 / (count + 8));
  const size = cell * (count + 8);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size + 150;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) if (qr.isDark(y, x)) ctx.fillRect((x + 4) * cell, (y + 4) * cell, cell, cell);
  }
  ctx.textAlign = 'center';
  const unverified = item.s.unverified ? ' (chưa xác minh)' : '';
  [`${item.row.name}${unverified}`, `${bankText(item.row)} · ${cleanAccount(item.row.accountNo)}`, formatVnd(item.row.amount), safeText(item.row.addInfo, 50)]
    .forEach((text, i) => {
      ctx.font = `${i === 2 ? 'bold 34px' : '24px'} system-ui, sans-serif`;
      ctx.fillText(text, size / 2, size + 20 + i * 36, size - 20);
    });
  canvas.toBlob((blob) => {
    if (blob) download(blob, `vietqr_${safeText(item.row.name, 30).replace(/ /g, '_') || 'qr'}.png`);
    else toast('Không tạo được ảnh');
  });
}

/** Bản in: toàn bộ QR đủ điều kiện. */
export function buildPrint() {
  const list = issued();
  $('#printArea').innerHTML = `<h1>${esc(state.title)}</h1><div class="print-grid">${list.map((x) => `
    <article><strong>${x.i + 1}. ${esc(x.row.name)}${x.s.unverified ? ' (CHƯA XÁC MINH)' : ''}${x.row.paymentStatus === 'paid' ? ' (ĐÃ TRẢ)' : ''}</strong>
      <div class="qr">${svg(x.payload, x.row.name)}</div>${details(x, false)}</article>`).join('')}</div>`;
}

/** Mở màn Thanh toán đúng người này ở lần hiển thị tới. */
export function focusRow(id) {
  currentId = id;
}

export function enter() {
  commitToHistory();
}

export function init() {
  actions($('#payBody'), {
    pick: (el) => { currentId = el.dataset.id; render(); },
    step: (el) => {
      const list = issued();
      const at = list.findIndex((x) => x.row.id === currentId);
      currentId = list[(at + Number(el.dataset.step) + list.length) % list.length]?.row.id;
      render();
    },
    paid: () => {
      const list = issued();
      const at = list.findIndex((x) => x.row.id === currentId);
      if (at < 0) return;
      const { row } = list[at];
      const paid = row.paymentStatus !== 'paid';
      if (paid) {
        const next = [...list.slice(at + 1), ...list.slice(0, at)].find((x) => x.row.paymentStatus !== 'paid');
        currentId = next?.row.id || row.id;
      }
      patch(row.id, { paymentStatus: paid ? 'paid' : 'unpaid' });
      if (paid) {
        toast(`Đã đánh dấu trả cho ${row.name}`, { action: 'Hoàn tác', onAction: () => { currentId = row.id; patch(row.id, { paymentStatus: 'unpaid' }); } });
      }
    },
    copy: (el) => copyText(el.dataset.value),
    png: () => {
      const item = issued().find((x) => x.row.id === currentId);
      if (item) downloadPng(item);
    },
    print: () => window.print(),
  });
  window.addEventListener('beforeprint', buildPrint);
}
