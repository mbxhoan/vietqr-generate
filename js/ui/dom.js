export { escapeHtml as esc } from '../core/text.js';

export const $ = (sel, root = document) => root.querySelector(sel);

/** Gắn một listener cho cả vùng; phần tử con khai báo data-act="tên". */
export function actions(root, handlers, type = 'click') {
  root.addEventListener(type, (event) => {
    const el = event.target.closest('[data-act]');
    if (el && root.contains(el)) handlers[el.dataset.act]?.(el, event);
  });
}

export function download(content, filename, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
