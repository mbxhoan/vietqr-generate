import { $, esc } from './dom.js';

/** Mở hộp thoại; resolve với giá trị form khi bấm nút chính, null khi hủy. */
export function openDialog({ title, body = '', ok = 'Đồng ý', cancel = 'Hủy', danger = false, setup }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.innerHTML = `
    <form method="dialog" novalidate>
      <h2>${esc(title)}</h2>
      <div class="dialog-body">${body}</div>
      <div class="dialog-actions">
        ${cancel ? `<button class="btn" value="cancel" type="button" data-cancel>${esc(cancel)}</button>` : ''}
        <button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = $('form', dialog);
  $('[data-cancel]', dialog)?.addEventListener('click', () => dialog.close('cancel'));
  setup?.(form);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok' ? Object.fromEntries(new FormData(form)) : null);
      dialog.remove();
    });
    dialog.showModal();
  });
}

export const confirmDialog = async (title, text, options = {}) => Boolean(await openDialog({ title, body: `<p>${esc(text)}</p>`, ...options }));

export async function promptDialog(title, value = '', label = title) {
  const data = await openDialog({
    title,
    ok: 'Lưu',
    body: `<label class="field"><span>${esc(label)}</span><input name="value" value="${esc(value)}" autocomplete="off" autofocus></label>`,
  });
  return data ? data.value.trim() : null;
}

let toastTimer;
export function toast(message, { action, onAction, sticky = false } = {}) {
  const box = $('#toast');
  clearTimeout(toastTimer);
  box.innerHTML = `<span>${esc(message)}</span>${action ? `<button class="btn small" type="button">${esc(action)}</button>` : ''}`;
  box.hidden = false;
  $('button', box)?.addEventListener('click', () => {
    box.hidden = true;
    onAction();
  });
  if (!sticky) toastTimer = setTimeout(() => { box.hidden = true; }, action ? 7000 : 4000);
}

export async function copyText(text, label = 'Đã sao chép') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    toast('Trình duyệt không cho sao chép');
  }
}
