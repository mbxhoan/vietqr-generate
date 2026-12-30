import { load, refreshBanks, state, subscribe } from './state.js';
import { KEYS, onStoreError } from './store.js';
import * as batch from './ui/batch.js';
import * as qr from './ui/qr.js';
import * as form from './ui/form.js';
import * as history_ from './ui/history.js';
import { openDialog, toast } from './ui/dialogs.js';
import { $, esc } from './ui/dom.js';
import { getAccessCode, setAccessCode } from './verify.js';

const ROUTES = ['input', 'form', 'check', 'pay', 'history'];
const route = () => {
  const name = location.hash.replace('#/', '');
  return ROUTES.includes(name) ? name : state.rows.length ? 'check' : 'input';
};

function render() {
  const current = route();
  batch.render(); // luôn chạy để cập nhật số cần xử lý trên menu
  if (current === 'form') form.render();
  if (current === 'pay') qr.render();
  if (current === 'history') history_.render();
}

function navigate() {
  const current = route();
  document.body.dataset.route = current;
  document.querySelectorAll('.nav a').forEach((a) => {
    if (a.hash === `#/${current === 'form' ? 'input' : current}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (current === 'pay') qr.enter();
  if (current === 'form') form.enter();
  render();
  window.scrollTo(0, 0);
}

async function settings() {
  const result = await openDialog({
    title: 'Cài đặt',
    ok: 'Lưu',
    body: `
      <label class="field"><span>Mã truy cập để xác minh tài khoản</span>
        <input name="code" type="password" value="${esc(getAccessCode())}" autocomplete="off"></label>
      <p class="muted">${state.banks.length} ngân hàng. Dữ liệu chỉ lưu trên thiết bị này. Khi xác minh, số tài khoản và mã ngân hàng được gửi tới Casso qua máy chủ của app.</p>
      <button class="btn small" type="button" data-reload>Tải lại danh sách ngân hàng</button>`,
    setup(form) {
      $('[data-reload]', form).addEventListener('click', async () => {
        toast(await refreshBanks() ? 'Đã cập nhật danh sách ngân hàng' : 'Không tải được, đang dùng bản có sẵn');
      });
    },
  });
  if (result) setAccessCode(result.code.trim());
}

function connectivity() {
  $('#offline').hidden = navigator.onLine;
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  const registration = await navigator.serviceWorker.register('./sw.js');
  const offer = (worker) => toast('Có phiên bản mới', { action: 'Cập nhật', sticky: true, onAction: () => worker.postMessage('skipWaiting') });
  if (registration.waiting && hadController) offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && hadController) offer(worker);
    });
  });
}

onStoreError((message) => toast(message, { sticky: true, action: 'Đóng', onAction: () => {} }));
load();
batch.init();
qr.init();
form.init();
history_.init();
subscribe(render);
window.addEventListener('hashchange', navigate);
window.addEventListener('online', connectivity);
window.addEventListener('offline', connectivity);
// Mở nhiều tab: dùng dữ liệu mới nhất, tránh tab cũ ghi đè.
window.addEventListener('storage', (e) => {
  if ([KEYS.workspace, KEYS.orders, KEYS.groups, KEYS.checks].includes(e.key)) {
    load();
    render();
  }
});
$('#btnSettings').addEventListener('click', settings);
connectivity();
navigate();
document.body.classList.add('ready');
refreshBanks();
registerServiceWorker().catch(() => {});

